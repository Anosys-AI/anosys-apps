"""Renders the bar's front screen the way the bar's web page shows it: round LEDs inside a picture of the device.

    python3 tools/render_device.py [bar-ip] [out.png]

Reads the current front screen from the bar (/api/screen) and the device picture from the bar's own web page, so
nothing here is a copy of either. Over Wi-Fi the bar's HTTP API password is read from
~/.config/anosys-apps/busy-bar/bar-token. Output is twice the web page's resolution (about 1540 x 500).
"""
import base64
import gzip
import os
import re
import struct
import subprocess
import sys
import tempfile
import urllib.request
import zlib

BAR = sys.argv[1] if len(sys.argv) > 1 else "10.0.4.20"
OUT = sys.argv[2] if len(sys.argv) > 2 else "device.png"
TOKEN_FILE = os.path.expanduser("~/.config/anosys-apps/busy-bar/bar-token")

# Where the 72x16 LED matrix sits in the device picture (in the picture's own pixels, 768 x 248), measured from the
# web page's layout: the screen canvas is 360 x 80 CSS px at (12, 30.66) inside the 385 x 124.32 picture.
SCREEN_X, SCREEN_Y, SCREEN_W = 23.94, 61.16, 718.1
SCALE = 2                   # output scale over the picture's own size
LED_DIAMETER = 0.85         # of a cell, as the web page draws them
UNLIT = (24, 24, 26)        # unlit LEDs: a faint dot, as on the real device


def get(path):
    req = urllib.request.Request(f"http://{BAR}{path}")
    if BAR != "10.0.4.20" and os.path.exists(TOKEN_FILE):
        req.add_header("X-API-Token", open(TOKEN_FILE).read().strip())
    req.add_header("Accept-Encoding", "gzip")
    data = urllib.request.urlopen(req, timeout=10).read()
    return gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data


def device_path():
    """The picture the bar's web page draws the screen into. Its name carries the page's build, which each firmware changes."""
    build = re.search(rb"/_nuxt/entry-([0-9a-f]+)\.js", get("/"))
    if not build:
        sys.exit("can't find the device picture on the bar's web page")
    return f"/_nuxt/busybar-device-{build.group(1).decode()}.png"


def read_png(path):
    """Decodes an 8-bit RGBA, non-interlaced PNG into rows of [r, g, b, a] lists."""
    data = open(path, "rb").read()
    pos, idat, w, h = 8, b"", 0, 0
    while pos < len(data):
        n = struct.unpack(">I", data[pos:pos + 4])[0]
        kind, body = data[pos + 4:pos + 8], data[pos + 8:pos + 8 + n]
        if kind == b"IHDR":
            w, h, depth, ctype = struct.unpack(">IIBB", body[:10])
            assert depth == 8 and ctype == 6, "expected an 8-bit RGBA PNG"
        elif kind == b"IDAT":
            idat += body
        pos += 12 + n
    raw, stride, rows, prev = zlib.decompress(idat), w * 4, [], bytearray(w * 4)
    for y in range(h):
        f, line = raw[y * (stride + 1)], bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - 4] if i >= 4 else 0
            b = prev[i]
            c = prev[i - 4] if i >= 4 else 0
            if f == 1:
                line[i] = (line[i] + a) & 255
            elif f == 2:
                line[i] = (line[i] + b) & 255
            elif f == 3:
                line[i] = (line[i] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    return w, h, rows


def write_png(path, w, h, rows):
    raw = b"".join(b"\x00" + bytes(r) for r in rows)

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) +
                chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main():
    with tempfile.TemporaryDirectory() as tmp:
        src, big = os.path.join(tmp, "device.png"), os.path.join(tmp, "device-big.png")
        open(src, "wb").write(get(device_path()))
        subprocess.run(["sips", "-z", str(248 * SCALE), str(768 * SCALE), src, "--out", big],
                       check=True, capture_output=True)
        w, h, rows = read_png(big)

    screen = base64.b64decode(get("/api/screen?display=0"))  # 72 x 16, BGR
    cell = SCREEN_W * SCALE / 72
    radius = cell * LED_DIAMETER / 2
    x0, y0 = SCREEN_X * SCALE, SCREEN_Y * SCALE
    for ly in range(16):
        for lx in range(72):
            i = (ly * 72 + lx) * 3
            b, g, r = screen[i], screen[i + 1], screen[i + 2]
            color = (r, g, b) if max(r, g, b) > 8 else UNLIT
            cx, cy = x0 + (lx + 0.5) * cell, y0 + (ly + 0.5) * cell
            for py in range(int(cy - radius - 1), int(cy + radius + 2)):
                for px in range(int(cx - radius - 1), int(cx + radius + 2)):
                    # Coverage of this pixel by the dot, from 4x4 samples, for smooth edges.
                    hits = sum(1 for sy in range(4) for sx in range(4)
                               if (px + (sx + 0.5) / 4 - cx) ** 2 + (py + (sy + 0.5) / 4 - cy) ** 2 <= radius ** 2)
                    if not hits:
                        continue
                    k = hits / 16
                    row = rows[py]
                    for ch in range(3):
                        row[px * 4 + ch] = round(row[px * 4 + ch] * (1 - k) + color[ch] * k)
                    row[px * 4 + 3] = max(row[px * 4 + 3], round(255 * k))
    write_png(OUT, w, h, rows)
    print(OUT, w, h)


main()
