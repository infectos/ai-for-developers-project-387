package server_test

import (
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/server"
)

const meetingTypesPath = "/api/meeting-types"
const consultation = `{"id":"consultation","name":"Консультация","description":"Обсудим ваш вопрос и наметим следующие шаги.","minutes":30}`

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	return newTestServerWithClock(t, time.Now)
}

func newTestServerWithClock(t *testing.T, now func() time.Time) *httptest.Server {
	t.Helper()
	handler, err := server.NewHandlerWithClock(now)
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(handler)
	t.Cleanup(ts.Close)
	ts.Client().Timeout = 5 * time.Second
	return ts
}

func requestJSON(t *testing.T, ts *httptest.Server, method, path, contentType, body string, status int) any {
	t.Helper()
	req, err := http.NewRequest(method, ts.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := ts.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := resp.Body.Close(); err != nil {
			t.Error(err)
		}
	}()
	got := readJSON(t, resp)
	if resp.StatusCode != status {
		t.Fatalf("%s %s: got %d %v, want %d", method, path, resp.StatusCode, got, status)
	}
	return got
}

func readJSON(t *testing.T, resp *http.Response) any {
	t.Helper()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	if mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", resp.Header.Get("Content-Type"))
	}
	var result any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func assertJSON(t *testing.T, got any, wantJSON string) {
	t.Helper()
	var want any
	if err := json.Unmarshal([]byte(wantJSON), &want); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#v, want %s", got, wantJSON)
	}
}

func listTypes(t *testing.T, ts *httptest.Server) any {
	t.Helper()
	return requestJSON(t, ts, "GET", meetingTypesPath, "", "", 200)
}

func postType(t *testing.T, ts *httptest.Server, body string, status int) any {
	t.Helper()
	return requestJSON(t, ts, "POST", meetingTypesPath, "application/json", body, status)
}

func TestCreateMeetingType(t *testing.T) {
	ts := newTestServer(t)
	assertJSON(t, listTypes(t, ts), "[]")
	assertJSON(t, postType(t, ts, consultation, 201), consultation)
	assertJSON(t, listTypes(t, ts), "["+consultation+"]")
}

func assertAPIError(t *testing.T, got any, code, field string) {
	t.Helper()
	body, ok := got.(map[string]any)
	message, _ := body["message"].(string)
	if !ok || body["code"] != code || strings.TrimSpace(message) == "" {
		t.Fatalf("got %#v, want %s and a message", got, code)
	}
	if key, exists := body["field"]; exists && key != field || !exists && field != "" {
		t.Fatalf("got %#v, want field %q", got, field)
	}
}

func TestMeetingTypeIDTaken(t *testing.T) {
	ts := newTestServer(t)
	postType(t, ts, consultation, 201)
	duplicate := strings.Replace(consultation, "Консультация", "Разбор", 1)
	assertAPIError(t, postType(t, ts, duplicate, 409), "MEETING_TYPE_ID_TAKEN", "id")
	assertJSON(t, listTypes(t, ts), "["+consultation+"]")
}

func TestMeetingTypeBoundariesAndOrder(t *testing.T) {
	ts := newTestServer(t)
	short := `{"id":"z","name":"Я","description":"Д","minutes":1}`
	quick := `{"id":"1-b-2","name":"Я","description":"Знакомство","minutes":20}`
	long := fmt.Sprintf(`{"id":"%s","name":"%s","description":"%s","minutes":540}`,
		strings.Repeat("a", 64), strings.Repeat("Я", 100), strings.Repeat("📆", 1000))
	for _, body := range []string{short, quick, long} {
		padded := strings.NewReplacer(`"name":"`, `"name":" \n`, `","minutes"`, `\t ","minutes"`).Replace(body)
		assertJSON(t, postType(t, ts, padded, 201), body)
	}
	assertJSON(t, listTypes(t, ts), "["+short+","+quick+","+long+"]")
}

func TestInvalidMeetingTypeText(t *testing.T) {
	for _, tc := range []struct{ field, old, value string }{
		{"name", "Консультация", "   "},
		{"name", "Консультация", strings.Repeat("Я", 101)},
		{"description", "Обсудим ваш вопрос и наметим следующие шаги.", ` \t `},
		{"description", "Обсудим ваш вопрос и наметим следующие шаги.", strings.Repeat("Я", 1001)},
	} {
		t.Run(tc.field, func(t *testing.T) {
			ts := newTestServer(t)
			body := strings.Replace(consultation, tc.old, tc.value, 1)
			assertAPIError(t, postType(t, ts, body, 400), "INVALID_REQUEST", tc.field)
			assertJSON(t, listTypes(t, ts), "[]")
		})
	}
}

func TestInvalidMeetingTypeRequest(t *testing.T) {
	for _, tc := range []struct{ name, body, field string }{
		{"empty", "", ""},
		{"malformed", "{", ""},
		{"invalid UTF-8", strings.Replace(consultation, "Консультация", "A\xff", 1), ""},
		{"trailing data", consultation + "{}", ""},
		{"null", "null", ""},
		{"missing id", strings.Replace(consultation, `"id":"consultation",`, "", 1), "id"},
		{"missing minutes", strings.Replace(consultation, `,"minutes":30`, "", 1), "minutes"},
		{"extra field", strings.Replace(consultation, "}", `,"endsAt":null}`, 1), ""},
		{"null name", strings.Replace(consultation, `"Консультация"`, "null", 1), "name"},
		{"empty name", strings.Replace(consultation, "Консультация", "", 1), "name"},
		{"empty description", strings.Replace(consultation, "Обсудим ваш вопрос и наметим следующие шаги.", "", 1), "description"},
		{"empty id", strings.Replace(consultation, "consultation", "", 1), "id"},
		{"long id", strings.Replace(consultation, "consultation", strings.Repeat("a", 65), 1), "id"},
		{"uppercase", strings.Replace(consultation, "consultation", "Consultation", 1), "id"},
		{"non latin", strings.Replace(consultation, "consultation", "встреча", 1), "id"},
		{"whitespace", strings.Replace(consultation, "consultation", " a", 1), "id"},
		{"leading hyphen", strings.Replace(consultation, "consultation", "-a", 1), "id"},
		{"trailing hyphen", strings.Replace(consultation, "consultation", "a-", 1), "id"},
		{"double hyphen", strings.Replace(consultation, "consultation", "a--b", 1), "id"},
		{"fraction", strings.Replace(consultation, "30", "1.5", 1), "minutes"},
		{"zero", strings.Replace(consultation, "30", "0", 1), "minutes"},
		{"too long", strings.Replace(consultation, "30", "541", 1), "minutes"},
		{"string", strings.Replace(consultation, "30", `"30"`, 1), "minutes"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ts := newTestServer(t)
			assertAPIError(t, postType(t, ts, tc.body, 400), "INVALID_REQUEST", tc.field)
			assertJSON(t, listTypes(t, ts), "[]")
		})
	}
}

func TestMeetingTypeContentType(t *testing.T) {
	ts := newTestServer(t)
	for _, contentType := range []string{"text/plain", "application/xml", ""} {
		got := requestJSON(t, ts, "POST", meetingTypesPath, contentType, consultation, 415)
		assertAPIError(t, got, "UNSUPPORTED_MEDIA_TYPE", "")
		assertJSON(t, listTypes(t, ts), "[]")
	}
	got := requestJSON(t, ts, "POST", meetingTypesPath, "application/json; charset=utf-8", consultation, 201)
	assertJSON(t, got, consultation)
}
