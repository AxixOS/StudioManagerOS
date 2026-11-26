# StudioManagerOS, self-hosted (ADR 0065): one image of the whole workspace,
# started as `web`, `jobs`, `migrate` or `store` by the compose file.
#
#   docker build -f deploy/self-host/Dockerfile -t studiomanageros .

FROM node:26-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1 CI=1
RUN npm install -g corepack@0.36.0 && corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @studio/web build

FROM node:26-bookworm-slim
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production
RUN npm install -g corepack@0.36.0 && corepack enable \
  && apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
COPY deploy/self-host/start.sh /usr/local/bin/studio
# The store keeps its files in /data: a new volume takes this folder's owner.
RUN chmod +x /usr/local/bin/studio && mkdir -p /data && chown node:node /data
USER node
ENTRYPOINT ["studio"]
CMD ["web"]
