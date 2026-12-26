"""Thick white cotton card, uncoated, under light that rakes in from the upper left.

python card.py <workdir>
Works out the sheet as a height map (felt marks, tooth, single cotton fibres), lights that, and lets a
little light spread inside the paper the way it does in cotton. `sheet()` is also used by torn.py so the
torn strip is the same card. Repeats in both directions, so it can be tiled if a bigger sheet is wanted.
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pic import dec, enc, png, to8

MEAN = np.array([0xF7, 0xF6, 0xF2]) / 255
W, H = 1200, 1800
SS = 2                                            # worked out at twice the size


def blur(a, sx, sy=None):
    """gaussian blur that wraps round, by Fourier"""
    sy = sx if sy is None else sy
    f = np.fft.rfft2(a)
    ky = np.fft.fftfreq(a.shape[0])[:, None]
    kx = np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(f * np.exp(-2 * np.pi ** 2 * ((kx * sx) ** 2 + (ky * sy) ** 2)), a.shape)


def fibres(h, w, n, length, rng, width=1, curl=0.9, k=9):
    """n curved strands, each a soft ridge; strands crossing the border come back in on the other side"""
    a = np.zeros((h, w), np.float32)
    pad = int(length * 2.2) + 4
    big = np.zeros((h + 2 * pad, w + 2 * pad), np.float32)
    L = np.exp(rng.normal(np.log(length), 0.45, n)).clip(3, length * 2)
    th = rng.uniform(0, 2 * np.pi, n)
    # the sheet was made on a moving wire: fibres lean a little towards the long side
    th = th + 0.35 * np.sin(2 * th)
    c = rng.normal(0, curl, n)
    c2 = rng.normal(0, curl, n)
    x, y = rng.uniform(0, w, n) + pad, rng.uniform(0, h, n) + pad
    v = rng.uniform(0.3, 1.0, n)
    t = np.linspace(0, 1, k)
    layer = np.zeros_like(big)
    for i in range(n):
        ang = th[i] + c[i] * (t - 0.5) + c2[i] * (t - 0.5) ** 2 * 1.5
        dx, dy = np.cos(ang) * L[i] / (k - 1), np.sin(ang) * L[i] / (k - 1)
        p = np.stack([x[i] + np.cumsum(dx), y[i] + np.cumsum(dy)], 1)
        cv2.polylines(layer, [np.int32(p * 16)], False, float(v[i]), width, cv2.LINE_AA, 4)
        if i % 400 == 399 or i == n - 1:                      # later strands lie over earlier ones
            big = np.maximum(big * 0.97, 0) + layer
            layer[:] = 0
    a = big[pad:pad + h, pad:pad + w].copy()
    a[:pad] += big[h + pad:h + 2 * pad, pad:pad + w]
    a[-pad:] += big[:pad, pad:pad + w]
    a[:, :pad] += big[pad:pad + h, w + pad:w + 2 * pad]
    a[:, -pad:] += big[pad:pad + h, :pad]
    return a


def relief(w, h, seed=3):
    """height of the sheet in pixels of the working size"""
    rng = np.random.default_rng(seed)

    def band(s1, s2, sx=1.0, sy=1.0):
        z = rng.standard_normal((h, w))
        z = blur(z, s1 * sx, s1 * sy) - blur(z, s2 * sx, s2 * sy)
        return z / z.std()

    s = SS
    felt = band(6.5 * s, 15 * s, 1.0, 1.25)                  # the soft cushions left by the felt
    tooth = band(1.7 * s, 4.2 * s)
    grit = band(0.62 * s, 1.5 * s)
    long_ = fibres(h, w, int(w * h / 1500), 19 * s, rng, width=2)
    short = fibres(h, w, int(w * h / 260), 8 * s, rng, width=1)
    f = blur(long_, 0.75 * s) * 1.5 + blur(short, 0.55 * s)
    f = f - f.mean()
    f = f / f.std()
    f = np.tanh(f * 0.8) / 0.8
    # here and there one long cotton fibre lies on the surface where you can see it
    lone = blur(fibres(h, w, int(w * h / (62 * s) ** 2), 30 * s, rng, width=2, curl=1.5, k=13), 0.55 * s)
    z = 0.62 * felt + 0.40 * tooth + 0.115 * grit + 0.26 * f + 1.15 * lone
    # pits: places where the cushions press down harder
    z = z - 0.30 * np.clip(-tooth - 1.1, 0, None) ** 1.2
    return z * s


def light(z, strength=1.0, sun=(-0.80, 0.60)):
    """how much window light each spot catches, 1 = flat card (row 0 is the top of the picture)"""
    gx = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) / 2
    gy = -(np.roll(z, -1, 0) - np.roll(z, 1, 0)) / 2          # up is positive
    d = -(gx * sun[0] + gy * sun[1])                           # leaning towards the window
    d = d / d.std()
    d = np.where(d < 0, 1.12 * np.tanh(d / 2.6) * 2.6, np.tanh(d / 2.2) * 2.2)
    # hollows see less of the room
    amb = z - blur(z, 5 * SS)
    amb = np.clip(amb / amb.std(), -3, 2)
    v = 1 + strength * (0.0215 * d + 0.0060 * amb)
    return 0.62 * v + 0.38 * blur(v, 1.5 * SS)                 # light spreads a little inside cotton


def sheet(w=W, h=H, seed=3, strength=1.25):
    """linear RGB of the card at finished size, before the last rounding. WebP at quality 90 flattens a
    texture this faint by about a quarter, so it starts that much stronger"""
    z = relief(w * SS, h * SS, seed)
    v = light(z, strength)
    v = v.reshape(h, SS, w, SS).mean((1, 3))
    rng = np.random.default_rng(seed + 1)
    cloud = blur(rng.standard_normal((h, w)), 60)
    v = v * (1 + 0.0012 * cloud / cloud.std())
    v = v / v.mean()
    base = dec(MEAN)
    return base * v[..., None]


def finish(rgb, seed=9):
    # one brightness for all three colours: the sheet has no colour of its own to mottle when it is compressed
    s = enc(rgb)
    y = s.mean(2, keepdims=True)
    s = MEAN + (y - y.mean())
    d = np.random.default_rng(seed).uniform(-0.5, 0.5, s.shape[:2])[..., None]
    return to8(s, dither=d)


if __name__ == "__main__":
    out = sys.argv[1]
    a = finish(sheet())
    np.save(os.path.join(out, "card.npy"), a)
    print("mean", a.reshape(-1, 3).mean(0).round(2), "std", a.reshape(-1, 3).std(0).round(2), "range", a.min(), a.max())
