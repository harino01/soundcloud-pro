# Генерация PNG-иконок без Pillow: чистый Python + zlib (формат PNG вручную).
import os, struct, zlib, math

BG = (17, 17, 17)        # #111111
ORANGE = (255, 85, 0)    # #ff5500
WHITE = (255, 255, 255)

def rounded_rect(x, y, x0, y0, x1, y1, r):
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r

def make_icon(size, out, maskable=False):
    raw = bytearray()
    bars = [0.30, 0.55, 0.85, 1.0, 0.70, 0.45, 0.30]
    if maskable:
        # Полная заливка: оранжевый фон, тёмные бары по центру в безопасной зоне
        margin = size * 0.14
        def pixel(x, y):
            if margin <= x <= size - margin and margin <= y <= size - margin:
                return BG
            return ORANGE
    else:
        inset = size * 0.09
        rad = size * 0.22
        def pixel(x, y):
            return ORANGE if rounded_rect(x, y, inset, inset, size - inset, size - inset, rad) else BG
    # Бары поверх (для maskable красим в BG только внутри безопасной зоны — выше pixel уже это делает)
    bar_w = max(3, int(size * 0.04))
    gap = max(3, int(size * 0.03))
    total_w = len(bars) * bar_w + (len(bars) - 1) * gap
    x_start = (size - total_w) // 2
    max_h = size * 0.42
    cy = size // 2
    def with_bars(base_fn, x, y):
        # Определяем, попадаем ли в бар
        if x_start <= x < x_start + total_w:
            rel = x - x_start
            idx = rel // (bar_w + gap)
            off = rel % (bar_w + gap)
            if idx < len(bars) and off < bar_w:
                h = max_h * bars[idx]
                if abs(y - cy) <= h / 2:
                    return BG if maskable else WHITE
        return base_fn(x, y)
    for y in range(size):
        raw.append(0)  # filter: none
        for x in range(size):
            r, g, b = with_bars(pixel, x, y)
            raw.extend((r, g, b))
    def chunk(typ, data):
        c = struct.pack(">I", len(data)) + typ + data
        c += struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)
        return c
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(out, "wb") as f:
        f.write(png)
    print("saved", out, size, len(png), "bytes")

if __name__ == "__main__":
    os.makedirs("public/icons", exist_ok=True)
    make_icon(192, "public/icons/icon-192.png")
    make_icon(512, "public/icons/icon-512.png")
    make_icon(180, "public/icons/apple-touch-icon.png")
    make_icon(512, "public/icons/icon-512-maskable.png", maskable=True)
