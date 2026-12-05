# syntax=docker/dockerfile:1

# --- Stage 1: Install workspace deps and compile @nova/shared + @nova/api ---
FROM node:22-slim AS builder
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/shared/tsconfig.json ./packages/shared/tsconfig.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/api/tsconfig.json ./apps/api/tsconfig.json

RUN npm ci --workspace=@nova/shared --workspace=@nova/api --include-workspace-root

COPY packages/shared/src ./packages/shared/src
COPY apps/api/src ./apps/api/src

RUN npm --workspace=@nova/shared run build \
  && npm --workspace=@nova/api run build \
  && npm prune --omit=dev

# --- Stage 2: Minimal production runtime for Google Cloud Run ---
FROM node:22-slim AS runner
WORKDIR /app/apps/api

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080

COPY --from=builder /app/package.json /app/package.json
COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/packages/shared/package.json /app/packages/shared/package.json
COPY --from=builder /app/packages/shared/dist /app/packages/shared/dist
COPY --from=builder /app/apps/api/package.json /app/apps/api/package.json
COPY --from=builder /app/apps/api/dist /app/apps/api/dist

USER node
EXPOSE 8080

CMD ["node", "dist/index.js"]
