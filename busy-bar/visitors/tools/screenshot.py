"""Saves the BUSY Bar's screens as PNGs.

    python3 tools/screenshot.py [bar-ip] [out-dir] [name] [scale]

Writes <name>-front.png (72x16 LED matrix) and <name>-back.png (160x80 OLED), enlarged `scale` times
(default 10; use 1 for the exact sizes the BUSY catalog wants). Over Wi-Fi the bar's HTTP API password is read
from ~/.config/anosys-apps/busy-bar/bar-token.
"""
import base64
import os
import struct
import sys
import urllib.request
import zlib

BAR = sys.argv[1] if len(sys.argv) > 1 else "10.0.4.20"
OUT = sys.argv[2] if len(sys.argv) > 2 else "."
NAME = sys.argv[3] if len(sys.argv) > 3 else "screen"
SCALE = int(sys.argv[4]) if len(sys.argv) > 4 else 10
TOKEN_FILE = os.path.expanduser("~/.config/anosys-apps/busy-bar/bar-token")


def grab(display):
    req = urllib.request.Request(f"http://{BAR}/api/screen?display={display}")
    if BAR != "10.0.4.20" and os.path.exists(TOKEN_FILE):
        req.add_header("X-API-Token", open(TOKEN_FILE).read().strip())
    return base64.b64decode(urllib.request.urlopen(req, timeout=10).read())


def write_png(path, w, h, pixels, scale):
    rows = []
    for y in range(h * scale):
        row = bytearray([0])
        for x in range(w * scale):
            row += bytes(pixels[(y // scale) * w + (x // scale)])
        rows.append(bytes(row))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", w * scale, h * scale, 8, 2, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


# Front: 72x16, 3 bytes a pixel in BGR order.
front = grab(0)
write_png(f"{OUT}/{NAME}-front.png", 72, 16, [front[i:i + 3][::-1] for i in range(0, 72 * 16 * 3, 3)], SCALE)

# Back: 160x80, 4-bit grey, two pixels a byte (low nibble first).
back = grab(1)
grey = []
for byte in back[: 160 * 80 // 2]:
    for nibble in (byte & 0x0F, byte >> 4):
        grey.append((nibble * 17,) * 3)
write_png(f"{OUT}/{NAME}-back.png", 160, 80, grey, max(1, SCALE // 2))
