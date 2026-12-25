#!/usr/bin/env bash
# Helper to send live status events to the BENI Mac desktop app.
# Usage: ./scripts/claude-hook.sh <state> [message]
# States: start, thinking, reading, coding, running, needs_input, done, error, sleep, idle

STATE="${1:-idle}"
MSG="${2:-}"
PORT="${BENI_PORT:-43110}"

curl -sf --max-time 0.8 -X POST "http://127.0.0.1:${PORT}/event" \
  -H "Content-Type: application/json" \
  -d "{\"state\":\"${STATE}\",\"msg\":\"${MSG}\"}" >/dev/null 2>&1 || true
