// Package ctc nhận dạng captcha bằng CNN + CTC.
//
// Model đọc ảnh xám 100x20 (bitmap 2000 ký tự, '0' = mực), resize lên
// 160x32, chạy 4 lớp conv + 1 lớp MatMul, rồi CTC decode thành chuỗi ký tự.
// Chuỗi này được map về 4 chữ số: 3 chữ số đầu + 1 từ số tiếng Việt.
package ctc

import (
	"encoding/binary"
	"errors"
	"math"
	"os"
	"runtime"
	"strings"
	"sync"
)

const (
	Width  = 100
	Height = 20

	inputW  = 160
	inputH  = 32
	classes = 31
	steps   = 40
)

var (
	// ErrUnsupported trả về khi bitmap không đúng 100x20 hoặc không có mực.
	ErrUnsupported = errors.New("bitmap không phải 100x20")
	// ErrLowConfidence trả về khi độ tin cậy dưới MinConfidence.
	ErrLowConfidence = errors.New("độ tin cậy thấp")
	// ErrUnmapped trả về khi đọc được chữ nhưng không map được thành số.
	ErrUnmapped = errors.New("không map được chữ thành số")
)

type conv struct {
	outC, inC, kh, kw int
	padT, padL        int
	poolH, poolW      int
	poolSH, poolSW    int
	w, b              []float32
}

// Model là trọng số CNN-CTC đã train.
type Model struct {
	convs []conv
	headW []float32 // [inC][classes]
	headB []float32 // [classes]
	dict  []string  // classes-1 ký tự, không gồm blank

	// MinConfidence là ngưỡng tin cậy tối thiểu (0..1). Mặc định 0.6.
	MinConfidence float32
}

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
	if len(data) < 8 || string(data[:4]) != "CTC1" {
		return nil, errors.New("model CTC không hợp lệ")
	}
	off := 4

	readI32 := func() (int, error) {
		if len(data) < off+4 {
			return 0, errors.New("model CTC bị cắt")
		}
		v := int(int32(binary.LittleEndian.Uint32(data[off:])))
		off += 4
		return v, nil
	}
	readF32 := func(n int) ([]float32, error) {
		if n < 0 || len(data) < off+n*4 {
			return nil, errors.New("model CTC bị cắt")
		}
		out := make([]float32, n)
		for i := range out {
			out[i] = math.Float32frombits(binary.LittleEndian.Uint32(data[off+i*4:]))
		}
		off += n * 4
		return out, nil
	}

	// Kiến trúc cố định: 3 conv 3x3 (pool 2x2, 2x2, 2x1) + 1 conv 4x3.
	arch := []struct {
		padT, padL, poolH, poolW, poolSH, poolSW, kh, kw int
	}{
		{1, 1, 2, 2, 2, 2, 3, 3},
		{1, 1, 2, 2, 2, 2, 3, 3},
		{1, 1, 2, 1, 2, 1, 3, 3},
		{0, 1, 0, 0, 1, 1, 4, 3},
	}

	m := &Model{MinConfidence: 0.6}
	prevC := 1
	for _, a := range arch {
		outC, err := readI32()
		if err != nil {
			return nil, err
		}
		inC, err := readI32()
		if err != nil {
			return nil, err
		}
		kh, err := readI32()
		if err != nil {
			return nil, err
		}
		kw, err := readI32()
		if err != nil {
			return nil, err
		}
		if outC <= 0 || inC != prevC || kh != a.kh || kw != a.kw {
			return nil, errors.New("model CTC không tương thích")
		}
		prevC = outC
		w, err := readF32(outC * inC * kh * kw)
		if err != nil {
			return nil, err
		}
		b, err := readF32(outC)
		if err != nil {
			return nil, err
		}
		m.convs = append(m.convs, conv{
			outC: outC, inC: inC, kh: kh, kw: kw,
			padT: a.padT, padL: a.padL,
			poolH: a.poolH, poolW: a.poolW, poolSH: a.poolSH, poolSW: a.poolSW,
			w: w, b: b,
		})
	}

	inC, err := readI32()
	if err != nil {
		return nil, err
	}
	outC, err := readI32()
	if err != nil {
		return nil, err
	}
	if outC != classes || inC != m.convs[len(m.convs)-1].outC {
		return nil, errors.New("model CTC không tương thích")
	}
	if m.headW, err = readF32(outC * inC); err != nil {
		return nil, err
	}
	if m.headB, err = readF32(outC); err != nil {
		return nil, err
	}

	if len(data) < off+4 {
		return nil, errors.New("model CTC thiếu dict")
	}
	dictLen := int(binary.LittleEndian.Uint32(data[off:]))
	off += 4
	if dictLen <= 0 || len(data) < off+dictLen {
		return nil, errors.New("model CTC thiếu dict")
	}
	dictText := strings.TrimRight(string(data[off:off+dictLen]), "\n")
	m.dict = strings.Split(dictText, "\n")
	if len(m.dict) != classes-1 {
		return nil, errors.New("model CTC có dict không khớp")
	}
	return m, nil
}

// Solve trả về đáp án 4 chữ số và độ tin cậy.
func (m *Model) Solve(bitmap string) (string, float32, error) {
	_, answer, conf, err := m.Recognize(bitmap)
	return answer, conf, err
}

// Recognize trả về cả chuỗi đọc được (vd. "730bốn") và đáp án số (vd. "7304").
func (m *Model) Recognize(bitmap string) (text, answer string, conf float32, err error) {
	in, ok := m.preprocess(bitmap)
	if !ok {
		return "", "", 0, ErrUnsupported
	}
	logits := m.forward(in)
	text, conf = m.decode(&logits)
	if text == "" {
		return "", "", conf, ErrLowConfidence
	}
	answer, ok = textToAnswer(text)
	if !ok {
		return text, "", conf, ErrUnmapped
	}
	if conf < m.MinConfidence {
		return text, answer, conf, ErrLowConfidence
	}
	return text, answer, conf, nil
}

// preprocess: bitmap 100x20 ('0' = mực) -> ảnh xám 160x32, giá trị 0..1.
func (m *Model) preprocess(bitmap string) ([]float32, bool) {
	if len(bitmap) != Width*Height {
		return nil, false
	}
	src := make([]uint8, Width*Height)
	ink := 0
	for i := 0; i < len(bitmap); i++ {
		if bitmap[i] == '0' {
			src[i] = 0
			ink++
		} else {
			src[i] = 255
		}
	}
	if ink == 0 {
		return nil, false
	}
	return resizeBilinear(src, Width, Height, inputW, inputH), true
}

// resizeBilinear resize ảnh xám, trả về giá trị float32 0..1.
func resizeBilinear(src []uint8, sw, sh, dw, dh int) []float32 {
	out := make([]float32, dh*dw)
	for y := 0; y < dh; y++ {
		fy := (float64(y)+0.5)*float64(sh)/float64(dh) - 0.5
		if fy < 0 {
			fy = 0
		}
		y0 := int(fy)
		if y0 > sh-1 {
			y0 = sh - 1
		}
		y1 := y0 + 1
		if y1 > sh-1 {
			y1 = sh - 1
		}
		wy := fy - float64(y0)
		for x := 0; x < dw; x++ {
			fx := (float64(x)+0.5)*float64(sw)/float64(dw) - 0.5
			if fx < 0 {
				fx = 0
			}
			x0 := int(fx)
			if x0 > sw-1 {
				x0 = sw - 1
			}
			x1 := x0 + 1
			if x1 > sw-1 {
				x1 = sw - 1
			}
			wx := fx - float64(x0)
			v00 := float64(src[y0*sw+x0])
			v01 := float64(src[y0*sw+x1])
			v10 := float64(src[y1*sw+x0])
			v11 := float64(src[y1*sw+x1])
			v := (1-wy)*((1-wx)*v00+wx*v01) + wy*((1-wx)*v10+wx*v11)
			out[y*dw+x] = float32(v / 255)
		}
	}
	return out
}

func (m *Model) forward(in []float32) [steps][classes]float32 {
	x := in
	ch, h, w := 1, inputH, inputW
	for _, c := range m.convs {
		x, h, w = convRelu(x, ch, h, w, c)
		ch = c.outC
		if c.poolH > 0 {
			x, h, w = maxPool(x, ch, h, w, c.poolH, c.poolW, c.poolSH, c.poolSW)
		}
	}

	// x: [C][1][steps] -> seq [steps][C], rồi MatMul + bias.
	var logits [steps][classes]float32
	for t := 0; t < steps; t++ {
		for o := 0; o < classes; o++ {
			s := m.headB[o]
			for k := 0; k < ch; k++ {
				s += x[k*steps+t] * m.headW[k*classes+o]
			}
			logits[t][o] = s
		}
	}
	return logits
}

func convRelu(in []float32, inC, h, w int, c conv) ([]float32, int, int) {
	oh := h + 2*c.padT - c.kh + 1
	ow := w + 2*c.padL - c.kw + 1
	out := make([]float32, c.outC*oh*ow)

	// Đệm input một lần để bỏ kiểm tra biên trong vòng lặp conv.
	ph, pw := h+2*c.padT, w+2*c.padL
	pad := make([]float32, inC*ph*pw)
	for ic := 0; ic < inC; ic++ {
		ib := ic * h * w
		pb := ic * ph * pw
		for y := 0; y < h; y++ {
			copy(pad[pb+(y+c.padT)*pw+c.padL:], in[ib+y*w:ib+(y+1)*w])
		}
	}

	nw := runtime.NumCPU()
	if nw > c.outC {
		nw = c.outC
	}
	var wg sync.WaitGroup
	for wk := 0; wk < nw; wk++ {
		lo := wk * c.outC / nw
		hi := (wk + 1) * c.outC / nw
		if lo >= hi {
			continue
		}
		wg.Add(1)
		go func(lo, hi int) {
			defer wg.Done()
			for oc := lo; oc < hi; oc++ {
				baseW := oc * c.inC * c.kh * c.kw
				for y := 0; y < oh; y++ {
					for x := 0; x < ow; x++ {
						s := c.b[oc]
						for ic := 0; ic < c.inC; ic++ {
							pb := ic * ph * pw
							wb := baseW + ic*c.kh*c.kw
							row := pb + y*pw + x
							for ky := 0; ky < c.kh; ky++ {
								pr := row + ky*pw
								wr := wb + ky*c.kw
								for kx := 0; kx < c.kw; kx++ {
									s += pad[pr+kx] * c.w[wr+kx]
								}
							}
						}
						if s < 0 {
							s = 0
						}
						out[oc*oh*ow+y*ow+x] = s
					}
				}
			}
		}(lo, hi)
	}
	wg.Wait()
	return out, oh, ow
}

func maxPool(in []float32, ch, h, w, kh, kw, sh, sw int) ([]float32, int, int) {
	oh := (h-kh)/sh + 1
	ow := (w-kw)/sw + 1
	out := make([]float32, ch*oh*ow)
	for c := 0; c < ch; c++ {
		ib := c * h * w
		ob := c * oh * ow
		for y := 0; y < oh; y++ {
			for x := 0; x < ow; x++ {
				mx := float32(math.Inf(-1))
				for ky := 0; ky < kh; ky++ {
					for kx := 0; kx < kw; kx++ {
						v := in[ib+(y*sh+ky)*w+x*sw+kx]
						if v > mx {
							mx = v
						}
					}
				}
				out[ob+y*ow+x] = mx
			}
		}
	}
	return out, oh, ow
}

func (m *Model) decode(logits *[steps][classes]float32) (string, float32) {
	var sb strings.Builder
	prev := 0
	conf := float32(1)
	for t := 0; t < steps; t++ {
		best := 0
		for c := 1; c < classes; c++ {
			if logits[t][c] > logits[t][best] {
				best = c
			}
		}
		// softmax tại vị trí best
		mx := logits[t][best]
		var sum float64
		for c := 0; c < classes; c++ {
			sum += math.Exp(float64(logits[t][c] - mx))
		}
		p := float32(1 / sum)
		if best != 0 && best != prev {
			sb.WriteString(m.dict[best-1])
			if p < conf {
				conf = p
			}
		}
		prev = best
	}
	if sb.Len() == 0 {
		return "", 0
	}
	return sb.String(), conf
}

var digitWords = [...]string{"không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"}

var wordDigits = func() map[string]byte {
	m := make(map[string]byte, len(digitWords))
	for i, w := range digitWords {
		m[w] = byte('0' + i)
	}
	return m
}()

// textToAnswer map "730bốn" -> "7304". Nếu từ bị đọc lệch, thử map mờ
// (Levenshtein <= 2), ưu tiên từ mà các ký tự xuất hiện đúng thứ tự.
func textToAnswer(text string) (string, bool) {
	i := 0
	for i < len(text) && text[i] >= '0' && text[i] <= '9' {
		i++
	}
	head, tail := text[:i], text[i:]
	if head == "" {
		return "", false
	}
	if tail == "" {
		// Model có thể trả thẳng toàn chữ số (hiếm); chấp nhận 3-4 số.
		if len(head) == 3 || len(head) == 4 {
			return head, true
		}
		return "", false
	}
	if d, ok := wordDigits[tail]; ok {
		return head + string(d), true
	}
	if len(tail) == 1 && tail[0] >= '0' && tail[0] <= '9' {
		return head + tail, true
	}

	best := ""
	bestDist, bestLenDiff := 99, 99
	bestSub := false
	for _, w := range digitWords {
		d := levenshtein(tail, w)
		if d > 2 {
			continue
		}
		sub := isSubsequence(tail, w)
		ld := abs(len([]rune(w)) - len([]rune(tail)))
		if best == "" ||
			(sub && !bestSub) ||
			(sub == bestSub && (d < bestDist ||
				(d == bestDist && ld < bestLenDiff))) {
			best, bestDist, bestLenDiff, bestSub = w, d, ld, sub
		}
	}
	if best == "" {
		return "", false
	}
	return head + string(wordDigits[best]), true
}

func isSubsequence(s, sub string) bool {
	r := []rune(s)
	j := 0
	for _, c := range sub {
		for j < len(r) && r[j] != c {
			j++
		}
		if j == len(r) {
			return false
		}
		j++
	}
	return true
}

func levenshtein(a, b string) int {
	ra, rb := []rune(a), []rune(b)
	if len(ra) < len(rb) {
		ra, rb = rb, ra
	}
	prev := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		cur := make([]int, len(rb)+1)
		cur[0] = i
		for j := 1; j <= len(rb); j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			cur[j] = min3(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
		}
		prev = cur
	}
	return prev[len(rb)]
}

func min3(a, b, c int) int {
	if b < a {
		a = b
	}
	if c < a {
		a = c
	}
	return a
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}
