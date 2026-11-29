import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
def icon(size, pad):
    S = 1024
    im = Image.new("RGB", (S, S), (15, 124, 138))
    d = ImageDraw.Draw(im)
    # sky gradient
    for y in range(S):
        t = y / S
        d.line([(0, y), (S, y)], fill=(int(30 + 40 * t), int(150 - 20 * t), int(175 - 30 * t)))
    k = 1 - 2 * pad
    def P(x, y): return (S / 2 + (x - S / 2) * k, S / 2 + (y - S / 2) * k)
    cx, cy, r = P(512, 430)[0], P(512, 430)[1], 190 * k
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 205, 90))
    # sea
    sea_top = P(0, 600)[1]
    d.rectangle([0, sea_top, S, S], fill=(10, 92, 120))
    for i, yy in enumerate([660, 740, 820]):
        y = P(0, yy)[1]
        for x in range(0, S, 8):
            import math
            w = 14 * k * math.sin((x / S) * math.pi * 6 + i)
            d.ellipse([x - 5, y + w - 5, x + 5, y + w + 5], fill=(120, 200, 215))
    # sand
    d.pieslice([P(-200, 820)[0], P(0, 820)[1], P(1224, 1500)[0], P(0, 1500)[1]], 180, 360, fill=(244, 222, 170))
    return im.resize((size, size), Image.LANCZOS)
icon(192, 0.0).save(f"{out}/icon-192.png")
icon(512, 0.0).save(f"{out}/icon-512.png")
icon(512, 0.1).save(f"{out}/icon-maskable-512.png")
icon(180, 0.0).save(f"{out}/apple-touch-icon.png")
