package hosts

import (
	"os"
	"strings"
	"testing"
)

func TestBindUnbindBytes(t *testing.T) {
	// Test logic trên một file hosts giả lập thông qua hàm thuần.
	domain := "example.test"
	base := "127.0.0.1 localhost\n"
	if ok, _ := isBoundBytes([]byte(base), domain); ok {
		t.Fatal("chưa bind mà báo đã bind")
	}
	bound := markerLine(domain) + "\n" + base
	if ok, _ := isBoundBytes([]byte(bound), domain); !ok {
		t.Fatal("bind rồi mà không nhận ra")
	}
	if !strings.Contains(bound, domain) {
		t.Fatal("thiếu domain")
	}
	_ = os.Getenv
}
