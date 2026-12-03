package ocr

import (
	"fmt"
	"os"
	"testing"
)

func TestTmpDown(t *testing.T) {
	b, _ := os.ReadFile("../../captcha.bin")
	m, _ := LoadBytes(b)
	for tag, h := range map[string]int{"a": 12, "b": 12, "c": 11, "d": 12} {
		fmt.Println("== variant", tag)
		for i := 1; i <= 20; i++ {
			raw, err := os.ReadFile(fmt.Sprintf("/tmp/opencode/cells/down/n%02d_%s.txt", i, tag))
			if err != nil {
				continue
			}
			res, err := m.Solve(string(raw), Config{Height: h, InkChar: '0'})
			if err != nil {
				fmt.Printf("%d err %v\n", i, err)
				continue
			}
			fmt.Printf("%d %s score=%d w=%d h=%d | ", i, res.Text, res.Score, res.Width, res.Height)
		}
		fmt.Println()
	}
}
