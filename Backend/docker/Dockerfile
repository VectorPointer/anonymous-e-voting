# ──────────────────────────────────────────────────────────
# Stage 1: Base
# ──────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

# ──────────────────────────────────────────────────────────
# Stage 2: Dependencies
# ──────────────────────────────────────────────────────────
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci

# ──────────────────────────────────────────────────────────
# Stage 3: Production dependencies
# ──────────────────────────────────────────────────────────
FROM base AS prod-deps
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts

# ──────────────────────────────────────────────────────────
# Stage 4: Build
# ──────────────────────────────────────────────────────────
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ──────────────────────────────────────────────────────────
# Stage 5: Production
# ──────────────────────────────────────────────────────────
FROM base AS production
ENV NODE_ENV=production

COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node --from=build /app/scripts ./scripts
COPY --chown=node:node package.json ./

EXPOSE 3000

USER node

CMD ["node", "dist/index.js"]
