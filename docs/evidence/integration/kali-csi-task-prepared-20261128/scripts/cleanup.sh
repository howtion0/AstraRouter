#!/bin/bash
source "$(dirname "$0")/common.sh"
if [[ $(docker inspect -f '{{.State.Running}}' "$C" 2>/dev/null || true) == true ]]; then docker kill "$C" >/dev/null 2>&1 || true; fi
systemctl --user stop --no-block "$U-monitor.service" || true
