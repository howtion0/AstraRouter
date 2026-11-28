#!/bin/sh
set -eu
D=/var/lib/astra-router/diagnostics/rkllm-template-20261128/probe
systemctl stop astra-rkllm-probe-model.service
if systemctl is-active --quiet astra-rkllm-probe-model.service; then exit 1; fi
if [ -f "$D/armed" ]; then
  systemctl start rkllm-chat.service
  systemctl is-active --quiet rkllm-chat.service
fi
