#!/bin/sh
set -eu
systemctl stop astra-rkllm-native-qwen.service astra-rkllm-native-tiny.service
if systemctl is-active --quiet astra-rkllm-native-qwen.service || systemctl is-active --quiet astra-rkllm-native-tiny.service; then exit 1; fi
if [ -f /var/lib/astra-router/diagnostics/rkllm-template-20261128/native-probe/armed ]; then
 systemctl start rkllm-chat.service
 systemctl is-active --quiet rkllm-chat.service
fi
