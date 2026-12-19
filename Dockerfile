FROM node:26.15.0-trixie@sha256:dbb2466ce9312874d6fb2e7424c0b85a11ba3da17d1c322d0760c78c47d031ff AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json ./api/
COPY frontend/package.json ./frontend/
RUN npm ci --workspace frontend
COPY frontend/ ./frontend/
RUN npm run build --workspace frontend

FROM golang:1.27.5-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c AS backend
WORKDIR /app/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -tags timetzdata -o /server ./cmd/server

FROM scratch AS runtime
COPY --from=backend /server /server
COPY --from=frontend /app/frontend/dist/ /dist/
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/server"]
