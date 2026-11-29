#!/bin/sh
set -eu
cd "$(dirname "$0")/source"
command -v dotnet >/dev/null
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_PROCESSOR_COUNT=2
exec dotnet publish RkllmChat.csproj -c Release -r linux-arm64 \
  --self-contained false -p:PublishAot=false -p:PublishSingleFile=false \
  -m:1 -o ../build
