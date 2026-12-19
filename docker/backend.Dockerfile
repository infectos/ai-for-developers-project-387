# check=skip=InvalidDefaultArgInFrom

# Версии базовых образов задаёт compose.yaml.

ARG GO_IMAGE
FROM ${GO_IMAGE}

WORKDIR /app/backend

COPY backend/go.mod backend/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go build -o /usr/local/bin/server ./cmd/server

EXPOSE 8080
CMD ["/usr/local/bin/server"]
