package server

import (
	"context"
	"slices"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/api"
)

func (h *Handler) ListUpcomingMeetings(context.Context, api.ListUpcomingMeetingsRequestObject) (api.ListUpcomingMeetingsResponseObject, error) {
	h.mu.Lock()
	defer h.mu.Unlock()

	now := h.now()
	meetings := api.ListUpcomingMeetings200JSONResponse{}
	for _, booking := range h.bookings {
		if !booking.StartsAt.After(now) {
			continue
		}
		meetingType := h.meetingTypes[booking.MeetingTypeId]
		meetings = append(meetings, api.UpcomingMeeting{
			Id:            booking.Id,
			MeetingTypeId: booking.MeetingTypeId,
			StartsAt:      booking.StartsAt,
			EndsAt:        booking.EndsAt,
			Name:          meetingType.Name,
			Minutes:       meetingType.Minutes,
		})
	}
	slices.SortFunc(meetings, func(a, b api.UpcomingMeeting) int {
		return a.StartsAt.Compare(b.StartsAt)
	})
	return meetings, nil
}
