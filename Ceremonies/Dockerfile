FROM node:22-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace

COPY package.json package-lock.json ./
COPY Shared ./Shared
COPY Circuit-ZK ./Circuit-ZK
COPY Ceremonies ./Ceremonies

RUN npm install

WORKDIR /workspace/Ceremonies
RUN chmod +x startup.sh Trustees/dkg-bg.sh Trustees/dev.sh Trustees/import-dkg-artifact.sh TrusteeRouter/dev.sh

EXPOSE 5001 8090 8080 3443

CMD ["./startup.sh"]
