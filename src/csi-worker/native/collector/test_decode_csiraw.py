import importlib.util
import struct
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("decode_csiraw", Path(__file__).with_name("decode-csiraw.py"))
decoder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(decoder)


def fixture():
    # Synthetic format test, never used as capture evidence.
    h = bytearray(272)
    struct.pack_into("<I", h, 0, 8)
    h[46:48] = bytes([2, 1])
    struct.pack_into("<I", h, 52, 1)
    return b"ASTRCSI1" + struct.pack("<II", 272, 8) + h + struct.pack("<hhhh", -2, 3, 4, -5)


class DecoderTests(unittest.TestCase):
    def test_signed_iq_order_and_rx_order(self):
        r = decoder.decode(fixture(), True)
        self.assertEqual(r["matrixRealImag"], [[[(3, -2)]], [[(-5, 4)]]])

    def test_reject_truncation_and_trailing(self):
        for blob in (fixture()[:-1], fixture() + b"x", b"", b"wrong" + fixture()[5:]):
            with self.assertRaises(ValueError):
                decoder.decode(blob)

    def test_reject_conflicting_lengths_and_dimensions(self):
        for offset, value in ((8, 273), (16, 12), (16 + 52, 2)):
            blob = bytearray(fixture())
            struct.pack_into("<I", blob, offset, value)
            with self.assertRaises(ValueError):
                decoder.decode(blob)
        blob = bytearray(fixture())
        blob[16 + 46] = 0
        with self.assertRaises(ValueError):
            decoder.decode(blob)


if __name__ == "__main__":
    unittest.main()
