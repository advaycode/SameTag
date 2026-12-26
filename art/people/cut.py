"""The two people, cut out of their portraits.

The portraits were made by an image model (see README.md): nobody in them exists. The wall behind them is
plain, so its colour is known everywhere, also behind the hair, and each edge can be split into how much of
it is person and how much is wall.
"""
from __future__ import annotations

import os

import cv2
import numpy as np
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
# px: pixels per cm. mid, base: where the middle and the back of the neck are, in pixels.
PEOPLE = {
    "volunteer": dict(px=15.8, mid=802, base=540, wrist=1482, hips=1500, crotch=1600),
    "visitor": dict(px=11.3, mid=567, base=463, wrist=1192, hips=1172, crotch=1330),
}


def load(who):
    return cv2.imread(os.path.join(HERE, who + ".jpg"))[..., ::-1].astype(np.float32) / 255


def spread(a, known, blur=2.0):
    """every pixel takes the colour of the nearest known one"""
    i = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    out = a[i[0], i[1]]
    return cv2.GaussianBlur(out, (0, 0), blur) if blur else out


def smooth_fill(a, known, k=8, rounds=600):
    """the wall as if nobody stood in front of it: known at the sides, and as smooth as it can be in between"""
    h, w = known.shape
    H, W = h // k, w // k
    m = cv2.resize(known.astype(np.float32), (W, H), interpolation=cv2.INTER_AREA)
    s = cv2.resize(a * known[..., None], (W, H), interpolation=cv2.INTER_AREA)
    ok = m > 0.6
    v = s / np.maximum(m, 1e-3)[..., None]
    v = np.where(ok[..., None], v, spread(v.astype(np.float32), ok, 0))
    v = np.where(ok[..., None], v, cv2.GaussianBlur(v, (0, 0), 12))
    for _ in range(rounds):
        b = cv2.blur(v, (3, 3), borderType=cv2.BORDER_REPLICATE)
        v = np.where(ok[..., None], v, b)
    v = cv2.GaussianBlur(v.astype(np.float32), (0, 0), 3, borderType=cv2.BORDER_REPLICATE)
    return cv2.resize(v, (w, h), interpolation=cv2.INTER_CUBIC)


def matte(a, fore, back, bcol=None, smooth=0.6):
    """how much of every pixel belongs to `fore`, and its own colour. Both are sure; what lies between is not."""
    F = spread(a, fore)
    B = spread(a, back) if bcol is None else bcol
    d = F - B
    t = ((a - B) * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-4)
    t = np.clip(t, 0, 1)
    t = np.where(fore, 1, np.where(back, 0, t)).astype(np.float32)
    if smooth:
        t = np.where(fore | back, t, cv2.GaussianBlur(t, (0, 0), smooth))
    c = np.where((t > 0.03)[..., None], (a - (1 - t[..., None]) * B) / np.maximum(t, 0.03)[..., None], F)
    # thin parts are too noisy to trust alone
    k = np.clip((t - 0.15) / 0.5, 0, 1)[..., None]
    return t, np.clip(c * k + F * (1 - k), 0, 1).astype(np.float32)


def biggest(m):
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    return lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))


def disc(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def is_wall(a, who):
    """first guess, pixel by pixel. A shadow makes the wall darker and leaves its tint."""
    g = cv2.GaussianBlur(a, (0, 0), 1.6)
    side = np.stack([a[:, 6:60].mean(1), a[:, -60:-6].mean(1)], 1)
    side = cv2.GaussianBlur(side, (1, 0), sigmaX=0.01, sigmaY=40, borderType=cv2.BORDER_REPLICATE)
    x = np.linspace(0, 1, a.shape[1])[None, :, None]
    guess = side[:, :1] * (1 - x) + side[:, 1:] * x
    light = g.mean(-1) / guess.mean(-1)
    if who == "visitor":                                   # a white shirt in front of a grey green wall: only the green tells them apart
        green = (3 * g[..., 1] - 2 * g[..., 0] - g[..., 2]) / g.mean(-1)
        return (green > 0.06) & (light > 0.38)
    chroma = lambda v: v - v.mean(-1, keepdims=True)
    tint = np.abs(chroma(g / np.maximum(light, 0.2)[..., None]) - chroma(guess)).max(-1)
    return (light > 0.62) & (light < 1.18) & (tint < 0.055)


def person(who):
    """(how much of every pixel is person, the person's own colour, the wall without anybody)"""
    a = load(who)
    h, w = a.shape[:2]
    wall = is_wall(a, who)
    body = biggest(cv2.morphologyEx((~wall).astype(np.uint8), cv2.MORPH_OPEN, disc(2)) > 0)
    # Gaps between an arm and the body are wall. Smaller holes are specks in the cloth.
    n, lab, st, _ = cv2.connectedComponentsWithStats((nd.binary_fill_holes(body) & ~body).astype(np.uint8), connectivity=4)
    for i in range(1, n):
        x, y, bw, bh, area = st[i]
        if area < 500 or bh < 60:
            body |= lab == i
    W = smooth_fill(a, cv2.erode((~body).astype(np.uint8), disc(int(w * 0.016))) > 0)
    fore = cv2.erode(body.astype(np.uint8), disc(int(w * 0.0035))) > 0
    back = cv2.erode((~body).astype(np.uint8), disc(int(w * 0.007))) > 0
    # In a narrow gap there is no sure wall: its middle has to do.
    back |= (nd.distance_transform_edt(~body) > 3) & cv2.erode(wall.astype(np.uint8), disc(2)).astype(bool)
    near = spread(a, back, 4)
    k = np.clip(nd.distance_transform_edt(~back) / (w * 0.012), 0, 1)[..., None]
    t, c = matte(a, fore, back, near * (1 - k) + W * k)
    return t, c, W


if __name__ == "__main__":
    import sys
    out = sys.argv[1]
    for who in PEOPLE:
        t, c, W = person(who)
        test = c * t[..., None] + (1 - t[..., None]) * np.array([0.86, 0.35, 0.55])
        cv2.imwrite(f"{out}/cut-{who}.png", (np.hstack([test, np.repeat(t[..., None], 3, 2), W])[..., ::-1] * 255).astype(np.uint8))
