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
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# ──────────────────────────────────────────────────────────
# Stage 3: Production dependencies
# ──────────────────────────────────────────────────────────
FROM base AS prod-deps
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --ignore-scripts; else npm install --omit=dev --ignore-scripts; fi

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
COPY --chown=node:node package.json ./

EXPOSE 4000

USER node

CMD ["node", "dist/server.js"]
