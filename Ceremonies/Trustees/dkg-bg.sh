#!/usr/bin/env bash
# Wrapper that runs run-dkg.sh in the background with a log file.
# Follows the same PID/log conventions as the other dev.sh scripts.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="$SCRIPT_DIR/.dkg.pid"
LOG_FILE="$SCRIPT_DIR/.dkg.log"

stop_dkg() {
  if [ ! -f "$PID_FILE" ]; then
    echo "DKG not running (no PID file)"
    return 0
  fi
  local pid
  pid="$(cat "$PID_FILE")"
  if kill -0 "$pid" 2>/dev/null; then
    echo "Stopping DKG (PID $pid)…"
    kill "$pid" 2>/dev/null || true
    sleep 1
    kill -9 "$pid" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
  echo "Stopped."
}

status_dkg() {
  if [ ! -f "$PID_FILE" ]; then
    echo "DKG: not running"
    return 0
  fi
  local pid
  pid="$(cat "$PID_FILE")"
  if kill -0 "$pid" 2>/dev/null; then
    echo "DKG: running (PID $pid)"
  else
    echo "DKG: dead (stale PID file removed)"
    rm -f "$PID_FILE"
  fi
}

follow_dkg() {
  local pid="$1"
  echo "Following DKG log: $LOG_FILE"

  if tail --help 2>/dev/null | grep -q -- '--pid'; then
    tail -n +1 -f --pid="$pid" "$LOG_FILE" &
    local tail_pid="$!"
    wait "$tail_pid" 2>/dev/null || true
  else
    tail -n +1 -f "$LOG_FILE" &
    local tail_pid="$!"
    while kill -0 "$pid" 2>/dev/null; do
      sleep 1
    done
    kill "$tail_pid" 2>/dev/null || true
    wait "$tail_pid" 2>/dev/null || true
  fi
}

case "${1:-start}" in
  stop)   stop_dkg;   exit 0 ;;
  status) status_dkg; exit 0 ;;
  logs)
    if [ -f "$LOG_FILE" ]; then
      echo "Following DKG log: $LOG_FILE"
      tail -f "$LOG_FILE"
    else
      echo "No log file at $LOG_FILE"
    fi
    exit 0
    ;;
  start) ;;
  *) echo "Usage: $0 [start|stop|status|logs] [run-dkg.sh args…]"; exit 1 ;;
esac

# ── start ──────────────────────────────────────────────────────────────────────

if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  existing_pid="$(cat "$PID_FILE")"
  echo "DKG already running (PID $existing_pid) — logs: $LOG_FILE"
  follow_dkg "$existing_pid"
  exit 0
fi

# Remove the "start" arg when it was provided; pass the rest to run-dkg.sh.
if [ "$#" -gt 0 ]; then
  shift
fi

DKG_SCRIPT="$SCRIPT_DIR/../run-dkg.sh"

: > "$LOG_FILE"

if command -v setsid &>/dev/null; then
  setsid bash "$DKG_SCRIPT" "$@" </dev/null >>"$LOG_FILE" 2>&1 &
else
  nohup bash "$DKG_SCRIPT" "$@" </dev/null >>"$LOG_FILE" 2>&1 &
fi

DKG_PID=$!
echo "$DKG_PID" > "$PID_FILE"

echo "DKG running in background (PID $DKG_PID)"
echo "Logs : $LOG_FILE"

cleanup_started_dkg() {
  if kill -0 "$DKG_PID" 2>/dev/null; then
    echo
    echo "Stopping DKG (PID $DKG_PID)…"
    kill "$DKG_PID" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
}

trap 'cleanup_started_dkg; exit 130' INT
trap 'cleanup_started_dkg; exit 143' TERM

follow_dkg "$DKG_PID"

set +e
wait "$DKG_PID"
DKG_STATUS="$?"
set -e
rm -f "$PID_FILE"
exit "$DKG_STATUS"
