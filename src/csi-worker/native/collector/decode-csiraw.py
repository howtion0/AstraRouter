#!/usr/bin/env python3
"""Offline bounded decoder for ASTRCSI1 plus IAX 20d21a7 header/IQ layout.

No radio operations, calibration, interpolation or device attribution. See
docs/evidence/csi-review/real-sample-decode.md for source and validity limits.
"""
import argparse
import csv
import hashlib
import json
import math
import struct
from pathlib import Path


def decode(blob, include_matrix=False):
    if len(blob) < 16 or blob[:8] != b"ASTRCSI1":
        raise ValueError("invalid ASTRCSI1 envelope")
    header_len, data_len = struct.unpack_from("<II", blob, 8)
    if header_len != 272 or not 0 < data_len <= 60000:
        raise ValueError("unsupported header/data length")
    if len(blob) != 16 + header_len + data_len:
        raise ValueError("truncated or trailing sample bytes")
    h, payload = blob[16:288], blob[288:]
    u32 = lambda offset: struct.unpack_from("<I", h, offset)[0]
    nrx, ntx, tones = h[46], h[47], u32(52)
    if not (1 <= nrx <= 2 and 1 <= ntx <= 2 and 1 <= tones <= 4096):
        raise ValueError("unsupported AX210 matrix dimensions")
    if u32(0) != data_len or nrx * ntx * tones * 4 != data_len:
        raise ValueError("header length/dimensions disagree with payload")
    # Fixed upstream MATLAB get_csi: rx outer, tx middle, tone inner;
    # little-endian signed imaginary int16 followed by signed real int16.
    pairs = [(real, imag) for imag, real in struct.iter_unpack("<hh", payload)]
    matrix = [[pairs[(rx * ntx + tx) * tones:(rx * ntx + tx + 1) * tones]
               for tx in range(ntx)] for rx in range(nrx)]
    rnf = u32(92)
    rate_index, width_index = (rnf >> 8) & 7, (rnf >> 11) & 7
    rates = ("CCK", "NOHT", "HT", "VHT", "HE", "EHT")
    widths = (20, 40, 80, 160, 320)
    rate = rates[rate_index] if rate_index < len(rates) else "unknown"
    width = 20 if rate == "NOHT" else (widths[width_index] if width_index < len(widths) else None)
    streams = []
    for rx in range(nrx):
        for tx in range(ntx):
            values = matrix[rx][tx]
            amplitudes = [math.hypot(real, imag) for real, imag in values]
            streams.append({"rxIndex": rx, "txIndex": tx,
                            "nonzeroComplex": sum(real != 0 or imag != 0 for real, imag in values),
                            "zeroToneIndices": [i for i, value in enumerate(values) if value == (0, 0)],
                            "realMin": min(x[0] for x in values), "realMax": max(x[0] for x in values),
                            "imagMin": min(x[1] for x in values), "imagMax": max(x[1] for x in values),
                            "magnitudeMin": min(amplitudes), "magnitudeMax": max(amplitudes),
                            "firstFourRealImag": values[:4]})
    result = {"format": "ASTRCSI1/IAX-20d21a7-uncalibrated", "bytes": len(blob),
              "sha256": hashlib.sha256(blob).hexdigest(), "sampleCount": 1,
              "headerBytes": header_len, "dataBytes": data_len,
              "shapeRxTxTone": [nrx, ntx, tones], "complexPoints": len(pairs),
              "nonzeroDataBytes": sum(x != 0 for x in payload),
              "rateFlagsHex": hex(rnf), "rateType": rate, "bandwidthMHz": width,
              "rssiFromIaxHeader": [-h[60], -h[64]],
              "rawFields": {"ftm": u32(8), "seqByte": h[76], "us": u32(88),
                            "customTimestamp": struct.unpack_from("<Q", h, 208)[0], "customChannel": h[216]},
              "streams": streams,
              "limitations": ["No antenna/phase/amplitude calibration or pilot interpolation",
                              "No wall-clock, frame continuity, FTM range or source-device attribution proven",
                              "One structurally valid event does not validate long-term capture quality"]}
    if include_matrix:
        result["matrixRealImag"] = matrix
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sample", type=Path)
    parser.add_argument("--matrix", action="store_true", help="include [rx][tx][tone][real,imag]")
    parser.add_argument("--csv", type=Path, help="write uncalibrated rx/tx/tone-index/real/imag CSV; refuse overwrite")
    args = parser.parse_args()
    # Reject oversize input without reading an unbounded file.
    with args.sample.open("rb") as stream:
        blob = stream.read(16 + 272 + 60000 + 1)
    try:
        result = decode(blob, args.matrix or args.csv is not None)
        if args.csv is not None:
            with args.csv.open("x", newline="") as target:
                writer = csv.writer(target)
                writer.writerow(["rx", "tx", "tone", "real", "imag"])
                for rx, transmitters in enumerate(result["matrixRealImag"]):
                    for tx, values in enumerate(transmitters):
                        for tone, (real, imag) in enumerate(values):
                            writer.writerow([rx, tx, tone, real, imag])
        if not args.matrix:
            result.pop("matrixRealImag", None)
        print(json.dumps(result, indent=2, allow_nan=False))
    except ValueError as error:
        parser.exit(2, f"decode rejected: {error}\n")


if __name__ == "__main__":
    main()
