package server_test

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAvailabilityUnknownMeetingType(t *testing.T) {
	ts := newTestServer(t)
	got := requestJSON(t, ts, "GET", meetingTypesPath+"/unknown/availability", "", "", 404)
	assertAPIError(t, got, "MEETING_TYPE_NOT_FOUND", "id")
}

func TestAvailabilityInvalidMeetingTypeID(t *testing.T) {
	ts := newTestServer(t)
	got := requestJSON(t, ts, "GET", meetingTypesPath+"/bad--id/availability", "", "", 400)
	assertAPIError(t, got, "INVALID_REQUEST", "id")
}

func availabilityDays(t *testing.T, ts *httptest.Server, id, meetingType string) []any {
	t.Helper()
	got := requestJSON(t, ts, "GET", meetingTypesPath+"/"+id+"/availability", "", "", 200)
	body := got.(map[string]any)
	assertJSON(t, body["meetingType"], meetingType)
	days, ok := body["days"].([]any)
	if !ok || len(days) != 14 {
		t.Fatalf("%s: got %d days, want 14", id, len(days))
	}
	return days
}

func TestAvailabilityBookingWindow(t *testing.T) {
	ts := newTestServerWithClock(t, func() time.Time {
		return time.Date(2026, 12, 16, 7, 0, 0, 0, time.UTC)
	})
	postType(t, ts, consultation, 201)
	days := availabilityDays(t, ts, "consultation", consultation)
	for i, count := range []int{30, 35, 35, 0, 0, 35, 35, 35, 35, 35, 0, 0, 35, 35} {
		day := days[i].(map[string]any)
		want := fmt.Sprintf("2026-12-%d", 16+i)
		if day["date"] != want {
			t.Fatalf("day %d = %v, want %s", i, day["date"], want)
		}
		slots, ok := day["slots"].([]any)
		if !ok || len(slots) != count {
			t.Fatalf("%s: got %v, want %d slots", want, day["slots"], count)
		}
		for j := 1; j < len(slots); j++ {
			previous := slots[j-1].(map[string]any)["startsAt"].(string)
			current := slots[j].(map[string]any)["startsAt"].(string)
			if current <= previous {
				t.Fatalf("slots out of order: %s, %s", previous, current)
			}
		}
	}
	today := days[0].(map[string]any)["slots"].([]any)
	assertJSON(t, today[0], `{"startsAt":"2026-12-16T07:15:00Z","endsAt":"2026-12-16T07:45:00Z"}`)
	assertJSON(t, today[29], `{"startsAt":"2026-12-16T14:30:00Z","endsAt":"2026-12-16T15:00:00Z"}`)
}

func TestAvailabilityShiftsAtMoscowMidnight(t *testing.T) {
	now := time.Date(2026, 12, 16, 20, 59, 59, 0, time.UTC)
	ts := newTestServerWithClock(t, func() time.Time { return now })
	postType(t, ts, consultation, 201)
	before := availabilityDays(t, ts, "consultation", consultation)
	assertJSON(t, before[0], `{"date":"2026-12-16","slots":[]}`)
	assertJSON(t, before[13].(map[string]any)["date"], `"2026-12-29"`)

	now = now.Add(time.Second)
	after := availabilityDays(t, ts, "consultation", consultation)
	assertJSON(t, after[0].(map[string]any)["date"], `"2026-12-17"`)
	assertJSON(t, after[13].(map[string]any)["date"], `"2026-12-30"`)
}

func TestAvailabilityUsesMeetingDurationOnFixedGrid(t *testing.T) {
	for _, tc := range []struct {
		minutes string
		count   int
		last    string
	}{
		{"20", 35, `{"startsAt":"2026-12-17T14:30:00Z","endsAt":"2026-12-17T14:50:00Z"}`},
		{"540", 1, `{"startsAt":"2026-12-17T06:00:00Z","endsAt":"2026-12-17T15:00:00Z"}`},
	} {
		t.Run(tc.minutes, func(t *testing.T) {
			ts := newTestServerWithClock(t, func() time.Time {
				return time.Date(2026, 12, 16, 7, 0, 0, 0, time.UTC)
			})
			meetingType := strings.Replace(consultation, "30", tc.minutes, 1)
			postType(t, ts, meetingType, 201)
			days := availabilityDays(t, ts, "consultation", meetingType)
			slots := days[1].(map[string]any)["slots"].([]any)
			if len(slots) != tc.count {
				t.Fatalf("got %d slots, want %d", len(slots), tc.count)
			}
			assertJSON(t, slots[len(slots)-1], tc.last)
		})
	}
}
