package server_test

import (
	"fmt"
	"net/http/httptest"
	"testing"
	"time"
)

const bookingsPath = "/api/bookings"
const hour = `{"id":"hour","name":"Разбор","description":"Длинный звонок","minutes":60}`
const short = `{"id":"short","name":"Звонок","description":"Короткий","minutes":20}`

var bookingTypes = map[string]string{
	"consultation": consultation,
	"hour":         hour,
	"peer":         `{"id":"peer","name":"Собеседование","description":"Час","minutes":60}`,
	"long":         `{"id":"long","name":"Сессия","description":"Два часа","minutes":120}`,
}

func newBookingServer(t *testing.T) *httptest.Server {
	t.Helper()
	ts := newTestServerWithClock(t, func() time.Time {
		return time.Date(2026, 12, 16, 7, 0, 0, 0, time.UTC)
	})
	for _, meetingType := range bookingTypes {
		postType(t, ts, meetingType, 201)
	}
	return ts
}

func bookingBody(id, start string) string {
	return fmt.Sprintf(`{"meetingTypeId":"%s","startsAt":"%s"}`, id, start)
}

func postBooking(t *testing.T, ts *httptest.Server, id, start string, status int) any {
	t.Helper()
	return requestJSON(t, ts, "POST", bookingsPath, "application/json", bookingBody(id, start), status)
}

func TestBookingReturnsUTCAndUniqueID(t *testing.T) {
	ts := newBookingServer(t)
	booking := postBooking(t, ts, "consultation", "2026-12-18T10:00:00+03:00", 201)
	id, _ := booking.(map[string]any)["id"].(string)
	if id == "" {
		t.Fatal("expected a non-empty booking id")
	}
	assertJSON(t, booking, fmt.Sprintf(`{"id":%q,"meetingTypeId":"consultation","startsAt":"2026-12-18T07:00:00Z","endsAt":"2026-12-18T07:30:00Z"}`, id))
	next := postBooking(t, ts, "hour", "2026-12-21T07:00:00Z", 201)
	if nextID, _ := next.(map[string]any)["id"].(string); nextID == "" || nextID == id {
		t.Fatalf("expected a new id, got %q", nextID)
	}
}

func TestBookingRejectsOverlapsForAllMeetingTypes(t *testing.T) {
	ts := newBookingServer(t)
	postBooking(t, ts, "hour", "2026-12-18T10:00:00+03:00", 201)

	for _, tc := range []struct{ id, start string }{
		{"hour", "07:00"}, {"hour", "06:30"}, {"hour", "07:30"},
		{"consultation", "06:45"}, {"consultation", "07:15"}, {"consultation", "07:45"},
		{"long", "06:30"}, {"peer", "07:00"},
	} {
		got := postBooking(t, ts, tc.id, "2026-12-18T"+tc.start+":00Z", 409)
		assertAPIError(t, got, "SLOT_TAKEN", "startsAt")
	}
	taken := [2]string{"2026-12-18T07:00:00Z", "2026-12-18T08:00:00Z"}
	for id := range bookingTypes {
		assertFreeSlots(t, ts, id, taken)
	}
	postBooking(t, ts, "consultation", "2026-12-18T06:30:00Z", 201)
}

func TestBookingWindowAndTimeErrorPriority(t *testing.T) {
	ts := newBookingServer(t)
	postBooking(t, ts, "consultation", "2026-12-16T10:15:00+03:00", 201)
	postBooking(t, ts, "consultation", "2026-12-29T17:30:00+03:00", 201)
	postBooking(t, ts, "hour", "2026-12-18T10:00:00+03:00", 201)
	for _, tc := range []struct{ start, code string }{
		{"2026-12-15T10:00:00", "OUTSIDE_WINDOW"},
		{"2026-12-30T00:00:00", "OUTSIDE_WINDOW"},
		{"2026-12-16T08:07:00", "START_NOT_FUTURE"},
		{"2026-12-16T10:00:00", "START_NOT_FUTURE"},
		{"2026-12-19T10:07:00", "OUTSIDE_WORKING_HOURS"},
		{"2026-12-20T09:00:00", "OUTSIDE_WORKING_HOURS"},
		{"2026-12-18T08:45:00", "OUTSIDE_WORKING_HOURS"},
		{"2026-12-18T17:45:00", "OUTSIDE_WORKING_HOURS"},
		{"2026-12-18T17:30:00.0000000001", "OUTSIDE_WORKING_HOURS"},
		{"2026-12-18T10:07:00", "OFF_GRID"},
		{"2026-12-18T11:00:01", "OFF_GRID"},
		{"2026-12-18T11:00:00.000000001", "OFF_GRID"},
		{"2026-12-16T10:00:00.0000000001", "OFF_GRID"},
	} {
		t.Run(tc.start, func(t *testing.T) {
			got := postBooking(t, ts, "consultation", tc.start+"+03:00", 422)
			assertAPIError(t, got, tc.code, "startsAt")
		})
	}
	assertFreeSlots(t, ts, "consultation",
		[2]string{"2026-12-16T07:15:00Z", "2026-12-16T07:45:00Z"},
		[2]string{"2026-12-29T14:30:00Z", "2026-12-29T15:00:00Z"},
		[2]string{"2026-12-18T07:00:00Z", "2026-12-18T08:00:00Z"})
}

func TestInvalidBookingRequest(t *testing.T) {
	ts := newBookingServer(t)
	for _, tc := range []struct{ body, field string }{
		{"{", ""},
		{"null", ""},
		{`{"meetingTypeId":"consultation","startsAt":"2026-12-18T07:00:00Z","endsAt":"2026-12-18T08:00:00Z"}`, ""},
		{`{"meetingTypeId":"consultation"}`, "startsAt"},
		{`{"startsAt":"2026-12-18T07:00:00Z"}`, "meetingTypeId"},
		{`{"meetingTypeId":null,"startsAt":"2026-12-18T07:00:00Z"}`, "meetingTypeId"},
		{`{"meetingTypeId":"consultation","startsAt":null}`, "startsAt"},
		{bookingBody("bad--id", "2026-12-18T07:00:00Z"), "meetingTypeId"},
		{bookingBody("unknown", "2026-12-18T10:00:00"), "startsAt"},
		{bookingBody("consultation", "2026-12-18T7:00:00Z"), "startsAt"},
		{bookingBody("consultation", "2026-12-18T07:00:00,0Z"), "startsAt"},
		{bookingBody("consultation", "2026-12-18T07:00:00+24:00"), "startsAt"},
		{bookingBody("consultation", "2026-12-18T07:00:00-03:60"), "startsAt"},
		{bookingBody("consultation", "2026-02-29T10:00:00Z"), "startsAt"},
	} {
		got := requestJSON(t, ts, "POST", bookingsPath, "application/json", tc.body, 400)
		assertAPIError(t, got, "INVALID_REQUEST", tc.field)
	}
	got := requestJSON(t, ts, "POST", bookingsPath, "text/plain", bookingBody("consultation", "2026-12-18T07:00:00Z"), 415)
	assertAPIError(t, got, "UNSUPPORTED_MEDIA_TYPE", "")
	got = postBooking(t, ts, "unknown", "2026-12-15T07:00:00Z", 404)
	assertAPIError(t, got, "MEETING_TYPE_NOT_FOUND", "meetingTypeId")
	assertFreeSlots(t, ts, "consultation")
}

func TestBookingRechecksStartEvenWhenTaken(t *testing.T) {
	now := time.Date(2026, 12, 16, 7, 14, 0, 0, time.UTC)
	ts := newTestServerWithClock(t, func() time.Time { return now })
	postType(t, ts, consultation, 201)
	today := availabilityDays(t, ts, "consultation", consultation)[0].(map[string]any)
	selected := today["slots"].([]any)[0].(map[string]any)["startsAt"].(string)
	if selected != "2026-12-16T07:15:00Z" {
		t.Fatalf("first slot starts at %s", selected)
	}
	postBooking(t, ts, "consultation", selected, 201)
	now = now.Add(time.Minute)
	got := postBooking(t, ts, "consultation", selected, 422)
	assertAPIError(t, got, "START_NOT_FUTURE", "startsAt")
}

func TestBookingMatchesAvailabilityAfterTwentyMinuteMeeting(t *testing.T) {
	ts := newBookingServer(t)
	postType(t, ts, short, 201)
	postBooking(t, ts, "short", "2026-12-18T07:00:00Z", 201)
	got := postBooking(t, ts, "short", "2026-12-18T17:40:00+03:00", 422)
	assertAPIError(t, got, "OFF_GRID", "startsAt")
	day := availabilityDays(t, ts, "consultation", consultation)[2].(map[string]any)
	slots := day["slots"].([]any)
	assertJSON(t, slots[3], `{"startsAt":"2026-12-18T07:30:00Z","endsAt":"2026-12-18T08:00:00Z"}`)
	available := map[string]bool{}
	for _, slot := range slots {
		available[slot.(map[string]any)["startsAt"].(string)] = true
	}

	// Проверяем каждое начало при том же состоянии, чтобы успех не изменил
	// доступность следующего пересекающегося слота.
	for minute := 0; minute <= 8*60+45; minute += 15 {
		start := fmt.Sprintf("2026-12-18T%02d:%02d:00Z", 6+minute/60, minute%60)
		t.Run(start, func(t *testing.T) {
			fresh := newBookingServer(t)
			postType(t, fresh, short, 201)
			postBooking(t, fresh, "short", "2026-12-18T07:00:00Z", 201)
			switch {
			case available[start]:
				postBooking(t, fresh, "consultation", start, 201)
			case start == "2026-12-18T14:45:00Z":
				assertAPIError(t, postBooking(t, fresh, "consultation", start, 422), "OUTSIDE_WORKING_HOURS", "startsAt")
			default:
				assertAPIError(t, postBooking(t, fresh, "consultation", start, 409), "SLOT_TAKEN", "startsAt")
			}
		})
	}
}

func TestBookingAllowsAdjacentMeetingOfAnotherType(t *testing.T) {
	ts := newBookingServer(t)
	postBooking(t, ts, "hour", "2026-12-18T10:00:00+03:00", 201)
	got := postBooking(t, ts, "consultation", "2026-12-18T11:00:00+03:00", 201)
	assertJSON(t, got.(map[string]any)["endsAt"], `"2026-12-18T08:30:00Z"`)
}
