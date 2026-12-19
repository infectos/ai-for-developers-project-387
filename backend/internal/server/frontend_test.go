package server_test

import (
	"io"
	"mime"
	"net/http"
	"os"
	"testing"
)

func TestFrontend(t *testing.T) {
	t.Chdir(t.TempDir())
	if err := os.MkdirAll("dist/assets", 0755); err != nil {
		t.Fatal(err)
	}
	const index = "<!doctype html><div id=root></div>"
	for path, body := range map[string]string{
		"index.html":          index,
		"assets/app.js":       "export default 1",
		"assets/app.css":      "body {}",
		"assets/calendar.svg": "<svg/>",
	} {
		if err := os.WriteFile("dist/"+path, []byte(body), 0644); err != nil {
			t.Fatal(err)
		}
	}

	ts := newTestServer(t)
	ts.Client().CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	for _, tc := range []struct {
		path            string
		status          int
		mediaType, body string
	}{
		{"/", 200, "text/html", index},
		{"/owner", 200, "text/html", index},
		{"/book/consultation", 200, "text/html", index},
		{"/assets/app.js", 200, "text/javascript", "export default 1"},
		{"/assets/app.css", 200, "text/css", "body {}"},
		{"/assets/calendar.svg", 200, "image/svg+xml", "<svg/>"},
		{"/assets/missing.js", 404, "text/plain", "404 page not found\n"},
		{"/api/unknown", 404, "text/plain", "404 page not found\n"},
		{"/unknown", 404, "text/plain", "404 page not found\n"},
	} {
		t.Run(tc.path, func(t *testing.T) {
			resp, err := ts.Client().Get(ts.URL + tc.path)
			if err != nil {
				t.Fatal(err)
			}
			defer func() {
				if err := resp.Body.Close(); err != nil {
					t.Error(err)
				}
			}()
			body, err := io.ReadAll(resp.Body)
			if err != nil {
				t.Fatal(err)
			}
			mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
			if err != nil {
				t.Fatal(err)
			}
			if resp.StatusCode != tc.status || mediaType != tc.mediaType || string(body) != tc.body {
				t.Fatalf("got %d %s %q, want %d %s %q", resp.StatusCode, mediaType, body, tc.status, tc.mediaType, tc.body)
			}
		})
	}
	assertJSON(t, listTypes(t, ts), "[]")
	assertAPIError(t, postType(t, ts, `{"id":"BAD","name":"Test","description":"Test","minutes":30}`, 400), "INVALID_REQUEST", "id")
}
