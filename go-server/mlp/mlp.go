// Package mlp nhận dạng captcha bằng MLP train sẵn trên 4 slot ký tự.
package mlp

import (
	"encoding/binary"
	"errors"
	"math"
	"os"
)

const (
	Width   = 100
	Height  = 20
	Adv     = 14
	GlyphW  = 16
	Gap     = 2
	WordW   = 38
	Slots   = 4
	Classes = 10

	// Cửa sổ rộng (model train với --wide) để tránh cắt mép ký tự.
	WideGlyphW = 18
	WideWordW  = 40
)

var (
	ErrUnsupported   = errors.New("bitmap không phải 100x20")
	ErrLowConfidence = errors.New("độ tin cậy thấp")
)

// Model là trọng số MLP đã train.
type Model struct {
	D, H1, H2 int

	W1 []float32 // D x H1
	B1 []float32 // H1
	W2 []float32 // H1 x H2
	B2 []float32 // H2
	Wh []float32 // 4 x H2 x 10
	Bh []float32 // 4 x 10

	Ref []uint8 // 20 x 100, giá trị 0/1

	MinConfidence float32
}

type grid [Height][Width]bool

// Load đọc model từ file.
func Load(path string) (*Model, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return LoadBytes(b)
}

// LoadBytes đọc model từ byte.
func LoadBytes(data []byte) (*Model, error) {
	if len(data) < 16 || string(data[:4]) != "MLP1" {
		return nil, errors.New("model không hợp lệ")
	}
	m := &Model{
		D:  int(int32(binary.LittleEndian.Uint32(data[4:8]))),
		H1: int(int32(binary.LittleEndian.Uint32(data[8:12]))),
		H2: int(int32(binary.LittleEndian.Uint32(data[12:16]))),
	}
	if m.D <= 0 || m.H1 <= 0 || m.H2 <= 0 {
		return nil, errors.New("kích thước model không hợp lệ")
	}
	off := 16
	var err error
	if m.W1, off, err = readFloats(data, off, m.D*m.H1); err != nil {
		return nil, err
	}
	if m.B1, off, err = readFloats(data, off, m.H1); err != nil {
		return nil, err
	}
	if m.W2, off, err = readFloats(data, off, m.H1*m.H2); err != nil {
		return nil, err
	}
	if m.B2, off, err = readFloats(data, off, m.H2); err != nil {
		return nil, err
	}
	if m.Wh, off, err = readFloats(data, off, Slots*m.H2*Classes); err != nil {
		return nil, err
	}
	if m.Bh, off, err = readFloats(data, off, Slots*Classes); err != nil {
		return nil, err
	}
	if len(data) < off+Width*Height {
		return nil, errors.New("model thiếu ảnh tham chiếu")
	}
	m.Ref = data[off : off+Width*Height]
	m.MinConfidence = 0.95
	return m, nil
}

func readFloats(data []byte, off, n int) ([]float32, int, error) {
	if n < 0 || len(data) < off+n*4 {
		return nil, off, errors.New("model bị cắt")
	}
	out := make([]float32, n)
	for i := 0; i < n; i++ {
		out[i] = math.Float32frombits(binary.LittleEndian.Uint32(data[off+i*4:]))
	}
	return out, off + n*4, nil
}

// Solve trả về chuỗi captcha và độ tin cậy.
func (m *Model) Solve(bitmap string) (string, float32, error) {
	if len(bitmap) != Width*Height {
		return "", 0, ErrUnsupported
	}
	g, ok := m.prepare(bitmap)
	if !ok {
		return "", 0, ErrUnsupported
	}
	x := m.features(g)
	probs := m.forward(x)

	var out [Slots]byte
	conf := float32(1)
	for s := 0; s < Slots; s++ {
		best := 0
		for c := 1; c < Classes; c++ {
			if probs[s][c] > probs[s][best] {
				best = c
			}
		}
		out[s] = byte('0' + best)
		if probs[s][best] < conf {
			conf = probs[s][best]
		}
	}
	if conf < m.MinConfidence {
		return "", conf, ErrLowConfidence
	}
	return string(out[:]), conf, nil
}

// Prepare lọc noise, canh ảnh theo ref và trả grid 20x100 (0/1).
// Dùng chung cho các model khác (CNN) để preprocessing khớp MLP.
func Prepare(bitmap string, ref []uint8) ([]uint8, bool) {
	if len(bitmap) != Width*Height || len(ref) != Width*Height {
		return nil, false
	}
	m := &Model{Ref: ref}
	g, ok := m.prepare(bitmap)
	if !ok {
		return nil, false
	}
	out := make([]uint8, Width*Height)
	for y := 0; y < Height; y++ {
		for x := 0; x < Width; x++ {
			if g[y][x] {
				out[y*Width+x] = 1
			}
		}
	}
	return out, true
}

func (m *Model) prepare(bitmap string) (grid, bool) {
	var raw grid
	for y := 0; y < Height; y++ {
		for x := 0; x < Width; x++ {
			raw[y][x] = bitmap[y*Width+x] == '0'
		}
	}
	g := removeSmall(raw, 20)
	if !any(g) {
		return g, false
	}
	minX, minY := Width, Height
	for y := 0; y < Height; y++ {
		for x := 0; x < Width; x++ {
			if g[y][x] {
				if x < minX {
					minX = x
				}
				if y < minY {
					minY = y
				}
			}
		}
	}
	g = translate(g, 8-minX, -minY)
	g = m.align(g)
	return g, true
}

func any(g grid) bool {
	for y := 0; y < Height; y++ {
		for x := 0; x < Width; x++ {
			if g[y][x] {
				return true
			}
		}
	}
	return false
}

func translate(g grid, dx, dy int) grid {
	var out grid
	for y := 0; y < Height; y++ {
		for x := 0; x < Width; x++ {
			if !g[y][x] {
				continue
			}
			nx, ny := x+dx, y+dy
			if nx >= 0 && nx < Width && ny >= 0 && ny < Height {
				out[ny][nx] = true
			}
		}
	}
	return out
}

func (m *Model) align(g grid) grid {
	bestScore := -1
	best := g
	for dx := -5; dx <= 5; dx++ {
		for dy := -2; dy <= 2; dy++ {
			cand := translate(g, dx, dy)
			score := 0
			for y := 0; y < Height; y++ {
				for x := 5; x < 62; x++ {
					refInk := m.Ref[y*Width+x] != 0
					if cand[y][x] == refInk {
						score++
					}
				}
			}
			if score > bestScore {
				bestScore = score
				best = cand
			}
		}
	}
	return best
}

func removeSmall(g grid, minSize int) grid {
	var seen grid
	var out grid
	stack := make([]int, Width*Height)
	comp := make([]int, Width*Height)
	for y := 0; y < Height; y++ {
		for x := 0; x < Width; x++ {
			if !g[y][x] || seen[y][x] {
				continue
			}
			sp, n := 0, 0
			stack[sp] = y*Width + x
			sp++
			seen[y][x] = true
			for sp > 0 {
				sp--
				idx := stack[sp]
				comp[n] = idx
				n++
				cy, cx := idx/Width, idx%Width
				for ddy := -1; ddy <= 1; ddy++ {
					for ddx := -1; ddx <= 1; ddx++ {
						ny, nx := cy+ddy, cx+ddx
						if ny < 0 || ny >= Height || nx < 0 || nx >= Width || !g[ny][nx] || seen[ny][nx] {
							continue
						}
						seen[ny][nx] = true
						stack[sp] = ny*Width + nx
						sp++
					}
				}
			}
			if n < minSize {
				continue
			}
			for i := 0; i < n; i++ {
				out[comp[i]/Width][comp[i]%Width] = true
			}
		}
	}
	return out
}

func (m *Model) features(g grid) []float32 {
	x := make([]float32, 0, m.D)
	add := func(x0, w int) {
		for y := 0; y < Height; y++ {
			for xx := 0; xx < w; xx++ {
				if g[y][x0+xx] {
					x = append(x, 1)
				} else {
					x = append(x, 0)
				}
			}
		}
	}
	if m.D == 3*Height*WideGlyphW+Height*WideWordW {
		for i := 0; i < 3; i++ {
			add(7+i*Adv, WideGlyphW)
		}
		add(51, WideWordW)
		return x
	}
	for i := 0; i < 3; i++ {
		add(8+i*Adv, GlyphW)
	}
	add(8+3*Adv+Gap, WordW)
	return x
}

func (m *Model) forward(x []float32) [Slots][Classes]float32 {
	h1 := make([]float32, m.H1)
	for j := 0; j < m.H1; j++ {
		s := m.B1[j]
		for d := 0; d < m.D; d++ {
			s += x[d] * m.W1[d*m.H1+j]
		}
		if s > 0 {
			h1[j] = s
		}
	}
	h2 := make([]float32, m.H2)
	for k := 0; k < m.H2; k++ {
		s := m.B2[k]
		for j := 0; j < m.H1; j++ {
			s += h1[j] * m.W2[j*m.H2+k]
		}
		if s > 0 {
			h2[k] = s
		}
	}
	var out [Slots][Classes]float32
	for s := 0; s < Slots; s++ {
		var logits [Classes]float32
		for c := 0; c < Classes; c++ {
			logits[c] = m.Bh[s*Classes+c]
		}
		for j := 0; j < m.H2; j++ {
			w := h2[j]
			if w == 0 {
				continue
			}
			base := s*m.H2*Classes + j*Classes
			for c := 0; c < Classes; c++ {
				logits[c] += w * m.Wh[base+c]
			}
		}
		var maxv float32
		for c := 0; c < Classes; c++ {
			if c == 0 || logits[c] > maxv {
				maxv = logits[c]
			}
		}
		var sum float32
		for c := 0; c < Classes; c++ {
			v := float32(math.Exp(float64(logits[c] - maxv)))
			out[s][c] = v
			sum += v
		}
		for c := 0; c < Classes; c++ {
			out[s][c] /= sum
		}
	}
	return out
}
