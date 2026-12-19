package server_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
)

func assertFreeSlots(t *testing.T, ts *httptest.Server, meetingTypeID string, taken ...[2]string) {
	t.Helper()
	path := meetingTypesPath + "/" + meetingTypeID + "/availability"
	want := availabilityDays(t, newBookingServer(t), meetingTypeID, bookingTypes[meetingTypeID])
	got := availabilityDays(t, ts, meetingTypeID, bookingTypes[meetingTypeID])
	for i, value := range want {
		day := value.(map[string]any)
		free := slices.DeleteFunc(day["slots"].([]any), func(value any) bool {
			slot := value.(map[string]any)
			start, end := slot["startsAt"].(string), slot["endsAt"].(string)
			for _, booking := range taken {
				if max(start, booking[0]) < min(end, booking[1]) {
					return true
				}
			}
			return false
		})
		actual := got[i].(map[string]any)
		if actual["date"] != day["date"] {
			t.Fatalf("%s: got date %v, want %v", path, actual["date"], day["date"])
		}
		slots, ok := actual["slots"].([]any)
		if !ok || len(slots) != len(free) {
			t.Fatalf("%s on %v: got %d slots, want %d", path, day["date"], len(slots), len(free))
		}
		for j := range free {
			if !reflect.DeepEqual(slots[j], free[j]) {
				t.Fatalf("%s: got slot %v, want %v", path, slots[j], free[j])
			}
		}
	}
}

func TestConcurrentBookings(t *testing.T) {
	type slot struct {
		meetingTypeID, start, end string
		name                      string
		minutes                   int
	}
	long := slot{"hour", "2026-12-18T07:00:00Z", "2026-12-18T08:00:00Z", "Разбор", 60}
	overlapping := slot{"consultation", "2026-12-18T07:45:00Z", "2026-12-18T08:15:00Z", "Консультация", 30}
	adjacent := slot{"consultation", "2026-12-18T08:00:00Z", "2026-12-18T08:30:00Z", "Консультация", 30}
	for _, tc := range []struct {
		name        string
		slots       [2]slot
		wantCreated int
	}{
		{"same slot", [2]slot{long, long}, 1},
		{"overlapping slots of different types", [2]slot{long, overlapping}, 1},
		{"adjacent slots", [2]slot{long, adjacent}, 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ts := newBookingServer(t)
			var ready, done sync.WaitGroup
			start := make(chan struct{})
			var responses [2]*http.Response
			var errs [2]error
			ready.Add(len(tc.slots))
			for i, selected := range tc.slots {
				body := strings.NewReader(bookingBody(selected.meetingTypeID, selected.start))
				done.Go(func() {
					ready.Done()
					<-start
					responses[i], errs[i] = ts.Client().Post(ts.URL+bookingsPath, "application/json", body)
				})
			}
			ready.Wait()
			close(start)
			done.Wait()

			for _, resp := range responses {
				if resp == nil {
					continue
				}
				defer func() {
					if err := resp.Body.Close(); err != nil {
						t.Error(err)
					}
				}()
			}
			var taken [][2]string
			var meetings []string
			ids := make(map[string]bool)
			for i, resp := range responses {
				if errs[i] != nil {
					t.Fatal(errs[i])
				}
				body := readJSON(t, resp)
				switch resp.StatusCode {
				case http.StatusCreated:
					id, _ := body.(map[string]any)["id"].(string)
					if id == "" || ids[id] {
						t.Fatalf("expected a unique, non-empty booking id, got %q", id)
					}
					ids[id] = true
					s := tc.slots[i]
					assertJSON(t, body, fmt.Sprintf(`{"id":%q,"meetingTypeId":%q,"startsAt":%q,"endsAt":%q}`, id, s.meetingTypeID, s.start, s.end))
					taken = append(taken, [2]string{s.start, s.end})
					meetings = append(meetings, fmt.Sprintf(
						`{"id":%q,"meetingTypeId":%q,"startsAt":%q,"endsAt":%q,"name":%q,"minutes":%d}`,
						id, s.meetingTypeID, s.start, s.end, s.name, s.minutes,
					))
				case http.StatusConflict:
					assertAPIError(t, body, "SLOT_TAKEN", "startsAt")
				default:
					t.Fatalf("unexpected status %d: %v", resp.StatusCode, body)
				}
			}
			if len(taken) != tc.wantCreated {
				t.Fatalf("got %d bookings, want %d", len(taken), tc.wantCreated)
			}
			assertJSON(t, listUpcoming(t, ts), "["+strings.Join(meetings, ",")+"]")
			for id := range bookingTypes {
				assertFreeSlots(t, ts, id, taken...)
			}
		})
	}
}
