package server

import (
	"context"
	"time"

	"github.com/oapi-codegen/runtime/types"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/api"
)

const (
	windowDays = 14
	startStep  = 15 * time.Minute
)

func (h *Handler) GetAvailability(_ context.Context, req api.GetAvailabilityRequestObject) (api.GetAvailabilityResponseObject, error) {
	h.mu.Lock()
	defer h.mu.Unlock()

	meetingType, ok := h.meetingTypes[req.Id]
	if !ok {
		return api.GetAvailability404JSONResponse{
			Code: api.MEETINGTYPENOTFOUND, Message: "Тип встречи не найден.", Field: new("id"),
		}, nil
	}

	now := h.now().In(h.moscow)
	days := make([]api.Day, windowDays)
	duration := time.Duration(meetingType.Minutes) * time.Minute
	for i := range days {
		date := now.AddDate(0, 0, i)
		days[i] = api.Day{
			Date:  types.Date{Time: date},
			Slots: h.freeSlots(date, now, duration),
		}
	}
	return api.GetAvailability200JSONResponse{MeetingType: meetingType, Days: days}, nil
}

func (h *Handler) freeSlots(date, now time.Time, duration time.Duration) []api.Slot {
	slots := []api.Slot{}
	open, closeAt := workingHours(date)
	for start := open; start.Before(closeAt); start = start.Add(startStep) {
		end := start.Add(duration)
		if h.slotProblem(now, start, end, false) == nil {
			slots = append(slots, api.Slot{StartsAt: start.UTC(), EndsAt: end.UTC()})
		}
	}
	return slots
}

func workingHours(date time.Time) (time.Time, time.Time) {
	year, month, day := date.Date()
	open := time.Date(year, month, day, 9, 0, 0, 0, date.Location())
	closeAt := time.Date(year, month, day, 18, 0, 0, 0, date.Location())
	return open, closeAt
}

// Календарь и подтверждение проверяют слот по одним правилам в московском времени.
func (h *Handler) slotProblem(now, start, end time.Time, remainder bool) *api.ApiError {
	reject := func(code api.ApiErrorCode, message string) *api.ApiError {
		return &api.ApiError{Code: code, Message: message, Field: new("startsAt")}
	}
	year, month, day := now.Date()
	today := time.Date(year, month, day, 0, 0, 0, 0, now.Location())
	if start.Before(today) || !start.Before(today.AddDate(0, 0, windowDays)) {
		return reject(api.OUTSIDEWINDOW, "Это время уже недоступно.")
	}
	if start.Before(now) || start.Equal(now) && !remainder {
		return reject(api.STARTNOTFUTURE, "Это время уже недоступно.")
	}
	open, closeAt := workingHours(start)
	if start.Weekday() == time.Saturday || start.Weekday() == time.Sunday ||
		start.Before(open) || end.After(closeAt) || end.Equal(closeAt) && remainder {
		return reject(api.OUTSIDEWORKINGHOURS, "Это время вне расписания.")
	}
	if start.Sub(open)%startStep != 0 || remainder {
		return reject(api.OFFGRID, "Выберите время из календаря.")
	}
	for _, booking := range h.bookings {
		if start.Before(booking.EndsAt) && booking.StartsAt.Before(end) {
			return reject(api.SLOTTAKEN, "Это время уже занято.")
		}
	}
	return nil
}
