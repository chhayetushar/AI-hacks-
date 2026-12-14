#!/bin/sh
set -eu

SERVER_PID=""

forward_signal() {
  sig="$1"
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "-$sig" "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" || true
  fi
  exit 0
}

trap 'forward_signal TERM' TERM
trap 'forward_signal INT' INT

echo "[entrypoint] Running database migrations (prisma migrate deploy)..."
prisma migrate deploy

if [ "${SEED_ON_START:-false}" = "true" ]; then
  echo "[entrypoint] SEED_ON_START=true — running idempotent database seed..."
  node /app/prisma/seed.cjs
fi

echo "[entrypoint] Starting server on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}..."
node /app/server.js &
SERVER_PID="$!"
wait "$SERVER_PID"
