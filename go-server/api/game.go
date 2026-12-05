package api

import (
	"crypto/md5"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"captcha-server/go-server/protocol"
)

// AvItem là 1 cặp từ của cô giáo (chưa base64).
type AvItem struct {
	Question string `json:"question"`
	Answer   string `json:"answer"`
}

// GameConfig là dữ liệu giả lập backend upxu.net cho các action phụ.
type GameConfig struct {
	Version           string   `json:"version"`
	HeadNoti          string   `json:"head_noti"`
	MainNoti          string   `json:"main_noti"`
	UpdateNoti        string   `json:"update_noti"`
	IsEventSupport    bool     `json:"is_event_support"`
	IsAutoLogin       bool     `json:"is_auto_login"`
	IsDraw            bool     `json:"is_draw"`
	ListNPC           string   `json:"list_npc"`
	ListMap           string   `json:"list_map"`
	ListMenu          string   `json:"list_menu"`
	ListBlockUsers    string   `json:"list_block_users"`
	RoamingTime       int      `json:"roaming_time"`
	MaxArea           int      `json:"max_area"`
	DelayWheel        int      `json:"delay_wheel"`
	RotateCode        int      `json:"rotate_code"`
	RotateName        string   `json:"rotate_name"`
	EventChat         string   `json:"event_chat"`
	FishMatchingNoti  string   `json:"fish_matching_noti"`
	FarmCodeData      any      `json:"farm_code_data"`
	EventMatchingNoti []any    `json:"event_matching_noti"`
	FishingStatus     int      `json:"fishing_status"`
	FishingColor2     [3]int   `json:"fishing_color2"`
	FishingMessage    string   `json:"fishing_message"`
	PeriodCaptchaMsg  string   `json:"period_captcha_message"`
	AvEnglish         []AvItem `json:"av_english"`
	AvVietnam         []AvItem `json:"av_vietnam"`
}

// DefaultGameConfig trả về bộ giá trị an toàn để client chạy được ngay.
func DefaultGameConfig() GameConfig {
	return GameConfig{
		Version:           "Avatar26118",
		MainNoti:          "Chúc bạn cày cuốc vui vẻ! Nhớ giữ nick cẩn thận nhé!",
		IsEventSupport:    true,
		ListMap:           "0",
		ListMenu:          "Auto-0",
		FarmCodeData:      map[string]any{},
		EventMatchingNoti: []any{},
		FishingStatus:     1,
		FishingColor2:     [3]int{0, 0, 0},
		FishingMessage:    "Auto câu cá đã bật",
		PeriodCaptchaMsg:  "Captcha: không giới hạn",
		AvEnglish:         []AvItem{},
		AvVietnam:         []AvItem{},
	}
}

// Normalized điền các field còn thiếu để client không bị lỗi parse.
func (g GameConfig) Normalized() GameConfig {
	if strings.TrimSpace(g.Version) == "" {
		return DefaultGameConfig()
	}
	d := DefaultGameConfig()
	if g.FarmCodeData == nil {
		g.FarmCodeData = map[string]any{}
	}
	if g.EventMatchingNoti == nil {
		g.EventMatchingNoti = []any{}
	}
	if g.AvEnglish == nil {
		g.AvEnglish = []AvItem{}
	}
	if g.AvVietnam == nil {
		g.AvVietnam = []AvItem{}
	}
	if strings.TrimSpace(g.ListMap) == "" {
		g.ListMap = d.ListMap
	}
	if strings.TrimSpace(g.ListMenu) == "" {
		g.ListMenu = d.ListMenu
	}
	if g.FishingMessage == "" {
		g.FishingMessage = d.FishingMessage
	}
	if g.PeriodCaptchaMsg == "" {
		g.PeriodCaptchaMsg = d.PeriodCaptchaMsg
	}
	return g
}

// derivedKey = md5hex(tên action) — đúng như tv.j() trong client.
func derivedKey(name string) []byte {
	sum := md5.Sum([]byte(name))
	return []byte(hex.EncodeToString(sum[:]))
}

type baseRequest struct {
	Time                  int64  `json:"time"`
	UserName              string `json:"userName"`
	Memory                int64  `json:"memory"`
	ProviderAndClientType string `json:"providerAndClientType"`
	Platform              string `json:"platform"`
	Question              string `json:"question"`
	Answer                string `json:"answer"`
	Type                  string `json:"type"`
}

// handleRootPost định tuyến request theo header msgType.
func (s *Server) handleRootPost(w http.ResponseWriter, r *http.Request) {
	action := strings.ToLower(strings.TrimSpace(r.Header.Get("msgType")))
	switch action {
	case "", "decaptcha":
		s.handleCaptcha(w, r)
	case "getdefaultdata":
		s.handleDefaultData(w, r)
	case "getperiodcaptcha":
		s.handlePeriodCaptcha(w, r)
	case "getfishing":
		s.handleFishing(w, r)
	case "getavdata":
		s.handleAvData(w, r)
	case "saveavdata":
		s.handleSaveAvData(w, r)
	default:
		s.logger.Printf("msgType không hỗ trợ: %q (ip=%s)", action, clientIP(r))
		s.replyWithKey(w, s.cfg.AESKey, protocol.CaptchaResponse{
			Status:  0,
			Message: "action không hỗ trợ",
		})
	}
}

type defaultDataResponse struct {
	Version           string `json:"version"`
	HeadNoti          string `json:"headNoti"`
	MainNoti          string `json:"mainNoti"`
	UpdateNoti        string `json:"updateNoti"`
	IsEventSupport    bool   `json:"isEventSupport"`
	IsAutoLogin       bool   `json:"isAutoLogin"`
	IsDraw            bool   `json:"isDraw"`
	ListNPC           string `json:"listNPC"`
	ListMap           string `json:"listMap"`
	ListMenu          string `json:"listMenu"`
	ListBlockUsers    string `json:"listBlockUsers"`
	RoamingTime       int    `json:"roamingTime"`
	MaxArea           int    `json:"maxArea"`
	DelayWheel        int    `json:"delayWheel"`
	RotateCode        int    `json:"rotateCode"`
	RotateName        string `json:"rotateName"`
	EventChat         string `json:"eventChat"`
	FishMatchingNoti  string `json:"fishMatchingNoti"`
	FarmCodeData      any    `json:"farmCodeData"`
	EventMatchingNoti []any  `json:"eventMatchingNoti"`
}

// handleDefaultData: body client gửi là chuỗi "get" (plain), response mã hoá key thô.
func (s *Server) handleDefaultData(w http.ResponseWriter, r *http.Request) {
	g := s.cfg.Game
	resp := defaultDataResponse{
		Version:           g.Version,
		HeadNoti:          g.HeadNoti,
		MainNoti:          g.MainNoti,
		UpdateNoti:        g.UpdateNoti,
		IsEventSupport:    g.IsEventSupport,
		IsAutoLogin:       g.IsAutoLogin,
		IsDraw:            g.IsDraw,
		ListNPC:           g.ListNPC,
		ListMap:           g.ListMap,
		ListMenu:          g.ListMenu,
		ListBlockUsers:    g.ListBlockUsers,
		RoamingTime:       g.RoamingTime,
		MaxArea:           g.MaxArea,
		DelayWheel:        g.DelayWheel,
		RotateCode:        g.RotateCode,
		RotateName:        g.RotateName,
		EventChat:         g.EventChat,
		FishMatchingNoti:  g.FishMatchingNoti,
		FarmCodeData:      g.FarmCodeData,
		EventMatchingNoti: g.EventMatchingNoti,
	}
	s.replyWithKey(w, s.cfg.AESKey, resp)
	s.logger.Printf("getDefaultData ip=%s", clientIP(r))
}

func (s *Server) handlePeriodCaptcha(w http.ResponseWriter, r *http.Request) {
	key := derivedKey("_getPeriodCaptcha")
	req, err := readAction(r, key)
	if err != nil {
		s.logger.Printf("getPeriodCaptcha ip=%s: %v", clientIP(r), err)
		s.replyWithKey(w, key, protocol.CaptchaResponse{Status: 0, Message: "dữ liệu không hợp lệ"})
		return
	}
	s.replyWithKey(w, key, map[string]any{
		"time":    req.Time,
		"message": s.cfg.Game.PeriodCaptchaMsg,
	})
	s.logger.Printf("getPeriodCaptcha ip=%s user=%q", clientIP(r), req.UserName)
}

func (s *Server) handleFishing(w http.ResponseWriter, r *http.Request) {
	key := derivedKey("_getFishing")
	req, err := readAction(r, key)
	if err != nil {
		s.logger.Printf("getFishing ip=%s: %v", clientIP(r), err)
		s.replyWithKey(w, key, protocol.CaptchaResponse{Status: 0, Message: "dữ liệu không hợp lệ"})
		return
	}
	g := s.cfg.Game
	s.replyWithKey(w, key, map[string]any{
		"time":    req.Time,
		"status":  g.FishingStatus,
		"color2":  g.FishingColor2,
		"message": g.FishingMessage,
	})
	s.logger.Printf("getFishing ip=%s user=%q -> status=%d", clientIP(r), req.UserName, g.FishingStatus)
}

func (s *Server) handleAvData(w http.ResponseWriter, r *http.Request) {
	key := derivedKey("_getAvData")
	req, err := readAction(r, key)
	if err != nil {
		s.logger.Printf("getAvData ip=%s: %v", clientIP(r), err)
		s.replyWithKey(w, key, protocol.CaptchaResponse{Status: 0, Message: "dữ liệu không hợp lệ"})
		return
	}
	s.replyWithKey(w, key, map[string]any{
		"time":    req.Time,
		"english": encodeAv(s.cfg.Game.AvEnglish),
		"vietnam": encodeAv(s.cfg.Game.AvVietnam),
	})
	s.logger.Printf("getAvData ip=%s", clientIP(r))
}

func (s *Server) handleSaveAvData(w http.ResponseWriter, r *http.Request) {
	key := derivedKey("_saveAvData")
	req, err := readAction(r, key)
	if err != nil {
		s.logger.Printf("saveAvData ip=%s: %v", clientIP(r), err)
	} else {
		s.logger.Printf("saveAvData ip=%s type=%q q=%q a=%q",
			clientIP(r), req.Type, req.Question, req.Answer)
	}
	// Client (l7.java) bỏ qua nội dung response.
	s.replyWithKey(w, key, map[string]any{"status": 1})
}

func readAction(r *http.Request, key []byte) (*baseRequest, error) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	plain, err := protocol.Decrypt(body, key)
	if err != nil {
		return nil, err
	}
	var req baseRequest
	if err := json.Unmarshal(plain, &req); err != nil {
		return nil, err
	}
	return &req, nil
}

type avItemJSON struct {
	Question string `json:"question"`
	Answer   string `json:"answer"`
}

func encodeAv(items []AvItem) []avItemJSON {
	out := make([]avItemJSON, 0, len(items))
	for _, it := range items {
		out = append(out, avItemJSON{
			Question: base64.StdEncoding.EncodeToString([]byte(it.Question)),
			Answer:   base64.StdEncoding.EncodeToString([]byte(it.Answer)),
		})
	}
	return out
}
