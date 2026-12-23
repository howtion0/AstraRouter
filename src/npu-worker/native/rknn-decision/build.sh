#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
header="${RKNN_HEADER_DIR:-.}"
test -f "$header/rknn_api.h" || { echo 'Set RKNN_HEADER_DIR to the official v2.1.0 runtime include directory.' >&2; exit 1; }
[[ "$(sha256sum "$header/rknn_api.h" | cut -d' ' -f1)" = eeb7260a8439e7c8894a704502ea640878c92aa956fafac18136b0784e2228cb ]] || { echo 'Unexpected RKNN API header version.' >&2; exit 1; }
"${CC:-gcc}" -O2 -Wall -Wextra -I "$header" triage.c -lrknnrt -lm -o triage
