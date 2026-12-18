FROM node:22-bookworm-slim AS base

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates && rm -rf /var/lib/apt/lists/*

# Install Rust toolchain for crypto-core build
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
ENV PATH="/root/.cargo/bin:${PATH}"
RUN cargo install wasm-pack

WORKDIR /app

# Copy Shared (needed by Trustees at runtime)
COPY Shared/ /app/Shared/

# Build crypto-core
COPY Circuit-ZK/crypto-core/ /app/Circuit-ZK/crypto-core/
RUN cd /app/Circuit-ZK/crypto-core && \
    npm install && \
    npm run build:node

# Install Trustees deps
COPY Trustees/package.json Trustees/package-lock.json* /app/Trustees/
RUN cd /app/Trustees && npm install

# Copy Trustees source
COPY Trustees/ /app/Trustees/

WORKDIR /app/Trustees

RUN chmod +x startup.sh dev.sh setup.sh

EXPOSE 8080

CMD ["./startup.sh"]
