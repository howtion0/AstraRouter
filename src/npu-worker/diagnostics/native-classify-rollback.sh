#!/bin/sh
set -eu
systemctl stop astra-rkllm-classify-qwen.service astra-rkllm-classify-tiny.service
if systemctl is-active --quiet astra-rkllm-classify-qwen.service || systemctl is-active --quiet astra-rkllm-classify-tiny.service; then exit 1; fi
if [ -f /var/lib/astra-router/diagnostics/rkllm-template-20261128/classify-probe/armed ]; then
 systemctl start rkllm-chat.service
 systemctl is-active --quiet rkllm-chat.service
fi
