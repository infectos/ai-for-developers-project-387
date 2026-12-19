package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"unicode/utf8"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/oapi-codegen/nethttp-middleware"

	"github.com/infectos/ai-for-developers-project-386/backend/internal/api"
)

func init() {
	// Стандартный декодер kin-openapi читает только первое значение и пропускает хвост запроса.
	openapi3filter.RegisterBodyDecoder("application/json", decodeJSON)
}

func decodeJSON(body io.Reader, _ http.Header, _ *openapi3.SchemaRef, _ openapi3filter.EncodingFn) (any, error) {
	data, err := io.ReadAll(body)
	if err != nil {
		return nil, err
	}
	if !utf8.Valid(data) {
		return nil, errors.New("invalid UTF-8 in JSON")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("expected a single JSON value")
	}
	return value, nil
}

func writeError(w http.ResponseWriter, status int, problem api.ApiError) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(problem)
}

func invalidRequest(w http.ResponseWriter, _ *http.Request, err error) {
	problem := api.ApiError{Code: api.INVALIDREQUEST, Message: "Проверьте данные запроса."}
	if failure, ok := errors.AsType[*openapi3filter.RequestError](err); ok && failure.Parameter != nil {
		problem.Field = &failure.Parameter.Name
	}
	if schemaError, ok := errors.AsType[*openapi3.SchemaError](err); ok {
		if path := schemaError.JSONPointer(); len(path) > 0 {
			problem.Field = &path[0]
		}
	}
	writeError(w, http.StatusBadRequest, problem)
}

func validationError(_ context.Context, err error, w http.ResponseWriter, r *http.Request, _ nethttpmiddleware.ErrorHandlerOpts) {
	if failure, ok := errors.AsType[*openapi3filter.RequestError](err); ok && failure.RequestBody != nil && failure.RequestBody.Content.Get(r.Header.Get("Content-Type")) == nil {
		writeError(w, http.StatusUnsupportedMediaType, api.ApiError{
			Code: api.UNSUPPORTEDMEDIATYPE, Message: "Передайте данные в формате application/json.",
		})
		return
	}
	invalidRequest(w, r, err)
}

func internalError(w http.ResponseWriter, _ *http.Request, _ error) {
	writeError(w, http.StatusInternalServerError, api.ApiError{Code: api.INTERNALERROR, Message: "Внутренняя ошибка сервера."})
}
