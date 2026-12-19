package server

import (
	"context"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/api"
)

// time.Parse отбрасывает знаки после наносекунд. Ненулевой остаток влияет
// на сравнение с текущим временем, границей рабочего дня и сеткой стартов.
var subNanosecond = regexp.MustCompile(`[.][0-9]{9,}[1-9]`)

func (h *Handler) CreateBooking(_ context.Context, req api.CreateBookingRequestObject) (api.CreateBookingResponseObject, error) {
	start, err := time.Parse(time.RFC3339, strings.ToUpper(req.Body.StartsAt))
	if err != nil {
		return api.CreateBooking400JSONResponse{
			Code: api.INVALIDREQUEST, Message: "Укажите начало по RFC 3339 со смещением или Z.", Field: new("startsAt"),
		}, nil
	}

	remainder := subNanosecond.MatchString(req.Body.StartsAt)
	start = start.In(h.moscow)

	h.mu.Lock()
	defer h.mu.Unlock()

	meetingType, ok := h.meetingTypes[req.Body.MeetingTypeId]
	if !ok {
		return api.CreateBooking404JSONResponse{
			Code: api.MEETINGTYPENOTFOUND, Message: "Тип встречи не найден.", Field: new("meetingTypeId"),
		}, nil
	}

	now := h.now().In(h.moscow)
	end := start.Add(time.Duration(meetingType.Minutes) * time.Minute)
	if problem := h.slotProblem(now, start, end, remainder); problem != nil {
		if problem.Code == api.SLOTTAKEN {
			return api.CreateBooking409JSONResponse(*problem), nil
		}
		return api.CreateBooking422JSONResponse(*problem), nil
	}
	booking := api.Booking{
		Id:            strconv.Itoa(len(h.bookings) + 1),
		MeetingTypeId: meetingType.Id,
		StartsAt:      start.UTC(),
		EndsAt:        end.UTC(),
	}
	h.bookings = append(h.bookings, booking)
	return api.CreateBooking201JSONResponse(booking), nil
}
