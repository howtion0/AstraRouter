# RK3576 event triage classifier

A small 8-input / 16-hidden / 3-output supervised neural classifier for Astra's event triage. Its training labels are generated from the existing policy categories (ignore, record, wake). It does not classify raw CSI or estimate whether a human is present. This structured-input alternative does not repair the historical RKLLM language-model output quality.

The Rockchip RKNN Toolkit2 v2.1.0 matches the board's observed librknnrt 2.1.0. Source: https://github.com/airockchip/rknn-toolkit2/tree/deaba85fc437a28db0b0c29f27d8929f4c5816a1 . Use the pinned Linux x86_64 Python 3.10 wheel and official requirements in a resource-limited build environment.

Convert with `python convert.py`; on the RK3576 board build `gcc -O2 -I /path/to/official/header triage.c -lrknnrt -lm -o triage`. The program passes the structured float feature vector to the actual RKNN C API and reports the class ID and softmax confidence.

## Verified conversion and board execution (2026-12-23)

Conversion succeeded with Python 3.10 on an x86_64 Ubuntu 22.04 container on Kali, limited to 2 CPUs, 3 GiB RAM and no additional swap. The wheelhouse checksums are in `wheelhouse.sha256`; for the headless container install the listed headless OpenCV wheel in place of desktop OpenCV. No TensorFlow installation was needed for this ONNX graph. Use the official v2.1.0 wheel and `rknn_api.h` from the pinned repository's runtime include directory, with the other wheels from their corresponding Python package repositories. The PyTorch CPU wheel is from the official PyTorch CPU index.

The generated `decision.onnx`, `decision.rknn` (13 KiB) and seeded synthetic training metrics are included. Rebuild the native helper on the board using `RKNN_HEADER_DIR=/path/to/official/include ./build.sh`. The local SDK header must match the recorded hash; no Rockchip runtime is redistributed here. The host must already provide the compatible `librknnrt.so`. The installed RKNN input attribute uses NHWC `[1,1,1,8]`; matching this format fixed a runtime crash when passing NCHW on the board.

```sh
./triage "$PWD/decision.rknn" 1 0 0 .1 .2 0 .1 0
./triage "$PWD/decision.rknn" 0 1 0 .1 .2 .6 .1 0
./triage "$PWD/decision.rknn" 0 0 1 .9 .9 0 .8 0
```

Observed class IDs 0, 1, 2 respectively, with real RKNN `rknn_run` duration measurements of 131, 136 and 119 microseconds. The holdout accuracy was 1.0 on 768 synthetic policy-labelled events, which does not establish field accuracy or language model capability. The existing runtime can use the classifier without loading an additional large language model.
