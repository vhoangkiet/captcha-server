package ocr

import (
	"encoding/binary"
	"errors"
	"fmt"
)

// Model là nội dung file captcha.bin (port từ app.fo của AVATAR_NST).
type Model struct {
	BaseX      int // lề trái của cụm 3 chữ số
	Advance    int // khoảng cách giữa 3 chữ số
	GlyphW     int // rộng template chữ số
	LastOffset int // offset tới vùng ký tự cuối
	LastW      int // rộng template ký tự cuối (từ tiếng Việt)
	GlyphH     int // cao template
	MinBlob    int // đốm mực tối thiểu
	Threshold  int // ngưỡng kẹp khi tra bảng điểm

	Table []int32    // bảng điểm 256 mục (log-likelihood)
	First [10][]byte // 10 chữ số
	Last  [10][]byte // 10 tên số bằng chữ
}

// LoadBytes đọc model từ nội dung captcha.bin.
func LoadBytes(data []byte) (*Model, error) {
	if len(data) < 8 {
		return nil, errors.New("model quá ngắn")
	}

	m := &Model{
		BaseX:      int(data[0]),
		Advance:    int(data[1]),
		GlyphW:     int(data[2]),
		LastOffset: int(data[3]),
		LastW:      int(data[4]),
		GlyphH:     int(data[5]),
		MinBlob:    int(data[6]),
		Threshold:  int(data[7]),
	}
	if m.GlyphH <= 0 || m.GlyphW <= 0 || m.LastW <= 0 {
		return nil, errors.New("header model không hợp lệ")
	}

	off := 8
	if len(data) < off+256*4 {
		return nil, errors.New("model thiếu bảng điểm")
	}
	m.Table = make([]int32, 256)
	for i := 0; i < 256; i++ {
		m.Table[i] = int32(binary.BigEndian.Uint32(data[off : off+4]))
		off += 4
	}

	var err error
	if m.First, off, err = readTemplates(data, off, m.GlyphH, m.GlyphW); err != nil {
		return nil, err
	}
	if m.Last, off, err = readTemplates(data, off, m.GlyphH, m.LastW); err != nil {
		return nil, err
	}

	for i := 0; i < 10; i++ {
		if m.First[i] == nil {
			return nil, fmt.Errorf("model thiếu mẫu chữ số %d", i)
		}
		if m.Last[i] == nil {
			return nil, fmt.Errorf("model thiếu mẫu chữ %d", i)
		}
	}
	return m, nil
}

func readTemplates(data []byte, off, h, w int) ([10][]byte, int, error) {
	var out [10][]byte
	n := h * w
	for i := 0; i < 10; i++ {
		if off+1+n > len(data) {
			return out, off, errors.New("model bị cắt")
		}
		present := data[off] != 0
		off++
		if present {
			cell := make([]byte, n)
			copy(cell, data[off:off+n])
			out[i] = cell
		}
		off += n
	}
	return out, off, nil
}
