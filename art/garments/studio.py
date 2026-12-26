"""The set of the worn pictures: one camera, one wall, one window, one tailor's dummy, for every coat."""
from __future__ import annotations

import os

import cv2
import numpy as np

import dummy
import imageio_ as io
from dress import Paint, lathe, put, rod
from mesher import resample

HERE = os.path.dirname(os.path.abspath(__file__))
W, H, PPCM = 1500, 2000, 13.2              # picture size and pixels per cm
Z1 = 22.3                                  # height of the top edge above the collar base, cm
BOX = (-W / PPCM / 2, W / PPCM / 2, Z1 - H / PPCM, Z1)
WALL, WALL_Y, NECK = "#8FC0DC", 19.0, 7.0
LIGHT = dict(ambient=0.47, sky=(0.93, 0.97, 1.0), areas=[
    dict(name="window", loc=(-250, -305, 175), size=(190, 220), power=17000, aim=(0, 0, -42), color=(1.0, 0.985, 0.96)),
    dict(name="room", loc=(260, -260, 20), size=(260, 260), power=950, aim=(0, 0, -45), color=(1.0, 0.97, 0.93)),
])


def grid_tris(nz, nt):
    i = np.arange(nz * nt).reshape(nz, nt)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    return np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def torso_mesh(nt=720, nz=760):
    """linen skin; second result: (cm round from centre front, height) of every vertex"""
    zz = np.linspace(dummy.ZLO, NECK, 5000)
    p = dummy.surface(np.full_like(zz, np.pi / 2), zz)
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(p[:, 0]), np.diff(zz)))])
    z = np.interp(np.linspace(0, s[-1], nz), s, zz)
    # even spacing round the body
    t0 = np.linspace(-np.pi, np.pi, nt * 3 + 1)
    P, A = np.zeros((nz, nt + 1, 3)), np.zeros((nz, nt + 1))
    for k, zc in enumerate(z):
        q = dummy.surface(t0, np.full(len(t0), zc))
        a = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
        a -= np.interp(0, t0, a)
        u = np.linspace(a[0], a[-1], nt + 1)
        P[k] = np.stack([np.interp(u, a, q[:, j]) for j in range(3)], 1)
        A[k] = u
    # the lower edge turns in
    low = np.clip((z - dummy.ZLO) / 1.6, 0, 1)
    f = 1 - 0.05 * (1 - np.sqrt(np.clip(1 - (1 - low) ** 2, 0, 1)))
    P[..., 0] *= f[:, None]; P[..., 1] *= f[:, None]
    return P, A, z


def add_dummy(sc):
    P, A, z = torso_mesh()
    nz, nt = A.shape
    T = grid_tris(nz, nt)
    cm = np.stack([A, np.repeat(z[:, None], nt, 1)], -1).reshape(-1, 2)
    pa = Paint(np.array([[-52, dummy.ZLO], [52, NECK]]), pp=20)
    L = lambda pts: resample(np.array(pts, float), 400)
    from scipy.interpolate import PchipInterpolator
    zs = np.linspace(dummy.ZLO, 1.2, 300)
    pr = PchipInterpolator([-73, -60, -44, -30, -20, -10, -4.2], [8.6, 8.4, 6.6, 7.6, 8.8, 9.6, 10.6])
    pr2 = PchipInterpolator([-73, -60, -44, -30, -24], [17.6, 17.2, 14.4, 16.0, 17.2])
    pa.groove(np.stack([np.zeros(300), np.linspace(dummy.ZLO, NECK, 300)], 1), 0.075, 0.13, 0.16, 0.03)
    for sg in (1, -1):
        q = np.linspace(-73, -4.2, 300)
        pa.groove(np.stack([sg * pr(q), q], 1), 0.075, 0.13, 0.16, 0.03)
        q = np.linspace(-73, -24, 300)
        pa.groove(np.stack([sg * pr2(q), q], 1), 0.075, 0.13, 0.16, 0.03)
    pa.groove(L([[-50, 0.6], [50, 0.6]]), 0.10, 0.16, 0.20, 0.05)                # where the neck is set on
    # waist tape: a narrow cotton ribbon, as on every working form
    for zc in (-43.55, -44.45):
        pa.groove(L([[-50, zc], [50, zc]]), 0.03, 0.05, 0.20)
    band = np.abs(pa.Y + 44.0) < 0.43
    pa.rgb *= np.where(band, 0.80, 1.0)[..., None].astype(np.float32); pa.ht += np.where(band, 0.05, 0).astype(np.float32)
    pa.groove(L([[-50, -72.0], [50, -72.0]]), 0.03, 0.10, 0.10)
    sc.mat("linen", "linen", "#D9CDB6", tex=pa.tex(), seed=3)
    sc.mesh("dummy", P.reshape(-1, 3), T, "linen", cm=cm[T], tex=pa.uv(cm[T]))
    # neck cap: turned wood, tilted with the neck
    top = P[-1]
    c = top.mean(0)
    a, b = (top[:, 0].max() - top[:, 0].min()) / 2, (top[:, 1].max() - top[:, 1].min()) / 2
    prof = resample(np.array([(0.001, 1.75), (0.35, 1.70), (0.70, 1.48), (0.92, 1.10), (1.03, 0.62), (1.05, 0.30), (1.03, 0.05), (0.97, -0.05)]), 40)
    V, t = lathe(prof, 160)
    V = np.stack([V[:, 0] * a, V[:, 1] * b, V[:, 2]], 1)
    k = np.radians(11.0)                                       # leans forward with the neck
    V = np.stack([V[:, 0], V[:, 1] * np.cos(k) - V[:, 2] * np.sin(k), V[:, 1] * np.sin(k) * 0.0 + V[:, 2] * np.cos(k)], 1)
    sc.mat("capwood", "wood", "#9A6B43", grain=(1.2, 9.0, 9.0), rough=0.34)
    sc.mesh("neckcap", V + c, t, "capwood")
    # base plate, collar and pole
    bot = P[2]
    n = 200
    i = np.linspace(0, len(bot) - 2, n).astype(int)
    ring = bot[i] * [0.965, 0.965, 1]
    rr = [(ring * [1, 1, 0] + [0, 0, dummy.ZLO + 0.2]), (ring * [1, 1, 0] + [0, 0, dummy.ZLO - 0.75]), (ring * [0.985, 0.985, 0] + [0, 0, dummy.ZLO - 0.95])]
    V = np.vstack(rr + [np.array([[0, 0, dummy.ZLO - 0.95]])])
    ii = np.arange(3 * n).reshape(3, n); jj = np.roll(ii, -1, 1)
    q = np.stack([ii[:-1], jj[:-1], jj[1:], ii[1:]], -1).reshape(-1, 4)
    t = np.vstack([q[:, [0, 2, 1]], q[:, [0, 3, 2]], np.stack([ii[-1], np.full(n, 3 * n), jj[-1]], 1)])
    sc.mesh("base", V, t, "capwood", smooth=False)
    sc.mat("steel", "metal", "#C9CCD0", rough=0.26)
    V, t = lathe(resample(np.array([(0.01, -76.4), (1.9, -76.4), (2.1, -76.2), (2.15, -74.4), (3.4, -74.1), (3.5, -73.9)]), 40), 64)
    sc.mesh("polecollar", V, t, "steel")
    V, t = rod(np.stack([np.zeros(40), np.zeros(40), np.linspace(-73.5, -164, 40)], 1), 1.15, 48)
    sc.mesh("pole", V, t, "steel")
    return ["dummy", "neckcap", "base", "polecollar", "pole"]


def add_set(sc):
    sc.mat("wallpaint", "paint", WALL)
    sc.mat("floor", "paint", "#B7A58E")
    q = np.array([[0, 1, 2], [0, 2, 3]])
    sc.mesh("wall", np.array([[-260, WALL_Y, -165], [260, WALL_Y, -165], [260, WALL_Y, 190], [-260, WALL_Y, 190]]), q, "wallpaint", smooth=False)
    sc.mesh("floor", np.array([[-260, -420, -165], [260, -420, -165], [260, WALL_Y, -165], [-260, WALL_Y, -165]]), q, "floor", smooth=False)
    sc.extra = dict(center_z=-45.0, light=LIGHT)


def views(sc, out="worn", crops=()):
    sc.view("worn", BOX, PPCM, out + ".exr")
    for name, (x0, x1, z0, z1), pp in crops:
        sc.view(name, (x0, x1, z0, z1), pp, f"{out}_{name}.exr")


# ------------------------------------------------------------------ finishing
def lum(a):
    return a[..., :3] @ np.array([0.2126, 0.7152, 0.0722])


def curve(e, k=0.035):
    """a gentle photographic S in display values"""
    return e - k * np.sin(2 * np.pi * e) / 1.0 * (1 - 0.35 * e)


def wall_field(path):
    """smooth brightness of the empty wall, full picture size (1 = the reference tone at the edges)"""
    a = io.read_exr(path)[..., :3]
    a = cv2.GaussianBlur(a.astype(np.float32), (0, 0), 6)
    return cv2.resize(a, (W, H), interpolation=cv2.INTER_CUBIC).astype(np.float64)


def finish(exr, wall_exr, out, grain=0.8, keep=0.55, quality=90, seed=4, crop=None):
    """linear render -> finished jpg. The wall keeps some of its natural fall-off in the middle and
    is exactly WALL at the left and right edge, so the page can carry it on."""
    a = io.read_exr(exr)[..., :3]
    wf = wall_field(wall_exr)
    T = io.dec(np.array([int(WALL[i:i + 2], 16) for i in (1, 3, 5)]) / 255)
    x = np.abs((np.arange(W) + 0.5) / W - 0.5) * 2
    inner = np.clip((0.99 - x) / 0.42, 0, 1); inner = inner * inner * (3 - 2 * inner)     # 0 at the edges, 1 in the middle
    S = T / wf                                                                          # per channel: exactly flat
    ref = np.exp(np.log(lum(wf)).mean())
    nat = (lum(wf) / ref) ** (keep * inner[None])
    g = S * nat[..., None]
    lin = a * g
    e = curve(io.enc(io.tone(lin, 1.0, 0.86)))
    e *= (np.array([int(WALL[i:i + 2], 16) for i in (1, 3, 5)]) / 255) / curve(io.enc(io.tone(T, 1.0, 0.86)))
    fade = np.clip((0.995 - x) / 0.10, 0, 1); fade = (fade * fade * (3 - 2 * fade))[None, :, None]
    e = e * fade + (1 - fade) * np.array([int(WALL[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    rng = np.random.default_rng(seed)
    n = cv2.GaussianBlur(rng.standard_normal((H, W)).astype(np.float32), (0, 0), 0.6); n /= n.std()
    e = e + (n[..., None] * grain / 255) * fade * (0.55 + 0.9 * np.sqrt(np.clip(e * (1 - e), 0, 1)))
    im = (np.clip(e, 0, 1) * 255 + 0.5).astype(np.uint8)
    from PIL import Image
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray(im).save(out, quality=quality, subsampling=0, optimize=True)
    return im
