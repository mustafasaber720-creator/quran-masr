from PIL import Image, ImageDraw
import math

GREEN = (11, 36, 25, 255)       # deep green base
GREEN2 = (14, 44, 31, 255)
GOLD = (214, 178, 110, 255)
GOLD2 = (240, 214, 160, 255)

def star(d, cx, cy, r, rot, width, col):
    pts = []
    for k in range(4):
        a = rot + math.pi / 2 * k + math.pi / 4
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    d.polygon(pts, outline=col, width=width)

def medallion(W, maskable=False):
    im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx = cy = W / 2
    lw = max(2, int(W * 0.018))
    R = W * (0.30 if maskable else 0.345)      # outer ring
    d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=GOLD, width=lw)
    r2 = R * 0.86
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], outline=GOLD, width=max(1, lw // 2))
    star(d, cx, cy, R * 0.66, 0, lw, GOLD2)
    star(d, cx, cy, R * 0.66, math.pi / 4, max(1, lw // 2), GOLD)
    # small open mushaf: two shallow arcs meeting at the spine
    bw = R * 0.44
    bh = R * 0.20
    d.arc([cx - bw, cy - bh, cx, cy + bh], 200, 340, fill=GOLD2, width=lw)
    d.arc([cx, cy - bh, cx + bw, cy + bh], 200, 340, fill=GOLD2, width=lw)
    d.line([cx, cy - bh * 0.9, cx, cy + bh * 0.55], fill=GOLD2, width=max(1, lw // 2))
    return im

def icon(size, maskable=False):
    ss = 4
    W = size * ss
    bg = Image.new("RGBA", (W, W), GREEN)
    # faint inner panel for depth without gradients
    d = ImageDraw.Draw(bg)
    pad = int(W * (0.14 if maskable else 0.10))
    d.rectangle([pad, pad, W - pad, W - pad], outline=GREEN2, width=max(1, int(W * 0.004)))
    fg = medallion(W, maskable)
    bg.alpha_composite(fg)
    return bg.resize((size, size), Image.LANCZOS)

# launcher icons
for s, m, name in [(192, False, "icons/icon-192.png"), (512, False, "icons/icon-512.png"),
                   (512, True, "icons/icon-maskable-512.png"), (180, False, "icons/apple-touch-icon.png")]:
    icon(s, m).save(name)

# adaptive icon layers (432dp canvas, safe zone = inner 66%)
W = 432 * 3
bg = Image.new("RGBA", (W, W), GREEN)
bg.resize((432, 432), Image.LANCZOS).save("icons/icon-background-432.png")
fg = Image.new("RGBA", (W, W), (0, 0, 0, 0))
fg.alpha_composite(medallion(W, maskable=True))
fg.resize((432, 432), Image.LANCZOS).save("icons/icon-foreground-432.png")
print("icons written")
