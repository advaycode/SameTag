"""The same coats off the dummy: on a beech hanger with a steel hook, cut out, about 1000 px tall."""
from __future__ import annotations

import os

import cv2
import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator

import imageio_ as io
import studio
from dress import lathe, rod
from mesher import resample, spline

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, "build")
PUB = os.path.abspath(os.path.join(HERE, "..", "..", "public", "closet"))
TALL = 1000                                 # picture height, px
OVER = 1.5                                  # rendered this much larger, then reduced
ZC = 0.9                                    # top of the wood in the middle, cm above the collar base
HOOK = np.array([(0, 0), (0, 1.0), (0, 1.9), (0.35, 2.7), (1.2, 3.4), (1.95, 4.2), (2.15, 5.2), (1.86, 6.28), (1.08, 7.06), (0, 7.35),
                 (-1.08, 7.06), (-1.86, 6.28), (-2.15, 5.2), (-2.13, 4.4), (-2.05, 3.75)])
ROD = 0.21


def add_hanger(sc, kid=1.0):
    """kid: size of the child's unit; a small coat is drawn 1/kid larger, so its hook is too"""
    k = 1 / kid
    half = 21.6 if kid == 1 else 14.4 * k
    xs = np.array([0, 2.2, 4.5, 7.0, 10.0, 14.0, 18.0, 21.6]) * half / 21.6
    top = ZC + np.array([0, -0.10, -0.75, -1.80, -3.05, -4.75, -6.45, -8.1]) * (1.0 if kid == 1 else 0.96)
    bot = ZC + np.array([-3.85, -3.85, -4.05, -4.75, -5.95, -7.75, -9.05, -10.2]) * (1.0 if kid == 1 else 0.96)
    sym = lambda v: np.r_[v[:0:-1], v]
    ft, fb = CubicSpline(np.r_[-xs[:0:-1], xs], sym(top)), CubicSpline(np.r_[-xs[:0:-1], xs], sym(bot))
    th = PchipInterpolator(xs, np.array([1.75, 1.75, 1.7, 1.7, 1.8, 2.3, 3.0, 3.4]))
    nx, nv = 420, 72
    s = np.linspace(-1, 1, nx); x = half * np.sin(np.pi / 2 * s)
    e = np.clip((half - np.abs(x)) / 1.6, 0, 1); q = np.sqrt(np.clip(1 - (1 - e) ** 2.3, 0, 1))
    m, h, t = (ft(x) + fb(x)) / 2, (ft(x) - fb(x)) / 2 * q, th(np.abs(x)) / 2 * (0.25 + 0.75 * np.sqrt(q))
    a = 2 * np.pi * np.arange(nv) / nv
    c, si = np.cos(a), np.sin(a); p = 2 / 2.7
    Z, Y = np.sign(si) * np.abs(si) ** p, np.sign(c) * np.abs(c) ** p
    V = np.stack([np.repeat(x[:, None], nv, 1), 0.3 - t[:, None] * Y, m[:, None] + h[:, None] * Z], -1).reshape(-1, 3)
    i = np.arange(nx * nv).reshape(nx, nv); j = np.roll(i, -1, 1)
    f = np.stack([i[:-1], j[:-1], j[1:], i[1:]], -1).reshape(-1, 4)
    T = np.vstack([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
    if np.cross(V[T[0, 1]] - V[T[0, 0]], V[T[0, 2]] - V[T[0, 0]]) @ (V[T[0]].mean(0) - [V[T[0]].mean(0)[0], 0.3, m[0]]) < 0:
        T = T[:, ::-1]
    sc.mat("beech", "wood", "#B4855A", grain=(0.55, 9.0, 9.0), rough=0.40, coat=0.3, figure=2.4)
    sc.mesh("hanger", V, T, "beech")
    sc.mat("hooksteel", "metal", "#D2D4D6", rough=0.17)
    P = spline(HOOK * k, 260)
    V, T = rod(np.stack([P[:, 0], np.full(len(P), 0.3), P[:, 1] + ZC], 1), ROD * k, 24)
    sc.mesh("hook", V, T, "hooksteel")
    b = P[-1]
    V, T = lathe(resample(np.array([(0.001, 0.29), (0.15, 0.25), (0.25, 0.14), (0.29, 0), (0.25, -0.14), (0.15, -0.25), (0.001, -0.29)]), 30), 28)
    sc.mesh("hookball", V * k + [b[0], 0.3, b[1] + ZC - 0.12 * k], T, "hooksteel")
    V, T = lathe(resample(np.array([(0.001, 0.42), (0.26, 0.42), (0.40, 0.30), (0.46, 0.10), (0.48, -0.10)]), 30), 36)
    sc.mesh("nut", V * k + [0, 0.3, ZC], T, "hooksteel")
    return ["hanger", "hook", "hookball", "nut"]


def scene(gid):
    import coats
    import wardrobe
    from sceneio import Scene
    a = np.load(os.path.join(BUILD, gid, "drape.npz"))
    m = coats.SPECS[gid](float(a["h"]), "dummy")
    if len(a["X"]) != m.res["n"]:
        raise SystemExit(f"{gid}: the pattern changed since it was draped, run the drape step again")
    m.on = "hanger"                           # nothing to clear, and the inside is on view
    kid = coats.KID if gid in coats.CHILDREN else 1.0
    sc = Scene("hung", os.path.join(BUILD, gid))
    studio.add_set(sc)
    add_hanger(sc, kid)
    d = wardrobe.dress(gid, sc, m, a["X"])
    V = np.vstack([sc.arr[o["v"]] for o in sc.objs if o["name"] not in ("wall", "floor") and "v" in o])
    top = ZC + (HOOK[:, 1].max() + ROD) / kid
    x0, x1 = V[:, 0].min() - 0.8, V[:, 0].max() + 0.8
    z0, z1 = V[:, 2].min() - 0.8, max(top, V[:, 2].max()) + 0.6
    pp = TALL / (z1 - z0)
    sc.view("hung", (x0, x1, z0, z1), pp * OVER, "hung.exr", unseen=["wall", "floor"])
    sc.view("neck", (-16, 16, -26, z1), 20, "hung_neck.exr", unseen=["wall", "floor"])
    cuff = {}
    for s in "RL":
        from mesher import edge_ids
        cuff[s] = a["X"][edge_ids(m.res, "sleeve" + s, "hem")].mean(0)
    px = lambda x, z: [round(float((x - x0) * pp), 1), round(float((z1 - z) * pp), 1)]
    hook = px(0, ZC + (HOOK[:, 1].max() - ROD) / kid)
    sc.extra["hung"] = dict(ppcm=round(pp / kid, 3), hook=hook, cuffL=px(cuff["L"][0], cuff["L"][2]), cuffR=px(cuff["R"][0], cuff["R"][2]))
    print(sc.save(), {k: v for k, v in sc.extra["hung"].items()})
    return d


def cutout(exr, wall, out, quality=88, grain=0.6):
    """linear render with alpha -> tone as in the worn pictures -> clean cut-out"""
    a = io.read_exr(exr).astype(np.float64)
    w = io.read_exr(wall)[..., :3]
    h, wd = w.shape[:2]
    T = io.dec(np.array([int(studio.WALL[i:i + 2], 16) for i in (1, 3, 5)]) / 255)
    gain = T / w[h // 2 - 6:h // 2 + 6, wd // 2 - 6:wd // 2 + 6].mean((0, 1))
    H, W = int(round(a.shape[0] / OVER)), int(round(a.shape[1] / OVER))
    a = cv2.resize(a.astype(np.float32), (W, H), interpolation=cv2.INTER_AREA).astype(np.float64)      # premultiplied
    al = np.clip(a[..., 3], 0, 1)
    rgb = a[..., :3] / np.maximum(al, 1e-4)[..., None]
    # colour under the soft edge comes from the solid cloth beside it, so no halo can show
    solid = (al > 0.98).astype(np.float32)
    fill, wt = np.zeros_like(rgb), np.zeros(al.shape)
    for s in (0.8, 1.6, 4, 12, 40):
        b = cv2.GaussianBlur((rgb * solid[..., None]).astype(np.float32), (0, 0), s); q = cv2.GaussianBlur(solid, (0, 0), s)
        new = (wt == 0) & (q > 0.02)
        fill[new] = (b / np.maximum(q, 1e-6)[..., None])[new]; wt[new] = 1
    fill[wt == 0] = rgb[al > 0.98].mean(0)
    k = np.clip((al - 0.55) / 0.43, 0, 1)[..., None]
    rgb = rgb * k + fill * (1 - k)
    e = studio.curve(io.enc(io.tone(rgb * gain, 1.0, 0.86)))
    rng = np.random.default_rng(5)
    g = cv2.GaussianBlur(rng.standard_normal(al.shape).astype(np.float32), (0, 0), 0.6)
    e = np.clip(e + (g / g.std() * grain / 255)[..., None], 0, 1)
    al = np.where(al < 0.012, 0, np.where(al > 0.985, 1, al))
    im = np.dstack([e, al])
    from PIL import Image
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray((im * 255 + 0.5).astype(np.uint8), "RGBA").save(out, "WEBP", quality=quality, method=6, alpha_quality=100, exact=False)
    return (im * 255 + 0.5).astype(np.uint8)
