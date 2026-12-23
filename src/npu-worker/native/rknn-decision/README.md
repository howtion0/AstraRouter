# RK3576 event triage classifier

A small 8-input / 16-hidden / 3-output supervised neural classifier for Astra's event triage. Its training labels are generated from the existing policy categories (ignore, record, wake). It does not classify raw CSI or estimate whether a human is present. This structured-input alternative does not repair the historical RKLLM language-model output quality.

The Rockchip RKNN Toolkit2 v2.1.0 matches the board's observed librknnrt 2.1.0. Source: https://github.com/airockchip/rknn-toolkit2/tree/deaba85fc437a28db0b0c29f27d8929f4c5816a1 . Use the pinned Linux x86_64 Python 3.10 wheel and official requirements in a resource-limited build environment.

Convert with `python convert.py`; on the RK3576 board build `gcc -O2 -I /path/to/official/header triage.c -lrknnrt -lm -o triage`. The program passes the structured float feature vector to the actual RKNN C API and reports the class ID and softmax confidence.
