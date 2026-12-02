package protocol

import (
	"bytes"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	key := []byte(DefaultKey)
	plain := []byte(`{"captchaText":"0101","userName":"test","memory":12345}`)

	enc, err := Encrypt(plain, key)
	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}
	dec, err := Decrypt(enc, key)
	if err != nil {
		t.Fatalf("Decrypt: %v", err)
	}
	if !bytes.Equal(dec, plain) {
		t.Fatalf("round-trip lệch:\n got=%s\nwant=%s", dec, plain)
	}
}

// Vector sinh bằng OpenSSL (tương thích Java Cipher "AES/CBC/PKCS5Padding"):
//
//	printf %s "$PLAIN" | openssl enc -aes-256-cbc \
//	  -K 6b354e5a...576762 -iv 00000000000000000000000000000000 -base64 -A
func TestDecryptJavaVector(t *testing.T) {
	const plain = `{"captchaText":"0101","userName":"test","memory":12345,"providerAndClientType":"a:b:c","platform":"nokia"}`
	const cipherB64 = "C8vmy0Z4umG+7jA8HuC+8T3W2pt/WUUZUz9PN2LqRvOUe44TNRO/rz8ocE5O9w9HHWCqp5RgtH4nETW8RgVXEGRCr5mrlu8ogU5zIe3EqqP0RCJ8xg44omctHNVgTByYg2ci69VBQ5v6hmbq4ph6jQ=="

	dec, err := Decrypt([]byte(cipherB64), []byte(DefaultKey))
	if err != nil {
		t.Fatalf("Decrypt vector: %v", err)
	}
	if string(dec) != plain {
		t.Fatalf("giải mã sai:\n got=%s\nwant=%s", dec, plain)
	}
}

func TestBadPadding(t *testing.T) {
	key := []byte(DefaultKey)
	enc, err := Encrypt([]byte("hello"), key)
	if err != nil {
		t.Fatal(err)
	}
	// Đổi 1 ký tự base64 cuối để padding hỏng.
	bad := append([]byte(nil), enc...)
	if bad[len(bad)-1] == 'A' {
		bad[len(bad)-1] = 'B'
	} else {
		bad[len(bad)-1] = 'A'
	}
	if _, err := Decrypt(bad, key); err == nil {
		t.Fatal("mong đợi lỗi padding")
	}
}
