"""Puts the people into the coats.

   python art/people/wear.py volunteer camel-overcoat ...     one picture per coat -> public/closet/worn/<coat>.jpg
   python art/people/wear.py visitor bare                     without a coat       -> public/closet/you/bare.jpg
   python art/people/wear.py volunteer olive-parka-wrong      in the wrong colour, for whoever practises checking
   python art/people/wear.py visitor camel-overcoat --alone   without the wall     -> public/closet/you/<coat>-alone.webp

From back to front: the wall with the shadow (rendered), the legs, the coat (rendered), the hands, the
head and the neck, and once more the part of the coat that lies in front of the neck. The portraits are
cut out in cut.py, the coats come from layers.py. The coat is never touched: what the picture shows is
the coat that was sewn in 3D, at its own size. Only "-wrong" dyes it, and that is what is wrong with it.
"""
from __future__ import annotations

import os
import sys

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "garments")]
import cut  # noqa: E402
import imageio_ as io  # noqa: E402
import studio  # noqa: E402

BUILD = os.path.join(HERE, "build")
PUB = os.path.abspath(os.path.join(HERE, "..", "..", "public", "closet"))
W, H, PP = 1500, 2000, 11.6                    # the picture, and its pixels per cm
TOP = 36.5                                     # cm; its upper edge above the back of the neck of the coat
LIFT = 2.5                                     # cm; a neck comes out of a collar higher than the dummy's shoulders were
LAYER = 13.2                                   # pixels per cm of the coats
BOXES = dict(wall=(-66.0, 66.0, -138.0, 42.0), front=(-17.0, 17.0, -52.0, 16.0))
WALLS = dict(volunteer="#8FC0DC", visitor="#A9CDB0")
LIGHT = dict(volunteer=1.13, visitor=1.04)     # how much brighter than in their portrait
FOLDER = dict(volunteer="worn", visitor="you")
HAND = 11.0                                    # cm of the hand that show below the cuff
NECK = {"long-black-puffer": 6.0}              # cm from the middle; what a wide open hood shows of it. Otherwise 7.2

WRONG = dict(turn=168.0, more=3.1, light=1.12)  # degrees round the colour wheel, how much more colour, how much lighter

X = (np.arange(W) + 0.5 - W / 2) / PP          # cm, to the right
Z = TOP - (np.arange(H) + 0.5) / PP            # cm, up
hexrgb = lambda c: np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)]) / 255
step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
soft = lambda a, cm: cv2.GaussianBlur(a.astype(np.float32), (0, 0), cm * PP)


def moved(a, right, down):
    """a layer, moved by so many cm"""
    return cv2.warpAffine(a, np.float32([[1, 0, right * PP], [0, 1, down * PP]]), (W, H), flags=cv2.INTER_LINEAR)


def place(a, pp, x0, z1, size=None):
    """a layer with `pp` pixels per cm whose left upper corner is at (x0, z1), brought into the picture"""
    k = PP / pp
    a = a.astype(np.float32)
    if k < 1:                                                   # nothing may shimmer when it gets smaller
        a = cv2.GaussianBlur(a, (0, 0), 0.42 * (1 / k - 1) ** 0.5)
    M = np.float32([[k, 0, (x0 * PP + W / 2) + 0.5 * k - 0.5], [0, k, (TOP - z1) * PP + 0.5 * k - 0.5]])
    return cv2.warpAffine(a, M, (W, H), flags=cv2.INTER_CUBIC if k < 3 else cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)


# ------------------------------------------------------------------ the wall and the coat
def develop(lin, wall):
    """linear render -> display values, the same curve as the pictures on the dummy"""
    T = io.dec(hexrgb(wall))
    return studio.curve(io.enc(io.tone(lin, 1.0, 0.86))) * (hexrgb(wall) / studio.curve(io.enc(io.tone(T, 1.0, 0.86))))


def gain(x, z, wall, keep=0.55):
    """what turns the light at (x, z) on the empty wall into the wall's own colour. Even at the edges, natural in the middle."""
    f = io.read_exr(f"{BUILD}/empty_nobody.exr")[..., :3]
    f = cv2.GaussianBlur(f.astype(np.float32), (0, 0), 6)
    b = BOXES["wall"]
    pp = f.shape[1] / (b[1] - b[0])
    u = ((x - b[0]) * pp - 0.5).astype(np.float32)
    v = ((b[3] - z) * pp - 0.5).astype(np.float32)
    f = cv2.remap(f, *np.meshgrid(u, v), interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float64)
    ref = np.exp(np.log(studio.lum(f)).mean())
    inner = step(0, 1, np.clip((0.99 - np.abs(x) / (W / PP / 2)) / 0.42, 0, 1))
    return io.dec(hexrgb(wall)) / f, (studio.lum(f) / ref) ** (keep * inner[None])


def wall_of(name, who):
    """the wall with a shadow on it, in linear light"""
    paint = WALLS[who]
    b = BOXES["wall"]
    n, s = (io.read_exr(f"{BUILD}/{f}.exr")[..., :3] for f in ("empty_nobody", name))
    r = (s / n).astype(np.float32)
    r = cv2.GaussianBlur(r, (0, 0), 1.4)
    r = place(r, r.shape[1] / (b[1] - b[0]), b[0], b[3])
    _, nat = gain(X, Z, paint)
    edge = np.clip((0.995 - np.abs(X) / (W / PP / 2)) / 0.16, 0, 1)
    edge = step(0, 1, edge)[None, :, None]
    lin = io.dec(hexrgb(paint)) * (nat[..., None] * r)
    e = develop(lin, paint)
    return io.dec(e * edge + (1 - edge) * hexrgb(paint)).astype(np.float32)


def coat_of(gid, layer, who):
    """(colour x cover, cover) of a coat layer in the picture, in linear light"""
    a = io.read_exr(f"{BUILD}/{gid}_{layer}.exr")
    h, w = a.shape[:2]
    if layer == "front":
        x0, _, _, z1 = BOXES["front"]
    else:
        x0, z1 = -39.0, 15.0
    x = x0 + (np.arange(w) + 0.5) / LAYER
    z = z1 - (np.arange(h) + 0.5) / LAYER
    S, nat = gain(x, z, WALLS["volunteer"])                     # one light for both of them: a coat has one colour
    t = np.clip(a[..., 3:4], 0, 1)
    c = a[..., :3] / np.maximum(t, 1e-3) * S * nat[..., None]
    c = io.dec(np.clip(develop(c, WALLS["volunteer"]), 0, 1))
    if layer == "front":                                        # it is the same coat as the one behind it, so its border may fade
        t = t * (step(0, 2.5, 17 - np.abs(x))[None, :, None] * step(0, 4, z + 52)[:, None, None])
    c = place(np.dstack([c * t, t]), LAYER, x0, z1)
    t = np.clip(c[..., 3], 0, 1)
    return np.clip(c[..., :3], 0, 1), t


def dyed(c, turn, more, light):
    """the same cloth in another colour, in linear light. What was grey stays grey."""
    yiq = np.array([[0.299, 0.587, 0.114], [0.596, -0.274, -0.322], [0.211, -0.523, 0.312]])
    a = np.deg2rad(turn)
    spin = np.array([[1, 0, 0], [0, np.cos(a) * more, -np.sin(a) * more], [0, np.sin(a) * more, np.cos(a) * more]])
    return np.clip(c @ (np.linalg.inv(yiq) @ spin @ yiq).T.astype(np.float32) * light, 0, 1)


# ------------------------------------------------------------------ the people
def figure(who):
    """(colour, cover, sure hands) in the picture, whole"""
    P = cut.PEOPLE[who]
    t, c, _ = cut.person(who)
    c = io.dec(c) * LIGHT[who]
    c = np.where(c > 0.8, 0.8 + 0.2 * (1 - np.exp(-(c - 0.8) / 0.2)), c)
    x0 = -P["mid"] / P["px"]
    z1 = P["base"] / P["px"] + LIFT
    q = place(np.dstack([c * t[..., None], t]), P["px"], x0, z1)
    return np.clip(q[..., :3], 0, 1), np.clip(q[..., 3], 0, 1)


def over(under, colour, cover):
    """colour is already multiplied with cover"""
    return colour + under * (1 - cover[..., None])


def finish(lin, out, wall, seed=4, grain=0.8):
    e = io.enc(lin)
    x = np.abs(X) / (W / PP / 2)
    fade = step(0, 1, np.clip((0.995 - x) / 0.10, 0, 1))[None, :, None]
    e = e * fade + (1 - fade) * hexrgb(wall)
    n = cv2.GaussianBlur(np.random.default_rng(seed).standard_normal((H, W)).astype(np.float32), (0, 0), 0.6)
    e = e + (n / n.std())[..., None] * grain / 255 * fade * (0.55 + 0.9 * np.sqrt(np.clip(e * (1 - e), 0, 1)))
    im = (np.clip(e, 0, 1) * 255 + 0.5).astype(np.uint8)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray(im).save(out, quality=90, subsampling=0, optimize=True)
    return im


def cuff(t, side):
    """(x of the middle, z of the edge for every column) of the sleeve on that side"""
    s = -1 if side == "left" else 1
    cols = np.where((s * X > 25.5) & (s * X < 34))[0]
    edge = []
    for i in cols:
        r = np.where((t[:, i] > 0.5) & (Z < -45) & (Z > -80))[0]
        if len(r) > 20:
            edge.append((X[i], Z[r[-1]]))
    e = np.array(edge)
    low = np.median(e[:, 1])
    e = e[np.abs(e[:, 1] - low) < 2.0]
    outer = s * np.max(s * e[:, 0])
    line = np.poly1d(np.polyfit(e[:, 0], e[:, 1], 2 if len(e) > 25 else 1))
    lo, hi = sorted((e[:, 0].min(), e[:, 0].max()))
    # Past what can be seen of it, it goes on level: a curve would run away.
    ends = lambda v: line(np.clip(v, lo + 0.4, hi - 0.4))
    return outer - s * 5.3, ends(X)


def hands(who):
    """each hand by itself: (colour x cover, cover, x of its middle, z of the finger tips), at the picture's size"""
    P = cut.PEOPLE[who]
    a = cut.load(who)
    t, _, _ = cut.person(who)
    g = cv2.GaussianBlur(a, (0, 0), 1.2)
    skin = (g[..., 0] - g[..., 2]) / (g.mean(-1) + 0.03)
    y = P["wrist"] - int(2.5 * P["px"])
    m = (skin > (0.34 if who == "visitor" else 0.12)) & (t > 0.5)
    m[:y] = False
    out = []
    n, lab, st, mid = cv2.connectedComponentsWithStats(cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, cut.disc(3)), connectivity=8)
    two = sorted(sorted(range(1, n), key=lambda i: -st[i, cv2.CC_STAT_AREA])[:2], key=lambda i: mid[i][0])
    for i in two:
        b = lab == i
        # Small holes are shadows on the skin. A large one is the room between the thumb and the fingers.
        _, holes, size, _ = cv2.connectedComponentsWithStats((cut.nd.binary_fill_holes(b) & ~b).astype(np.uint8), connectivity=4)
        gap = (holes > 0) & (size[holes, cv2.CC_STAT_AREA] >= 90)
        b = b | ((holes > 0) & ~gap)
        fore = cv2.erode(b.astype(np.uint8), cut.disc(3)) > 0
        back = (cv2.erode((~b).astype(np.uint8), cut.disc(4)) > 0) | (cv2.erode(gap.astype(np.uint8), cut.disc(1)) > 0)
        al, c = cut.matte(a, fore, back)
        al[:y] = 0
        c = io.dec(c) * LIGHT[who]
        q = place(np.dstack([c * al[..., None], al]), P["px"], -P["mid"] / P["px"], P["base"] / P["px"] + LIFT)
        q = np.clip(q, 0, 1)
        r = np.where(q[..., 3].max(1) > 0.5)[0]
        k = np.where(q[..., 3][r[0] + 20:r[-1]].max(0) > 0.5)[0]
        out.append((q[..., :3], q[..., 3], float(X[k].mean()), float(Z[r[-1]])))
    return out


def legs(who):
    """from the hips down to the lower edge of the picture: (colour x cover, cover)"""
    p = os.path.join(BUILD, f"legs-{who}.npz")
    q = np.load(p)["q"].astype(np.float32)
    return q[..., :3], q[..., 3]


def dressed(who, gid, wall, dye=None):
    """the person in the coat, in front of whatever `wall` makes, in linear light"""
    c, t = figure(who)
    lc, lt = legs(who)
    if gid == "bare":
        lin = wall("empty_somebody")
        lin = over(lin, lc, lt)
        # Below the hands the trousers are those with the even edges.
        tips = min(tip for _, _, _, tip in hands(who))
        k = step(tips - 2.5, tips - 0.5, Z)[:, None]
        lin = over(lin, c * k[..., None], t * k)
    else:
        kc, kt = coat_of(gid, "whole", who)
        fc, ft = coat_of(gid, "front", who)
        if dye:
            kc, fc = dyed(kc, **dye), dyed(fc, **dye)
        lin = wall(f"{gid}_wall")
        # legs, in the shadow of the hem
        hem = np.array([Z[r[-1]] if len(r := np.where(kt[:, i] > 0.5)[0]) else 99.0 for i in range(W)])
        hem = np.where(hem > 50, np.median(hem[np.abs(X) < 15]), hem)
        hem = cv2.GaussianBlur(np.where(np.abs(X) < 24, hem, np.median(hem[np.abs(X) < 15]))[None].astype(np.float32), (0, 0), 6)[0]
        under = hem[None] - Z[:, None]
        shade = 1 - 0.62 * (1 - step(1.0, 9.0, under))
        lin = over(lin, lc * shade[..., None], lt)
        lin = over(lin, kc, kt)
        # hands: over the coat, under the cuff
        for side, (hc, ht, hx, tip) in zip(("left", "right"), hands(who)):
            mx, edge = cuff(kt, side)
            low = float(np.median(edge[np.abs(X - mx) < 4]))
            dx, dz = mx - hx, (low - HAND) - tip
            hc, ht = moved(hc, dx, -dz), moved(ht, dx, -dz)
            below = edge[None] - Z[:, None]
            show = np.clip(below * PP + 0.5, 0, 1)
            shade = 1 - 0.55 * (1 - step(0.2, 2.8, below))
            cast = soft(moved((ht * show).astype(np.float32), 1.1, 0.9), 0.8) * 0.42
            lin = lin * (1 - cast * (1 - ht * show))[..., None]
            lin = over(lin, hc * (show * shade)[..., None], ht * show)
        # the head and the neck: below the jaw only what the collar leaves open
        show = np.ones((H, W), np.float32)
        hi = NECK.get(gid, 7.2)
        lo, most = -hi, hi if gid in NECK else 99.0
        for j in np.where(Z < 3.6)[0]:
            r = ft[j]
            mid = np.where((np.abs(X) < 1.5 + 0.02 * abs(Z[j])) & (r < 0.5))[0]
            if len(mid):
                a = b = mid[len(mid) // 2]
                while a > 0 and r[a] < 0.5: a -= 1
                while b < W - 1 and r[b] < 0.5: b += 1
                if X[b] - X[a] < 26:
                    lo, hi = max(X[a] - 0.3, -most), min(X[b] + 0.3, most)
            elif Z[j] < -3:
                lo = hi = 0
            show[j] = np.clip((X - lo) * PP, 0, 1) * np.clip((hi - X) * PP, 0, 1)
        shadow = np.clip(soft(moved(ft, 1.3, 1.1), 0.75) * 0.52 + soft(ft, 1.1) * 0.34, 0, 0.8)
        shadow *= step(9, 1, Z)[:, None]
        lin = over(lin, c * (show * (1 - shadow))[..., None], t * show)
        lin = over(lin, fc, ft)
    return lin


def said(out):
    print("wrote", os.path.relpath(out, os.path.join(HERE, "..", "..")), os.path.getsize(out) // 1024, "kB")


def wear(who, gid, out=None, dye=None):
    paint = WALLS[who]
    lin = dressed(who, gid, lambda name: wall_of(name, who), dye)
    out = out or f"{PUB}/{FOLDER[who]}/{gid}.jpg"
    im = finish(lin, out, paint, seed=4 if who == "volunteer" else 9)
    said(out)
    return im


def alone(who, gid, high=1100):
    """
    Only the person, to stand in front of any wall, such as the one of the website. Once in front of black and
    once in front of white: what differs is how much of the wall one sees there. The file is cut to what is in it;
    how many pixels a centimetre has, and where the middle and the top of the head are, is printed for the page.
    """
    black, white = (dressed(who, gid, lambda name, v=v: np.full((H, W, 3), v, np.float32)) for v in (0.0, 1.0))
    t = np.clip(1 - (white - black).mean(-1), 0, 1)
    t = np.where(t < 0.012, 0, t)
    c = np.clip(black / np.maximum(t, 1e-3)[..., None], 0, 1)
    rows, cols = np.where(t.max(1) > 0.02)[0], np.where(t.max(0) > 0.02)[0]
    top, left, right = rows[0], cols[0], cols[-1] + 1
    rgba = np.dstack([io.enc(c), t])[top:, left:right]
    k = high / rgba.shape[0]
    rgba[..., :3] *= rgba[..., 3:4]                             # what is not there must not bleed into the edge
    small = cv2.resize(rgba.astype(np.float32), (round(rgba.shape[1] * k), high), interpolation=cv2.INTER_AREA)
    small[..., :3] /= np.maximum(small[..., 3:4], 1e-3)
    out = f"{PUB}/{FOLDER[who]}/{gid}-alone.webp"
    Image.fromarray((np.clip(small, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, quality=86, method=6, alpha_quality=92)
    said(out)
    print(f"{small.shape[1]} x {high}, {PP * k:.3f} pixels per cm, its middle at {(W / 2 - left) * k:.1f}")


if __name__ == "__main__":
    for g in sys.argv[2:]:
        if g == "--alone":
            continue
        if "--alone" in sys.argv:
            alone(sys.argv[1], g)
            continue
        wrong = g.endswith("-wrong")
        wear(sys.argv[1], g.removesuffix("-wrong"), f"{PUB}/{FOLDER[sys.argv[1]]}/{g}.jpg", WRONG if wrong else None)
