# check=skip=InvalidDefaultArgInFrom

# Версии Go и Node.js задаёт compose.yaml.

ARG GO_IMAGE
ARG NODE_IMAGE
FROM ${GO_IMAGE} AS golang
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go install github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go install github.com/jdx/jactionlint/v2/cmd/jactionlint@v2.7.2

FROM golangci/golangci-lint:v2.16.0@sha256:8e228091f8898f4c47250baee41ec2a45efe3a4e8d34872a3d041b05ce86ff93 AS golangci
FROM koalaman/shellcheck:v0.11.0@sha256:61862eba1fcf09a484ebcc6feea46f1782532571a34ed51fedf90dd25f925a8d AS shellcheck
FROM eclipse-temurin:21.0.13.1_2-jre-noble@sha256:d8c4be3c3bfbb003cf84ce7ad32dd73533cee8f21bd8a0a1f9a38eaddcdfd443 AS java
FROM openapitools/openapi-generator-cli:v7.28.0@sha256:249e571fca62e542534772bbc20a9f9f76bccedd3632c865a9c12a0450cbfb30 AS generator

FROM ${NODE_IMAGE}

WORKDIR /opt/typespec
COPY package.json package-lock.json ./
COPY frontend/package.json ./frontend/
COPY api/package.json ./api/
RUN --mount=type=cache,target=/root/.npm npm ci --workspace api

WORKDIR /opt/frontend
COPY package.json package-lock.json ./
COPY frontend/package.json ./frontend/
COPY api/package.json ./api/
RUN --mount=type=cache,target=/root/.npm npm ci --workspace frontend
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN node_modules/.bin/playwright install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/commitlint
COPY package.json package-lock.json ./
COPY frontend/package.json ./frontend/
COPY api/package.json ./api/
RUN --mount=type=cache,target=/root/.npm npm ci --workspaces=false
COPY commitlint.config.mjs ./

COPY --from=golang /usr/local/go /usr/local/go
COPY --from=golang /go/bin/oapi-codegen /go/bin/jactionlint /usr/local/bin/
COPY --from=golangci /usr/bin/golangci-lint /usr/local/bin/
COPY --from=shellcheck /bin/shellcheck /usr/local/bin/
COPY --from=java /opt/java/openjdk /opt/java/openjdk
COPY --from=generator /opt/openapi-generator/modules/openapi-generator-cli/target/openapi-generator-cli.jar /opt/openapi-generator-cli.jar
COPY --chmod=755 <<'EOF_CLI' /usr/local/bin/openapi-generator-cli
#!/bin/sh
exec java -jar /opt/openapi-generator-cli.jar "$@"
EOF_CLI

ENV PATH="/usr/local/go/bin:/opt/java/openjdk/bin:/opt/frontend/node_modules/.bin:/opt/typespec/node_modules/.bin:${PATH}:/app/scripts" \
    HOME=/tmp \
    GOPATH=/cache/go \
    GOCACHE=/cache/go/build \
    NPM_CONFIG_CACHE=/cache/npm

WORKDIR /app
RUN mkdir -p /cache/go /cache/npm
COPY --chmod=755 <<'EOF_SCRIPT' /usr/local/bin/run-as-owner
#!/bin/sh
set -eu
uid=$(stat -c %u /app)
gid=$(stat -c %g /app)
chown "$uid:$gid" /cache/go /cache/npm
exec setpriv --reuid="$uid" --regid="$gid" --clear-groups "$@"
EOF_SCRIPT

ENTRYPOINT ["/usr/local/bin/run-as-owner"]
CMD ["bash"]
