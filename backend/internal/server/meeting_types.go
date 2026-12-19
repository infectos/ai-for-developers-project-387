package server

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/api"
)

func (h *Handler) ListMeetingTypes(context.Context, api.ListMeetingTypesRequestObject) (api.ListMeetingTypesResponseObject, error) {
	h.mu.Lock()
	defer h.mu.Unlock()

	result := make(api.ListMeetingTypes200JSONResponse, len(h.meetingTypeIDs))
	for i, id := range h.meetingTypeIDs {
		result[i] = h.meetingTypes[id]
	}
	return result, nil
}

func (h *Handler) CreateMeetingType(_ context.Context, req api.CreateMeetingTypeRequestObject) (api.CreateMeetingTypeResponseObject, error) {
	meetingType := *req.Body
	meetingType.Name = strings.TrimSpace(meetingType.Name)
	meetingType.Description = strings.TrimSpace(meetingType.Description)
	if n := utf8.RuneCountInString(meetingType.Name); n < 1 || n > 100 {
		return api.CreateMeetingType400JSONResponse{
			Code: api.INVALIDREQUEST, Field: new("name"), Message: "Укажите название от 1 до 100 символов.",
		}, nil
	}
	if n := utf8.RuneCountInString(meetingType.Description); n < 1 || n > 1000 {
		return api.CreateMeetingType400JSONResponse{
			Code: api.INVALIDREQUEST, Field: new("description"), Message: "Укажите описание от 1 до 1000 символов.",
		}, nil
	}

	h.mu.Lock()
	defer h.mu.Unlock()

	if _, exists := h.meetingTypes[meetingType.Id]; exists {
		return api.CreateMeetingType409JSONResponse{
			Code:    api.MEETINGTYPEIDTAKEN,
			Message: "Этот идентификатор занят. Выберите другой.",
			Field:   new("id"),
		}, nil
	}
	h.meetingTypes[meetingType.Id] = meetingType
	h.meetingTypeIDs = append(h.meetingTypeIDs, meetingType.Id)
	return api.CreateMeetingType201JSONResponse(meetingType), nil
}
