"""Launcher icon: gold open mushaf on a rehl, deep green tile (chosen concept 3)."""
from PIL import Image, ImageDraw
import math

GREEN = (10, 34, 24)
GOLD = (214, 178, 110)
GOLD2 = (240, 214, 160)
GOLD3 = (150, 122, 74)
SS = 4

def rosette(d, cx, cy, r, col=GOLD2, petals=8, lw=None):
    lw = lw or max(2, int(r * 0.14))
    for k in range(petals):
        a = 2 * math.pi * k / petals
        px, py = cx + r * 0.52 * math.cos(a), cy + r * 0.52 * math.sin(a)
        rr = r * 0.33
        d.ellipse([px - rr, py - rr, px + rr, py + rr], outline=col, width=lw)
    d.ellipse([cx - r * 0.15, cy - r * 0.15, cx + r * 0.15, cy + r * 0.15], fill=col)

def artwork(W, bg=True, shrink=1.0):
    """W = tile size in px. shrink<1 keeps the art inside the adaptive safe zone."""
    im = Image.new("RGB", (W, W), GREEN) if bg else Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # work in a centred box of size A
    A = W * shrink
    ox = (W - A) / 2
    def X(v): return ox + v * A
    lw = max(2, int(A * 0.020))
    # rehl (X stand)
    d.line([(X(0.36), X(0.84)), (X(0.64), X(0.60))], fill=GOLD, width=lw)
    d.line([(X(0.64), X(0.84)), (X(0.36), X(0.60))], fill=GOLD, width=lw)
    d.line([(X(0.30), X(0.88)), (X(0.70), X(0.88))], fill=GOLD3, width=max(2, lw // 2))
    # open mushaf: two page planes meeting at the spine
    spine_top, spine_bot, out_top, out_bot = X(0.50), X(0.62), X(0.40), X(0.54)
    left = [(X(0.50), spine_top), (X(0.20), out_top), (X(0.20), out_bot), (X(0.50), spine_bot)]
    right = [(X(0.50), spine_top), (X(0.80), out_top), (X(0.80), out_bot), (X(0.50), spine_bot)]
    d.line(left + [left[0]], fill=GOLD2, width=lw, joint="curve")
    d.line(right + [right[0]], fill=GOLD2, width=lw, joint="curve")
    d.line([(X(0.50), spine_top), (X(0.50), spine_bot)], fill=GOLD2, width=max(2, lw // 2))
    for k in (1, 2):
        o = X(0.035) * k
        d.line([(X(0.50) - o * 0.15, spine_top + o), (X(0.205), out_top + o * 0.9)], fill=GOLD3, width=max(1, lw // 3))
        d.line([(X(0.50) + o * 0.15, spine_top + o), (X(0.795), out_top + o * 0.9)], fill=GOLD3, width=max(1, lw // 3))
    rosette(d, X(0.50), X(0.235), 0.048 * A, GOLD2, 8, max(2, lw // 2))
    return im

def icon(size, shrink=1.0):
    W = size * SS
    return artwork(W, bg=True, shrink=shrink).resize((size, size), Image.LANCZOS)

icon(512).save("icons/icon-512.png")
icon(192).save("icons/icon-192.png")
icon(180).save("icons/apple-touch-icon.png")
icon(512, shrink=0.72).save("icons/icon-maskable-512.png")      # inside the maskable safe zone

# adaptive layers (Android: 108dp canvas, 72dp safe zone)
W = 432 * SS
Image.new("RGB", (432, 432), GREEN).save("icons/icon-background-432.png")
fg = artwork(W, bg=False, shrink=0.72).resize((432, 432), Image.LANCZOS)
fg.save("icons/icon-foreground-432.png")
print("icons written")
