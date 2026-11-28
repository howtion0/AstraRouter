#!/bin/bash
source "$(dirname "$0")/common.sh"
# Stop only task-specific names; never touch existing project services.
systemctl --user stop "$U.service" || true
bash "$D/scripts/cleanup.sh"
