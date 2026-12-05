// Package cnn nhận dạng captcha bằng CNN 4 đầu ra (3 số + 1 từ).
package cnn

import (
	"encoding/binary"
	"errors"
	"math"
	"os"

	"captcha-server/go-server/mlp"
)

var (
	ErrUnsupported   = mlp.ErrUnsupported
	ErrLowConfidence = mlp.ErrLowConfidence
)

type conv struct {
	outC, inC, kh, kw int
	w, b              []float32
}

type head struct {
	outC, inC int
	w, b      []float32
}

// Model là trọng số CNN đã train, BatchNorm đã gộp vào conv.
type Model struct {
	Ch    int
	Digit []conv
	HeadD head
	Word  []conv
	HeadW head
	Ref   []uint8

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
	if len(data) < 16 || string(data[:4]) != "CNN1" {
		return nil, errors.New("model CNN không hợp lệ")
	}
	ver := int(int32(binary.LittleEndian.Uint32(data[4:8])))
	ch := int(int32(binary.LittleEndian.Uint32(data[8:12])))
	nconv := int(int32(binary.LittleEndian.Uint32(data[12:16])))
	if ver != 1 || ch <= 0 || nconv != 5 {
		return nil, errors.New("phiên bản/kích thước CNN không hỗ trợ")
	}
	m := &Model{Ch: ch}
	off := 16
	var err error
	for i := 0; i < nconv; i++ {
		var c conv
		if c, off, err = readConv(data, off); err != nil {
			return nil, err
		}
		m.Digit = append(m.Digit, c)
	}
	if m.HeadD, off, err = readHead(data, off); err != nil {
		return nil, err
	}
	for i := 0; i < nconv; i++ {
		var c conv
		if c, off, err = readConv(data, off); err != nil {
			return nil, err
		}
		m.Word = append(m.Word, c)
	}
	if m.HeadW, off, err = readHead(data, off); err != nil {
		return nil, err
	}
	if len(data) < off+mlp.Width*mlp.Height {
		return nil, errors.New("model CNN thiếu ảnh tham chiếu")
	}
	m.Ref = append([]uint8(nil), data[off:off+mlp.Width*mlp.Height]...)
	m.MinConfidence = 0.95
	return m, nil
}

func readConv(data []byte, off int) (conv, int, error) {
	if len(data) < off+16 {
		return conv{}, off, errors.New("model CNN bị cắt")
	}
	c := conv{
		outC: int(int32(binary.LittleEndian.Uint32(data[off:]))),
		inC:  int(int32(binary.LittleEndian.Uint32(data[off+4:]))),
		kh:   int(int32(binary.LittleEndian.Uint32(data[off+8:]))),
		kw:   int(int32(binary.LittleEndian.Uint32(data[off+12:]))),
	}
	off += 16
	if c.outC <= 0 || c.inC <= 0 || c.kh <= 0 || c.kw <= 0 || c.kh > 9 || c.kw > 9 {
		return conv{}, off, errors.New("layer CNN không hợp lệ")
	}
	var err error
	if c.w, off, err = readFloats(data, off, c.outC*c.inC*c.kh*c.kw); err != nil {
		return conv{}, off, err
	}
	if c.b, off, err = readFloats(data, off, c.outC); err != nil {
		return conv{}, off, err
	}
	return c, off, nil
}

func readHead(data []byte, off int) (head, int, error) {
	if len(data) < off+8 {
		return head{}, off, errors.New("model CNN bị cắt")
	}
	h := head{
		outC: int(int32(binary.LittleEndian.Uint32(data[off:]))),
		inC:  int(int32(binary.LittleEndian.Uint32(data[off+4:]))),
	}
	off += 8
	if h.outC <= 0 || h.inC <= 0 {
		return head{}, off, errors.New("head CNN không hợp lệ")
	}
	var err error
	if h.w, off, err = readFloats(data, off, h.outC*h.inC); err != nil {
		return head{}, off, err
	}
	if h.b, off, err = readFloats(data, off, h.outC); err != nil {
		return head{}, off, err
	}
	return h, off, nil
}

func readFloats(data []byte, off, n int) ([]float32, int, error) {
	if n < 0 || len(data) < off+n*4 {
		return nil, off, errors.New("model CNN bị cắt")
	}
	out := make([]float32, n)
	for i := 0; i < n; i++ {
		out[i] = math.Float32frombits(binary.LittleEndian.Uint32(data[off+i*4:]))
	}
	return out, off + n*4, nil
}

// Solve trả về chuỗi 4 chữ số và độ tin cậy.
func (m *Model) Solve(bitmap string) (string, float32, error) {
	if len(bitmap) != mlp.Width*mlp.Height {
		return "", 0, ErrUnsupported
	}
	g, ok := mlp.Prepare(bitmap, m.Ref)
	if !ok {
		return "", 0, ErrUnsupported
	}
	probs := m.forward(g)

	var out [mlp.Slots]byte
	conf := float32(1)
	for s := 0; s < mlp.Slots; s++ {
		best := 0
		for c := 1; c < mlp.Classes; c++ {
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

func (m *Model) forward(g []uint8) [mlp.Slots][mlp.Classes]float32 {
	var probs [mlp.Slots][mlp.Classes]float32
	for i := 0; i < 3; i++ {
		in := make([]float32, mlp.Height*mlp.GlyphW)
		x0 := 8 + i*mlp.Adv
		for y := 0; y < mlp.Height; y++ {
			for x := 0; x < mlp.GlyphW; x++ {
				in[y*mlp.GlyphW+x] = float32(g[y*mlp.Width+x0+x])
			}
		}
		f := runTrunk(in, mlp.Height, mlp.GlyphW, m.Digit)
		probs[i] = softmax(linear(f, m.HeadD))
	}

	in := make([]float32, mlp.Height*mlp.WordW)
	x0 := 8 + 3*mlp.Adv + mlp.Gap
	for y := 0; y < mlp.Height; y++ {
		for x := 0; x < mlp.WordW; x++ {
			in[y*mlp.WordW+x] = float32(g[y*mlp.Width+x0+x])
		}
	}
	f := runTrunk(in, mlp.Height, mlp.WordW, m.Word)
	probs[3] = softmax(linear(f, m.HeadW))
	return probs
}

func runTrunk(in []float32, h, w int, layers []conv) []float32 {
	x := in
	ch := 1
	for i, l := range layers {
		x = convReLU(x, h, w, ch, l)
		ch = l.outC
		if i == 1 || i == 3 {
			x, h, w = maxPool(x, h, w, ch)
		}
	}
	return globalAvg(x, h, w, ch)
}

func convReLU(in []float32, h, w, inC int, l conv) []float32 {
	out := make([]float32, l.outC*h*w)
	for oc := 0; oc < l.outC; oc++ {
		baseW := oc * l.inC * l.kh * l.kw
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				s := l.b[oc]
				for ic := 0; ic < l.inC; ic++ {
					ib := ic * h * w
					wb := baseW + ic*l.kh*l.kw
					for ky := 0; ky < l.kh; ky++ {
						iy := y + ky - 1
						if iy < 0 || iy >= h {
							continue
						}
						for kx := 0; kx < l.kw; kx++ {
							ix := x + kx - 1
							if ix < 0 || ix >= w {
								continue
							}
							s += in[ib+iy*w+ix] * l.w[wb+ky*l.kw+kx]
						}
					}
				}
				if s > 0 {
					out[oc*h*w+y*w+x] = s
				}
			}
		}
	}
	return out
}

func maxPool(in []float32, h, w, ch int) ([]float32, int, int) {
	oh, ow := h/2, w/2
	out := make([]float32, ch*oh*ow)
	for c := 0; c < ch; c++ {
		ib := c * h * w
		ob := c * oh * ow
		for y := 0; y < oh; y++ {
			for x := 0; x < ow; x++ {
				maxv := float32(math.Inf(-1))
				for dy := 0; dy < 2; dy++ {
					for dx := 0; dx < 2; dx++ {
						v := in[ib+(2*y+dy)*w+2*x+dx]
						if v > maxv {
							maxv = v
						}
					}
				}
				out[ob+y*ow+x] = maxv
			}
		}
	}
	return out, oh, ow
}

func globalAvg(in []float32, h, w, ch int) []float32 {
	out := make([]float32, ch)
	n := h * w
	for c := 0; c < ch; c++ {
		var s float32
		for i := 0; i < n; i++ {
			s += in[c*n+i]
		}
		out[c] = s / float32(n)
	}
	return out
}

func linear(in []float32, h head) []float32 {
	out := make([]float32, h.outC)
	for o := 0; o < h.outC; o++ {
		s := h.b[o]
		base := o * h.inC
		for i := 0; i < h.inC; i++ {
			s += in[i] * h.w[base+i]
		}
		out[o] = s
	}
	return out
}

func softmax(a []float32) [mlp.Classes]float32 {
	var out [mlp.Classes]float32
	maxv := a[0]
	for _, v := range a[1:] {
		if v > maxv {
			maxv = v
		}
	}
	var sum float32
	for i, v := range a {
		e := float32(math.Exp(float64(v - maxv)))
		out[i] = e
		sum += e
	}
	for i := range out {
		out[i] /= sum
	}
	return out
}
