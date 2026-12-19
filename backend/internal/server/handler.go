package server

import (
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/oapi-codegen/nethttp-middleware"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/api"
)

type Handler struct {
	mu             sync.Mutex
	now            func() time.Time
	moscow         *time.Location
	meetingTypes   map[string]api.MeetingType
	meetingTypeIDs []string
	bookings       []api.Booking
}

var _ api.StrictServerInterface = (*Handler)(nil)

func NewHandler() (http.Handler, error) {
	return NewHandlerWithClock(currentTime)
}

func NewHandlerWithClock(now func() time.Time) (http.Handler, error) {
	moscow, err := time.LoadLocation("Europe/Moscow")
	if err != nil {
		return nil, fmt.Errorf("load Moscow time zone: %w", err)
	}
	spec, err := api.GetSpec()
	if err != nil {
		return nil, fmt.Errorf("load embedded OpenAPI specification: %w", err)
	}

	router := chi.NewRouter()
	router.Use(middleware.Logger)

	index := func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, "dist/index.html")
	}
	router.Get("/", index)
	router.Get("/owner", index)
	router.Get("/book/{id}", index)
	router.Get("/assets/{file}", http.FileServer(http.Dir("dist")).ServeHTTP)

	handler := &Handler{now: now, moscow: moscow, meetingTypes: make(map[string]api.MeetingType)}
	strict := api.NewStrictHandlerWithOptions(handler, nil, api.StrictHTTPServerOptions{
		RequestErrorHandlerFunc:  invalidRequest,
		ResponseErrorHandlerFunc: internalError,
	})
	router.Group(func(r chi.Router) {
		r.Use(nethttpmiddleware.OapiRequestValidatorWithOptions(spec, &nethttpmiddleware.Options{
			ErrorHandlerWithOpts: validationError,
		}))
		api.HandlerFromMux(strict, r)
	})
	return router, nil
}
