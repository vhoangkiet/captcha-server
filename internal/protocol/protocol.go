// Package protocol mô phỏng đúng lớp mã hoá của client J2ME:
// AES-256-CBC, IV = 16 byte 0, PKCS#7, base64 chuẩn.
package protocol

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
)

// DefaultKey là key hardcode trong client (u3.java / vh.java).
const DefaultKey = "k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb"

var (
	ErrCiphertext = errors.New("dữ liệu mã hoá không hợp lệ")
	ErrPadding    = errors.New("padding không hợp lệ")
)

// Decrypt nhận body base64 do client gửi, trả về JSON gốc.
func Decrypt(body []byte, key []byte) ([]byte, error) {
	s := strings.TrimSpace(string(body))

	raw, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		raw, err = base64.RawStdEncoding.DecodeString(s)
		if err != nil {
			return nil, fmt.Errorf("base64: %w", err)
		}
	}

	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || len(raw)%block.BlockSize() != 0 {
		return nil, ErrCiphertext
	}

	iv := make([]byte, block.BlockSize()) // client dùng IV toàn số 0
	out := make([]byte, len(raw))
	cipher.NewCBCDecrypter(block, iv).CryptBlocks(out, raw)

	return pkcs7Unpad(out, block.BlockSize())
}

// Encrypt mã hoá JSON trả về cho client, trả về base64 ASCII.
func Encrypt(plain []byte, key []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}

	pad := block.BlockSize() - len(plain)%block.BlockSize()
	data := make([]byte, len(plain)+pad)
	copy(data, plain)
	for i := len(plain); i < len(data); i++ {
		data[i] = byte(pad)
	}

	iv := make([]byte, block.BlockSize())
	out := make([]byte, len(data))
	cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, data)

	return []byte(base64.StdEncoding.EncodeToString(out)), nil
}

func pkcs7Unpad(b []byte, size int) ([]byte, error) {
	if len(b) == 0 || len(b)%size != 0 {
		return nil, ErrPadding
	}
	n := int(b[len(b)-1])
	if n == 0 || n > size || n > len(b) {
		return nil, ErrPadding
	}
	for _, c := range b[len(b)-n:] {
		if int(c) != n {
			return nil, ErrPadding
		}
	}
	return b[:len(b)-n], nil
}

// CaptchaRequest là các field client gửi lên trong u3.java.
type CaptchaRequest struct {
	CaptchaText           string `json:"captchaText"`
	UserName              string `json:"userName"`
	Memory                int64  `json:"memory"`
	ProviderAndClientType string `json:"providerAndClientType"`
	Platform              string `json:"platform"`
}

// CaptchaResponse là body mà vh.java mong đợi.
type CaptchaResponse struct {
	Status  int    `json:"status"`
	Captcha string `json:"captcha,omitempty"`
	Message string `json:"message,omitempty"`
}
