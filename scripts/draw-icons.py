"""Draw the Tailor Waves mark to PNG/ICO from the same paths and colours as src/brand/mark.ts.

usage: python3 -I scripts/draw-icons.py src/brand/mark.ts public
Needs numpy and Pillow. Redraw whenever the mark changes; the files are what browsers show in the tab.
"""
import math, re, sys
import numpy as np
from PIL import Image, ImageDraw

src = open(sys.argv[1]).read()
out = sys.argv[2]

def const(name):
    return re.search(rf'const {name} = "([^"]+)"', src).group(1)

BRAND = dict(re.findall(r'(\w+): "(#[0-9A-Fa-f]{6})"', re.search(r"BRAND = \{([^}]*)\}", src).group(1)))
rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float64)

def subpaths(d):
    """'M x y L x y ... (Z)' with several M's -> list of point lists (64-unit space)."""
    out = []
    for part in re.split(r"(?=M)", d.strip()):
        nums = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", part)]
        if nums:
            out.append(list(zip(nums[0::2], nums[1::2])))
    return out

def render(size, full_bleed=False):
    simple = size < 40  # FULL_MARK_MIN
    ss = 8 if size <= 256 else 4
    S = size * ss
    k = S / 64.0
    # Pixel centres in the 64-unit space.
    v, u = np.mgrid[0:S, 0:S].astype(np.float64)
    u = (u + 0.5) / k
    v = (v + 0.5) / k
    # Twill: 2.2-unit cell, 1-unit weave stripe, pattern rotated -38deg (user = R(-38) * pattern).
    a = math.radians(38)
    px = u * math.cos(a) - v * math.sin(a)
    twill = np.where((np.mod(px, 2.2) < 1.0)[..., None], rgb(BRAND["tealWeave"]), rgb(BRAND["teal"]))
    # Linen: sand with weave rows (0.55) and columns (0.35) every 1.6 units.
    sand = np.broadcast_to(rgb(BRAND["sand"]), (S, S, 3)).copy()
    weave = rgb(BRAND["sandWeave"])
    row = (np.mod(v, 1.6) < 0.45)[..., None]
    sand = np.where(row, sand * 0.45 + weave * 0.55, sand)
    col = (np.mod(u, 1.6) < 0.45)[..., None]
    sand = np.where(col, sand * 0.65 + weave * 0.35, sand)

    seam = subpaths(const("SEAM_SIMPLE" if simple else "SEAM"))[0]
    def poly_mask(points, dy=0.0):
        m = Image.new("L", (S, S), 0)
        ImageDraw.Draw(m).polygon([(x * k, (y + dy) * k) for x, y in points], fill=255)
        return np.asarray(m, dtype=np.float64)[..., None] / 255.0

    img = twill
    shadow = poly_mask(seam, 1.2) * 0.3
    img = img * (1 - shadow)
    sm = poly_mask(seam)
    img = img * (1 - sm) + sand * sm

    if not simple:
        for name, colour in (("STITCH_BELOW", BRAND["teal"]), ("STITCH_ABOVE", BRAND["thread"])):
            m = Image.new("L", (S, S), 0)
            d = ImageDraw.Draw(m)
            w = max(1, round(0.9 * k))
            for pts in subpaths(const(name)):
                d.line([(x * k, y * k) for x, y in pts], fill=255, width=w, joint="curve")
            mm = np.asarray(m, dtype=np.float64)[..., None] / 255.0
            img = img * (1 - mm) + rgb(colour) * mm

    alpha = Image.new("L", (S, S), 0)
    if full_bleed:
        alpha.paste(255, (0, 0, S, S))
    else:
        ImageDraw.Draw(alpha).rounded_rectangle((0, 0, S - 1, S - 1), radius=14 * k, fill=255)
    big = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")
    big.putalpha(alpha)
    return big.resize((size, size), Image.Resampling.LANCZOS if ss == 4 else Image.Resampling.BOX)

for n in (32, 192, 512):
    render(n).save(f"{out}/tw-icon-{n}.png", optimize=True)
ico = [render(n) for n in (16, 32, 48)]
ico[2].save(f"{out}/tw-favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=ico[:2])
# Home-screen icon: full-bleed, iOS rounds it.
render(180, full_bleed=True).convert("RGB").save(f"{out}/tw-apple-icon.png", optimize=True)
print("ok")
