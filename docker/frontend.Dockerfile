# check=skip=InvalidDefaultArgInFrom

# Версии базовых образов задаёт compose.yaml.

ARG NODE_IMAGE
FROM ${NODE_IMAGE}

WORKDIR /app
RUN chown node:node /app
USER node

COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node frontend/package.json ./frontend/
COPY --chown=node:node api/package.json ./api/
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 npm ci --workspace frontend

COPY --chown=node:node frontend/ ./frontend/

EXPOSE 5173
CMD ["npm", "run", "dev", "--workspace", "frontend"]
