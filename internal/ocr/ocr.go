// Package ocr giải captcha 4 ký tự (3 chữ số + 1 tên số tiếng Việt)
// bằng template matching, port từ app.fo của AVATAR_NST.
package ocr

import (
	"errors"
	"strings"
)

var (
	ErrNoSolution    = errors.New("không giải được captcha")
	ErrLowConfidence = errors.New("captcha không đủ tin cậy")
)

// Config điều chỉnh cách dựng lại ảnh từ chuỗi bitmap.
type Config struct {
	// Height = 0: tự dò chiều cao là ước số của độ dài chuỗi.
	Height int
	// InkChar là ký tự đại diện cho pixel mực ('0' với client LAPRO).
	InkChar byte
	// Robust bật dò lệch dx (-2..2) và dy (0..h-GlyphH).
	Robust bool
	// MinScore: nếu khác nil và điểm thấp hơn ngưỡng thì báo không tin cậy.
	MinScore *int32
}

// Result là kết quả nhận dạng.
type Result struct {
	Text   string
	Score  int32
	Width  int
	Height int
}

type candidate struct {
	w, h int
}

// Solve nhận chuỗi bitmap (mỗi ký tự là 1 pixel) và trả về 4 chữ số.
func (m *Model) Solve(bitmap string, cfg Config) (*Result, error) {
	bitmap = strings.TrimSpace(bitmap)
	if bitmap == "" {
		return nil, ErrNoSolution
	}

	inkChar := cfg.InkChar
	if inkChar != '0' && inkChar != '1' {
		inkChar = '0'
	}

	cands, err := m.candidates(len(bitmap), cfg.Height)
	if err != nil {
		return nil, err
	}

	needWidth := m.BaseX + m.LastOffset + m.LastW

	var best *Result
	for _, c := range cands {
		grid := m.toInk(bitmap, c.w, c.h, inkChar)
		w := c.w
		if w < needWidth {
			grid = padRight(grid, w, c.h, needWidth)
			w = needWidth
		}
		r := m.solveGrid(grid, w, c.h, cfg.Robust)
		if best == nil || r.Score > best.Score {
			best = r
		}
	}
	if best == nil {
		return nil, ErrNoSolution
	}
	if cfg.MinScore != nil && best.Score < *cfg.MinScore {
		return nil, ErrLowConfidence
	}
	return best, nil
}

func (m *Model) candidates(n, height int) ([]candidate, error) {
	// Nếu height cấu hình không chia hết độ dài bitmap (client đổi độ phân giải),
	// fallback sang tự dò thay vì báo lỗi.
	if height > 0 && n%height == 0 {
		w := n / height
		if w >= 10 {
			return []candidate{{w: w, h: height}}, nil
		}
	}

	var out []candidate
	for h := m.GlyphH; h <= 40 && h <= n; h++ {
		if n%h != 0 {
			continue
		}
		w := n / h
		if w < 20 || w > 4096 {
			continue
		}
		out = append(out, candidate{w: w, h: h})
	}
	if len(out) == 0 {
		return nil, ErrNoSolution
	}
	return out, nil
}

func (m *Model) toInk(bitmap string, w, h int, inkChar byte) [][]bool {
	grid := make([][]bool, h)
	for y := 0; y < h; y++ {
		row := make([]bool, w)
		base := y * w
		for x := 0; x < w; x++ {
			row[x] = bitmap[base+x] == inkChar
		}
		grid[y] = row
	}
	return grid
}

func padRight(grid [][]bool, w, h, target int) [][]bool {
	if w >= target {
		return grid
	}
	out := make([][]bool, h)
	for y := 0; y < h; y++ {
		row := make([]bool, target)
		copy(row, grid[y])
		out[y] = row
	}
	return out
}

func (m *Model) solveGrid(grid [][]bool, w, h int, robust bool) *Result {
	type shift struct{ dx, dy int }

	shifts := []shift{{0, 0}}
	if robust {
		shifts = shifts[:0]
		maxDY := h - m.GlyphH
		if maxDY < 0 {
			maxDY = 0
		}
		for dy := 0; dy <= maxDY; dy++ {
			for dx := -2; dx <= 2; dx++ {
				shifts = append(shifts, shift{dx: dx, dy: dy})
			}
		}
	}

	bestScore := int32(-1 << 30)
	bestText := ""
	for _, sh := range shifts {
		text, score := m.match(grid, w, h, sh.dx, sh.dy)
		if score > bestScore {
			bestScore = score
			bestText = text
		}
	}

	return &Result{Text: bestText, Score: bestScore, Width: w, Height: h}
}

// match chấm điểm 1000 tổ hợp 3 chữ số đầu + 10 từ cho ký tự cuối.
func (m *Model) match(grid [][]bool, w, h, dx, dy int) (string, int32) {
	span := 2*m.Advance + m.GlyphW

	best := int32(-1 << 30)
	bestText := ""

	var tpl [3][]byte
	for a := 0; a < 10; a++ {
		for b := 0; b < 10; b++ {
			for c := 0; c < 10; c++ {
				tpl[0], tpl[1], tpl[2] = m.First[a], m.First[b], m.First[c]

				var sum int32
				for y := 0; y < m.GlyphH; y++ {
					row := dy + y
					for x := 0; x < span; x++ {
						dark := 255
						for j := 0; j < 3; j++ {
							nx := x - j*m.Advance
							if nx < 0 || nx >= m.GlyphW {
								continue
							}
							v := int(tpl[j][y*m.GlyphW+nx])
							dark = dark * (255 - v) / 255
						}
						sum += m.score(m.at(grid, w, h, m.BaseX+dx+x, row), 255-dark)
					}
				}

				if sum > best {
					best = sum
					bestText = string([]byte{byte('0' + a), byte('0' + b), byte('0' + c)})
				}
			}
		}
	}

	lastBest := int32(-1 << 30)
	lastDigit := 0
	for s := -1; s <= 1; s++ {
		x0 := m.BaseX + m.LastOffset + dx + s
		for d := 0; d < 10; d++ {
			var sum int32
			for y := 0; y < m.GlyphH; y++ {
				row := dy + y
				for x := 0; x < m.LastW; x++ {
					sum += m.score(m.at(grid, w, h, x0+x, row), int(m.Last[d][y*m.LastW+x]))
				}
			}
			if sum > lastBest {
				lastBest = sum
				lastDigit = d
			}
		}
	}

	return bestText + string(byte('0'+lastDigit)), best + lastBest
}

func (m *Model) at(grid [][]bool, w, h, x, y int) bool {
	return x >= 0 && x < w && y >= 0 && y < h && grid[y][x]
}

func (m *Model) score(ink bool, v int) int32 {
	if v < m.Threshold {
		v = m.Threshold
	} else if v > 255-m.Threshold {
		v = 255 - m.Threshold
	}
	if ink {
		return m.Table[v]
	}
	return m.Table[255-v]
}
