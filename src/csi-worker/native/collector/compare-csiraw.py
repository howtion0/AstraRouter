#!/usr/bin/env python3
"""Offline comparison of separate captures; never treats input order as time."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

spec = importlib.util.spec_from_file_location("decode_csiraw", Path(__file__).with_name("decode-csiraw.py"))
decoder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(decoder)


def compare(paths):
    records, previous = [], None
    for index, path in enumerate(paths):
        with path.open("rb") as stream:
            b = stream.read(60289)
        decoded = decoder.decode(b, True)
        matrix = decoded.pop("matrixRealImag")
        flat = [tuple(pair) for rx in matrix for tx in rx for pair in tx]
        record = {"inputIndex": index, "decoded": decoded,
                  "payloadSha256": hashlib.sha256(b[288:]).hexdigest(),
                  "headerSha256": hashlib.sha256(b[16:288]).hexdigest()}
        # Do not publish raw source MAC. Equality alone cannot attribute a device.
        address = b[16+68:16+74]
        record["sourceAddressAllZero"] = not any(address)
        record["sourceAddressIaxInvalidSentinel"] = address == bytes.fromhex("efbeaddeadde")
        if previous is not None:
            old_bytes, old_flat = previous
            record["comparisonToPreviousInput"] = {
                "fileEqual": b == old_bytes,
                "payloadEqual": b[288:] == old_bytes[288:],
                "sourceAddressEqual": address == old_bytes[16+68:16+74],
                "equalComplexPointsAtSameIndex": sum(a == c for a, c in zip(flat, old_flat)) if len(flat) == len(old_flat) else None,
                "samePointCount": len(flat) == len(old_flat)}
        previous = (b, flat)
        records.append(record)
    return {"inputFiles": len(records),
            "uniqueFileHashes": len({r["decoded"]["sha256"] for r in records}),
            "uniquePayloadHashes": len({r["payloadSha256"] for r in records}),
            "ordering": "argument order only; independent windows, not a time axis",
            "deviceAttribution": "unverified; no source MAC published",
            "records": records}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("samples", nargs="+", type=Path)
    args = parser.parse_args()
    if len(args.samples) > 64:
        parser.error("at most 64 samples per bounded comparison")
    print(json.dumps(compare(args.samples), indent=2, allow_nan=False))
