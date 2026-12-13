from PIL import Image, ImageDraw
import math

GOLD = (214, 178, 110, 255)
GOLD2 = (240, 214, 160, 255)
BG = (10, 10, 12, 255)

def make(size, maskable=False):
    ss = 4
    W = size * ss
    im = Image.new("RGBA", (W, W), BG)
    d = ImageDraw.Draw(im)
    for i in range(18, 0, -1):
        a = int(6 + i * 1.1)
        r = int(W * 0.30 + i * W * 0.012)
        d.ellipse([W/2 - r, W/2 - r, W/2 + r, W/2 + r], fill=(214, 178, 110, min(a, 46)))
    lw = max(2, int(W * 0.012))
    r = W * (0.30 if maskable else 0.335)
    d.ellipse([W/2 - r, W/2 - r, W/2 + r, W/2 + r], outline=GOLD, width=lw)
    for rot in (0, math.pi / 4):
        sq = []
        rr = W * (0.235 if maskable else 0.265)
        for k in range(4):
            a = rot + math.pi / 2 * k + math.pi / 4
            sq.append((W/2 + rr * math.cos(a), W/2 + rr * math.sin(a)))
        d.polygon(sq, outline=GOLD2, width=lw)
    dr = W * 0.045
    d.ellipse([W/2 - dr, W/2 - dr, W/2 + dr, W/2 + dr], fill=GOLD2)
    return im.resize((size, size), Image.LANCZOS)

make(192).save("icons/icon-192.png")
make(512).save("icons/icon-512.png")
make(512, maskable=True).save("icons/icon-maskable-512.png")
print("icons ok")
