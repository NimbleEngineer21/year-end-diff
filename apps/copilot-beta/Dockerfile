FROM golang:1.27.3-bookworm AS assets
WORKDIR /work
COPY skills/year-in-diff ./skills/year-in-diff
RUN go -C skills/year-in-diff run . web-demo \
    --copilot-beta-public-url https://nimbleengineer21.github.io/year-in-diff/ \
    --output /out/index.html

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY apps/copilot-beta/package.json apps/copilot-beta/package-lock.json ./
RUN npm ci --omit=dev
COPY --chown=node:node --from=assets /out ./public
COPY apps/copilot-beta/server.mjs apps/copilot-beta/curation.mjs ./
USER node
ENV NODE_ENV=production
CMD ["node", "server.mjs"]
