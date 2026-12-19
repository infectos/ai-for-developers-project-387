package server_test

import (
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/server"
)

func TestHealth(t *testing.T) {
	handler, err := server.NewHandler()
	if err != nil {
		t.Fatalf("create handler: %v", err)
	}
	ts := httptest.NewServer(handler)
	defer ts.Close()

	client := ts.Client()
	client.Timeout = 5 * time.Second
	client.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	resp, err := client.Get(ts.URL + "/api/health")
	if err != nil {
		t.Fatalf("GET /api/health: %v", err)
	}
	defer func() {
		if err := resp.Body.Close(); err != nil {
			t.Errorf("close response body: %v", err)
		}
	}()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("HTTP status = %d, want %d", resp.StatusCode, http.StatusOK)
	}
	contentType := resp.Header.Get("Content-Type")
	mediaType, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		t.Fatalf("parse Content-Type %q: %v", contentType, err)
	}
	if mediaType != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", contentType)
	}

	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read response body: %v", err)
	}
	var body map[string]any
	if err := json.Unmarshal(data, &body); err != nil {
		t.Fatalf("decode response %q: %v", data, err)
	}
	if got := body["status"]; got != "ok" {
		t.Fatalf("status = %#v, want \"ok\"", got)
	}
}
