#!/bin/sh
# Starts one part of StudioManagerOS in the self-hosted image (ADR 0065).
set -e
cd /app
case "$1" in
  web) exec node apps/web/node_modules/next/dist/bin/next start apps/web --port "${PORT:-3000}" --hostname 0.0.0.0 ;;
  jobs) cd apps/jobs && exec node node_modules/tsx/dist/cli.mjs src/server.ts ;;
  migrate) exec node packages/db/src/migrate.ts ;;
  store) exec node packages/storage/src/local/service.ts ;;
  *) echo "usage: studio web|jobs|migrate|store" >&2; exit 64 ;;
esac
