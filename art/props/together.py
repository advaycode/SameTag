"""Hang the finished props together, using only the numbers in props.json, to check that they meet.

python together.py <out.png> [scale]        nothing the app loads, only a picture to look at
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pic import *
from finish import OUT

J = json.load(open(os.path.join(OUT, "props.json")))
S = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0


def prop(n):
    return Image.open(os.path.join(OUT, n)).convert("RGBA")


def paste(c, im, scale, at, point):
    """draw im at `scale` so that its `point` lands on `at`"""
    w, h = max(1, round(im.width * scale)), max(1, round(im.height * scale))
    s = im.resize((w, h), Image.LANCZOS)
    c.alpha_composite(s, (round(at[0] - point[0] * scale), round(at[1] - point[1] * scale)))


def strand(c, p, q, thick):
    """a length of yarn.webp from p to q"""
    y, j = prop("yarn.webp"), J["yarn.webp"]
    k = thick / j["thickness"]
    L = float(np.hypot(q[0] - p[0], q[1] - p[1]))
    piece = y.crop((0, 0, min(1024, int(L / k)), 24)).resize((round(L), max(1, round(24 * k))), Image.LANCZOS)
    big = Image.new("RGBA", (round(L) * 2 + 8, round(L) * 2 + 8))
    m = big.width / 2
    big.alpha_composite(piece, (round(m), round(m - piece.height / 2)))
    r = big.rotate(-np.degrees(np.arctan2(q[1] - p[1], q[0] - p[0])), Image.BICUBIC)
    x, y = round(p[0] - m), round(p[1] - m)
    ox, oy = max(0, -x), max(0, -y)
    c.alpha_composite(r.crop((ox, oy, r.width, r.height)), (max(x, 0), max(y, 0)))


W, H = round(900 * S), round(620 * S)
c = Image.new("RGBA", (W, H), tuple(int(v * 255) for v in hexrgb(BLUE)) + (255,))
# hangers go behind the rail where the hook passes over it, so: hangers first, then nothing over them here
ry = 70 * S
rk = 30 * S / 64                                          # the tube 30 px thick
r, e = prop("rail.webp"), prop("rail-end.webp")
end = J["rail-end.webp"]
join = end["joins"][0] * rk + 14 * S
paste(c, r, rk, (join, ry), (0, J["rail.webp"]["centre"]))
paste(c, e, rk, (join, ry), end["joins"])
top = ry - (J["rail.webp"]["centre"] - J["rail.webp"]["top"]) * rk
for n, x, w in (("hanger.webp", 270, 260), ("hanger-small.webp", 610, 174)):
    k = w * S / J[n]["size"][0]
    paste(c, prop(n), k, (x * S, top), J[n]["hook"])
    if n == "hanger-small.webp":
        for side, m in (("left", "mitten-l.webp"), ("right", "mitten-r.webp")):
            p = J[n]["shoulders"][side]
            a = (x * S + (p[0] - J[n]["hook"][0]) * k, top + (p[1] - J[n]["hook"][1]) * k)
            mk = 90 * S / J[m]["size"][1]
            b = (a[0] + (6 if side == "left" else -6) * S, a[1] + 150 * S)
            strand(c, a, b, J[m]["yarnThickness"] * mk * 1.15)
            paste(c, prop(m), mk, b, J[m]["yarn"])
# a tag: card, torn along the bottom
card = prop("card.webp").crop((0, 0, 600, 640)); torn = prop("torn-edge.webp").crop((0, 0, 600, 60))
k = 0.42 * S
paste(c, card, k, (120 * S, 260 * S), (0, 0)); paste(c, torn, k, (120 * S, 260 * S + round(640 * k)), (0, 0))
c.convert("RGB").save(sys.argv[1])
print(c.size)
