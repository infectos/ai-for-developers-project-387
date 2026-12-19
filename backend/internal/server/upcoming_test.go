package server_test

import (
	"fmt"
	"net/http/httptest"
	"testing"
	"time"
)

func listUpcoming(t *testing.T, ts *httptest.Server) any {
	t.Helper()
	return requestJSON(t, ts, "GET", bookingsPath+"/upcoming", "", "", 200)
}

func TestUpcomingMeetingsOnEmptyCalendar(t *testing.T) {
	assertJSON(t, listUpcoming(t, newTestServer(t)), "[]")
}

func TestUpcomingMeetingsByStartTime(t *testing.T) {
	now := time.Date(2026, 12, 18, 6, 59, 0, 0, time.UTC) // 09:59 МСК
	ts := newTestServerWithClock(t, func() time.Time { return now })
	postType(t, ts, consultation, 201)
	postType(t, ts, `{"id":"intro","name":"Знакомство","description":"Короткий звонок","minutes":15}`, 201)
	intro := postBooking(t, ts, "intro", "2026-12-18T10:30:00+03:00", 201)
	call := postBooking(t, ts, "consultation", "2026-12-18T10:00:00+03:00", 201)

	first := fmt.Sprintf(`{"id":%q,"meetingTypeId":"consultation","name":"Консультация","minutes":30,"startsAt":"2026-12-18T07:00:00Z","endsAt":"2026-12-18T07:30:00Z"}`, call.(map[string]any)["id"])
	second := fmt.Sprintf(`{"id":%q,"meetingTypeId":"intro","name":"Знакомство","minutes":15,"startsAt":"2026-12-18T07:30:00Z","endsAt":"2026-12-18T07:45:00Z"}`, intro.(map[string]any)["id"])
	assertJSON(t, listUpcoming(t, ts), "["+first+","+second+"]")

	now = now.Add(time.Minute) // 10:00 МСК
	assertJSON(t, listUpcoming(t, ts), "["+second+"]")
	now = now.Add(time.Minute) // 10:01 МСК
	assertJSON(t, listUpcoming(t, ts), "["+second+"]")
	now = now.Add(29 * time.Minute) // 10:30 МСК
	assertJSON(t, listUpcoming(t, ts), "[]")

	// При переводе часов назад список не ограничен окном записи.
	now = now.AddDate(0, -1, 0)
	assertJSON(t, listUpcoming(t, ts), "["+first+","+second+"]")
}
