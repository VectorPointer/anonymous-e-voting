# CRYPTO_CORE_SOURCE controls how the WASM artifacts are obtained:
#   download (default) — install Rust toolchain and compile from source.
#   local             — copy pre-built pkg/ from the build context; requires
#                       Circuit-ZK/crypto-core/pkg/{web,node} to exist locally.
#                       Use this when the build environment has no internet access.
# This file intentionally avoids a remote `# syntax=` frontend so Docker can
# build it in offline or restricted-network environments.
# This ARG must be declared before the first FROM so Docker allows its use
# inside subsequent FROM instructions (per the Dockerfile spec).
ARG CRYPTO_CORE_SOURCE=download

FROM node:22-bookworm-slim AS node-base

ENV DEBIAN_FRONTEND=noninteractive
WORKDIR /workspace

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

# ── Variant A: build from source ──────────────────────────
FROM node-base AS crypto-core-download

ENV CARGO_HOME=/usr/local/cargo
ENV RUSTUP_HOME=/usr/local/rustup
ENV PATH=/usr/local/cargo/bin:${PATH}

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    git \
    libssl-dev \
    pkg-config \
    python3 \
  && rm -rf /var/lib/apt/lists/*

RUN curl https://sh.rustup.rs -sSf | sh -s -- -y --profile minimal --default-toolchain stable \
  && rustup target add wasm32-unknown-unknown \
  && cargo install wasm-pack wasm-bindgen-cli

COPY Circuit-ZK /workspace/Circuit-ZK
COPY Shared /workspace/Shared
RUN cd /workspace/Circuit-ZK/crypto-core \
  && wasm-pack build --target web --out-dir pkg/web --no-opt \
  && wasm-pack build --target nodejs --out-dir pkg/node --no-opt

# ── Variant B: copy pre-built artifacts ───────────────────
FROM node-base AS crypto-core-local
COPY Circuit-ZK/crypto-core/package.json /workspace/Circuit-ZK/crypto-core/package.json
COPY Circuit-ZK/crypto-core/pkg /workspace/Circuit-ZK/crypto-core/pkg
COPY Circuit-ZK/crypto-core/web /workspace/Circuit-ZK/crypto-core/web

# ── Unified alias used by every downstream stage ──────────
# The global ARG above is in scope for all FROM instructions (Docker spec),
# so no re-declaration is needed here.
FROM crypto-core-${CRYPTO_CORE_SOURCE} AS crypto-core-wasm

FROM node-base AS backend-deps
WORKDIR /workspace/Backend
COPY Backend/package.json Backend/package-lock.json* ./
RUN npm ci

FROM node-base AS backend-prod-deps
WORKDIR /workspace/Backend
COPY Backend/package.json Backend/package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts

FROM node-base AS backend-build
COPY --from=backend-deps /workspace/Backend/node_modules /workspace/Backend/node_modules
COPY Shared /workspace/Shared
COPY --from=crypto-core-wasm /workspace/Circuit-ZK /workspace/Circuit-ZK
COPY Backend /workspace/Backend
WORKDIR /workspace/Backend
RUN npm run build

FROM node-base AS backend-production
ENV NODE_ENV=production
WORKDIR /workspace/Backend

COPY --chown=node:node --from=backend-prod-deps /workspace/Backend/node_modules ./node_modules
COPY --chown=node:node --from=backend-build /workspace/Backend/dist ./dist
COPY --chown=node:node --from=backend-build /workspace/Backend/drizzle.config.ts ./drizzle.config.ts
COPY --chown=node:node --from=backend-build /workspace/Backend/scripts ./scripts
COPY --chown=node:node --from=backend-build /workspace/Backend/package.json ./package.json
COPY --chown=node:node --from=backend-build /workspace/Backend/public-artifacts ./public-artifacts
COPY --chown=node:node --from=backend-build /workspace/Shared /workspace/Shared
COPY --chown=node:node --from=crypto-core-wasm /workspace/Circuit-ZK /workspace/Circuit-ZK

RUN mkdir -p /workspace/.cache && chown -R node:node /workspace

EXPOSE 3000

USER node

CMD ["node", "dist/index.js"]

FROM node-base AS relayer-deps
WORKDIR /workspace/Blockchain/Relayer
COPY Blockchain/Relayer/package.json Blockchain/Relayer/package-lock.json* ./
RUN npm ci

FROM node-base AS relayer-prod-deps
WORKDIR /workspace/Blockchain/Relayer
COPY Blockchain/Relayer/package.json Blockchain/Relayer/package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts

FROM node-base AS relayer-build
COPY --from=relayer-deps /workspace/Blockchain/Relayer/node_modules /workspace/Blockchain/Relayer/node_modules
COPY Shared /workspace/Shared
COPY --from=crypto-core-wasm /workspace/Circuit-ZK /workspace/Circuit-ZK
COPY Blockchain/Relayer /workspace/Blockchain/Relayer
WORKDIR /workspace/Blockchain/Relayer
RUN npm run build

FROM node-base AS relayer-production
ENV NODE_ENV=production
WORKDIR /workspace/Blockchain/Relayer

COPY --chown=node:node --from=relayer-prod-deps /workspace/Blockchain/Relayer/node_modules ./node_modules
COPY --chown=node:node --from=relayer-build /workspace/Blockchain/Relayer/dist ./dist
COPY --chown=node:node --from=relayer-build /workspace/Blockchain/Relayer/package.json ./package.json
COPY --chown=node:node --from=relayer-build /workspace/Shared /workspace/Shared
COPY --chown=node:node --from=crypto-core-wasm /workspace/Circuit-ZK /workspace/Circuit-ZK

RUN mkdir -p /workspace/.cache && chown -R node:node /workspace

EXPOSE 4001

USER node

CMD ["node", "dist/server.js"]

FROM node-base AS ca-deps
WORKDIR /workspace/CA
COPY CA/package.json CA/package-lock.json* ./
RUN npm ci

FROM node-base AS ca-prod-deps
WORKDIR /workspace/CA
COPY CA/package.json CA/package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts

FROM node-base AS ca-build
COPY --from=ca-deps /workspace/CA/node_modules /workspace/CA/node_modules
COPY Shared /workspace/Shared
COPY CA /workspace/CA
WORKDIR /workspace/CA
RUN npm run build

FROM node-base AS ca-production
ENV NODE_ENV=production
WORKDIR /workspace/CA

COPY --chown=node:node --from=ca-prod-deps /workspace/CA/node_modules ./node_modules
COPY --chown=node:node --from=ca-build /workspace/CA/dist ./dist
COPY --chown=node:node --from=ca-build /workspace/CA/package.json ./package.json
COPY --chown=node:node --from=ca-build /workspace/Shared /workspace/Shared

RUN mkdir -p /workspace/CA/public-artifacts && chown -R node:node /workspace

EXPOSE 4000

USER node

CMD ["node", "dist/server.js"]

FROM node-base AS frontend-deps
WORKDIR /workspace/Frontend
COPY Frontend/package.json Frontend/package-lock.json* ./
COPY --from=crypto-core-wasm /workspace/Circuit-ZK/crypto-core /workspace/Circuit-ZK/crypto-core
RUN npm ci

FROM node-base AS frontend-build
ARG VITE_BACKEND_URL=http://localhost:3000
ARG VITE_CA_URL=http://localhost:4000

ENV VITE_BACKEND_URL=${VITE_BACKEND_URL}
ENV VITE_CA_URL=${VITE_CA_URL}

COPY --from=frontend-deps /workspace/Frontend/node_modules /workspace/Frontend/node_modules
COPY Shared /workspace/Shared
COPY --from=crypto-core-wasm /workspace/Circuit-ZK /workspace/Circuit-ZK
COPY Frontend /workspace/Frontend
WORKDIR /workspace/Frontend
RUN npm run build

FROM nginx:1.27-alpine AS frontend-production
COPY docker/frontend.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-build /workspace/Frontend/dist /usr/share/nginx/html
EXPOSE 80

FROM node-base AS blockchain-deps
WORKDIR /workspace/Blockchain
COPY Blockchain/package.json Blockchain/package-lock.json* ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM node-base AS blockchain-build
ARG VITE_ELECTION_ADDRESS=
ARG VITE_VERIFIER_ADDRESS=
ARG VITE_REFRESH_INTERVAL_MS=2500

ENV VITE_ELECTION_ADDRESS=${VITE_ELECTION_ADDRESS}
ENV VITE_VERIFIER_ADDRESS=${VITE_VERIFIER_ADDRESS}
ENV VITE_REFRESH_INTERVAL_MS=${VITE_REFRESH_INTERVAL_MS}

COPY --from=blockchain-deps /workspace/Blockchain/node_modules /workspace/Blockchain/node_modules
COPY Shared /workspace/Shared
COPY Blockchain /workspace/Blockchain
COPY Frontend /workspace/Frontend
WORKDIR /workspace/Blockchain
RUN ln -s /workspace/Blockchain/node_modules /workspace/node_modules && npm run build

FROM nginx:1.27-alpine AS blockchain-audit-production
ARG BESU_RPC_URL=http://host.docker.internal:8545

RUN apk add --no-cache gettext

COPY docker/blockchain-audit.nginx.conf.template /tmp/default.conf.template
RUN export BESU_RPC_URL="${BESU_RPC_URL}" && envsubst '$BESU_RPC_URL' < /tmp/default.conf.template > /etc/nginx/conf.d/default.conf
COPY --from=blockchain-build /workspace/Blockchain/dist /usr/share/nginx/html
EXPOSE 80
