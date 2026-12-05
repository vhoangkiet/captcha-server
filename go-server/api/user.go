package api

import (
	"net/http"
	"strings"
)

// handleUserInfo: GET /v1/user/info?username=ten_tk
// Trả JSON thường (không mã hoá) để tiện kiểm tra bằng trình duyệt/curl.
func (s *Server) handleUserInfo(w http.ResponseWriter, r *http.Request) {
	if s.licenses == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "license chưa được cấu hình",
		})
		return
	}

	username := strings.TrimSpace(r.URL.Query().Get("username"))
	if username == "" {
		username = strings.TrimSpace(r.URL.Query().Get("user"))
	}
	if username == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "thiếu tham số username",
		})
		return
	}

	writeJSON(w, http.StatusOK, s.licenses.Info(username))
}
