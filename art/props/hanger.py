"""Two wooden coat hangers with steel swivel hooks: a grown-up's and a child's, from the same workshop.

python hanger.py <workdir> [big|small|both] [--draft]     then render hanger.json / hanger-small.json

The wood is cut out of one plank: growth rings and the small dark flecks of beech are worked out in
three dimensions and read off where the surface passes through them. Wear follows use: the varnish is
thin along the top of the shoulders where coats have slid, there is a little grime by the hook, and a
few dents and scratches.
"""
from __future__ import annotations

import json
import os
import sys

import cv2
import numpy as np
from scipy.interpolate import PchipInterpolator, CubicSpline
from scipy.ndimage import gaussian_filter, gaussian_filter1d

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

PP = 892 / 44.0                                   # pixels per cm in the finished pictures: 900 px wide with the clear border


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ shape
class Body:
    """outline seen from the front, thickness from the side"""

    def __init__(self, half, xs, top, bot, thick, end, power=2.7):
        self.half, self.end, self.p = half, end, power
        self.ft = CubicSpline(np.r_[-np.array(xs[:0:-1]), xs], np.r_[np.array(top[:0:-1]), top])
        self.fb = CubicSpline(np.r_[-np.array(xs[:0:-1]), xs], np.r_[np.array(bot[:0:-1]), bot])
        self.thick = PchipInterpolator(*thick)

    def slice(self, x):
        t, b = self.ft(x), self.fb(x)
        m, h = (t + b) / 2, (t - b) / 2
        e = np.clip((self.half - np.abs(x)) / self.end, 0, 1)
        k = np.sqrt(np.clip(1 - (1 - e) ** 2.3, 0, 1))              # rounded ends
        # the end is square to the arm, not to the ground: lean the closing slice
        return m, h * k, self.thick(np.abs(x)) / 2 * (0.25 + 0.75 * np.sqrt(np.clip(k, 0, 1)))

    def mesh(self, nx=1500, nv=112):
        s = np.linspace(-1, 1, nx)
        x = np.sign(s) * (1 - (1 - np.abs(s)) ** 1.0) * self.half
        # crowd slices at the ends, where the outline turns fastest
        x = self.half * np.sin(np.pi / 2 * (0.55 * s + 0.45 * s ** 3) / 1.0)
        m, h, d = self.slice(x)
        a = 2 * np.pi * np.arange(nv) / nv
        c, si = np.cos(a), np.sin(a)
        q = 2 / self.p
        Y = np.sign(si) * np.abs(si) ** q
        Z = np.sign(c) * np.abs(c) ** q
        V = np.stack([np.repeat(x[:, None], nv, 1), m[:, None] + h[:, None] * Y, d[:, None] * Z], -1).reshape(-1, 3)
        i, j = np.meshgrid(np.arange(nx - 1), np.arange(nv), indexing="ij")
        j2 = (j + 1) % nv
        F = np.stack([i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j2, i * nv + j2], -1).reshape(-1, 4)
        return V, F


def tube(path, r, nv=40):
    """round bar along a path; r may change along it"""
    from yarn import frames
    T, U, W = frames(path)
    n = len(path)
    r = np.broadcast_to(r, n)
    a = 2 * np.pi * np.arange(nv) / nv
    V = path[:, None] + r[:, None, None] * (U[:, None] * np.cos(a)[None, :, None] + W[:, None] * np.sin(a)[None, :, None])
    i, j = np.meshgrid(np.arange(n - 1), np.arange(nv), indexing="ij")
    j2 = (j + 1) % nv
    F = np.stack([i * nv + j, i * nv + j2, (i + 1) * nv + j2, (i + 1) * nv + j], -1).reshape(-1, 4)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    along = np.repeat(s, nv)
    round_ = np.tile(np.arange(nv) / nv, n)
    return V.reshape(-1, 3), F, along, round_


def lathe(prof, nv=96):
    """profile (radius, height) turned about the y axis"""
    prof = np.asarray(prof, float)
    a = 2 * np.pi * np.arange(nv) / nv
    V = np.stack([prof[:, 0][:, None] * np.sin(a), np.repeat(prof[:, 1][:, None], nv, 1), prof[:, 0][:, None] * np.cos(a)], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(len(prof) - 1), np.arange(nv), indexing="ij")
    j2 = (j + 1) % nv
    F = np.stack([i * nv + j, i * nv + j2, (i + 1) * nv + j2, (i + 1) * nv + j], -1).reshape(-1, 4)
    return V, F


def hook(r=2.15, stem=1.35, cy=5.05, wire=0.19, lean=0.0):
    """a question mark: up the middle, out to the right, over the rail, down on the left"""
    a0, a1 = np.radians(-52), np.radians(194)
    P1 = np.array([r * np.cos(a0), cy + r * np.sin(a0)])
    t1 = np.array([-np.sin(a0), np.cos(a0)])
    A = np.array([0.0, stem])
    k = 1.15
    u = np.linspace(0, 1, 60)[:, None]
    B1, B2 = A + [0, k], P1 - t1 * k * 0.95
    curve = (1 - u) ** 3 * A + 3 * (1 - u) ** 2 * u * B1 + 3 * (1 - u) * u ** 2 * B2 + u ** 3 * P1
    ang = np.linspace(a0, a1, 220)[1:]
    arc = np.c_[r * np.cos(ang), cy + r * np.sin(ang)]
    # the end flicks outwards a little
    p, d = arc[-1], np.array([-np.sin(a1), np.cos(a1)])
    nrm = np.array([np.cos(a1), np.sin(a1)])
    w = np.linspace(0, 1, 30)[1:, None]
    tail = p + d * 1.05 * w + nrm * 0.34 * w ** 2
    base = np.c_[np.zeros(20), np.linspace(-1.2, stem, 20, endpoint=False)]
    q = np.vstack([base, curve, arc, tail])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
    g = np.linspace(0, s[-1], 1400)
    q = np.c_[np.interp(g, s, q[:, 0]), np.interp(g, s, q[:, 1])]
    q = gaussian_filter1d(q, 11, axis=0, mode="nearest")
    path = np.c_[q, np.zeros(len(q))]
    left = g[-1] - g
    rad = np.full(len(g), wire)
    b = 0.255                                                    # a small ball at the end, so it cannot snag cloth
    rad = np.maximum(np.where(left < 1.72 * b, 0, rad), np.sqrt(np.clip(b * b - (left - b) ** 2, 1e-6, None)))
    rad = np.where(left < 0.5 * b, rad, gaussian_filter1d(rad, 2.0, mode="nearest"))
    top = path[np.argmax(path[:, 1])]
    return path, rad, np.array([top[0], top[1] - wire])


# ------------------------------------------------------------------ wood
def wood(body, box, pp, seed, tint=(1, 1, 1), wear=1.0):
    """colour, roughness and height of the front of the hanger, sampled on a flat grid"""
    rng = np.random.default_rng(seed)
    x0, x1, y0, y1 = box
    W, H = int((x1 - x0) * pp), int((y1 - y0) * pp)
    x = x0 + (np.arange(W) + 0.5) / pp
    y = y0 + (np.arange(H) + 0.5) / pp                      # row 0 at the bottom
    m, h, d = body.slice(np.clip(x, -body.half + 1e-3, body.half - 1e-3))
    Xg, Yg = np.meshgrid(x, y)
    t = np.clip(np.abs(Yg - m) / np.maximum(h, 1e-3), 0, 1)
    Zg = d * (1 - t ** body.p) ** (1 / body.p)
    inside = np.abs(Yg - m) <= h

    def band(sx, sy, amp=1.0, k=None):
        a = rng.standard_normal((H, W)).astype(np.float32)
        a = cv2.GaussianBlur(a, (0, 0), sigmaX=max(sx * pp, 0.4), sigmaY=max(sy * pp, 0.4), borderType=cv2.BORDER_REFLECT)
        return amp * a / a.std()

    # rings: the plank came from well out in the tree, its heart below and behind
    drift = 0.30 * band(7.0, 1.6) + 0.10 * band(2.2, 0.5) + 0.018 * band(1.2, 0.07)
    slope = rng.uniform(-0.010, 0.010)
    yy = Yg + slope * Xg + drift
    R = np.hypot(yy + 15.0 + rng.uniform(-1, 1), (Zg + 7.0 + rng.uniform(-1, 1)))
    ph = R / 0.42 + 0.35 * band(9.0, 2.5)
    f = ph - np.floor(ph)
    ring = smooth(f, 0.0, 0.80) * (1 - smooth(f, 0.90, 1.0))         # slow into the dark late wood, quick out of it
    streak = 0.6 * band(1.6, 0.020) + 0.4 * band(0.5, 0.012) + 0.5 * band(5.0, 0.10)
    broad = band(6.0, 0.9)
    # beech flecks: short dark dashes that follow the grain
    fl = np.zeros((H, W), np.float32)
    n = int((x1 - x0) * (y1 - y0) * 26)
    k = 4                                                              # sub-pixel precision
    cx, cy = rng.uniform(0, W, n), rng.uniform(0, H, n)
    ln = np.exp(rng.normal(np.log(0.17), 0.45, n)) * pp
    ang = slope + rng.normal(0, 0.03, n)
    val = rng.uniform(0.35, 1.0, n)
    for a, b, l, g, v in zip(cx, cy, ln, ang, val):
        p, q = (int((a - l / 2) * 16), int((b - l / 2 * g) * 16)), (int((a + l / 2) * 16), int((b + l / 2 * g) * 16))
        cv2.line(fl, p, q, float(v), max(1, int(round(0.022 * pp))), cv2.LINE_AA, 4)
    fl = cv2.GaussianBlur(fl, (0, 0), 0.010 * pp + 0.35)
    # colour, in linear light: pale beech under an amber varnish
    pale, dark = np.array([0.520, 0.268, 0.112]), np.array([0.262, 0.108, 0.037])
    mixv = np.clip(0.18 + 0.44 * ring + 0.120 * streak + 0.07 * broad, 0, 1.25)
    col = pale * (1 - mixv[..., None]) + dark * mixv[..., None]
    col = col * (1 - 0.52 * fl[..., None] * np.array([0.80, 1.0, 1.1]))
    # wear: thin varnish on the top of the shoulders, paler and drier
    top = m + h
    dtop = top - Yg
    rub = np.exp(-np.clip(dtop, 0, None) / 0.42) * smooth(np.abs(Xg), 3.5, 9.0) * np.clip(0.75 + 0.45 * band(1.1, 0.22), 0, 1.5) * wear
    rub = np.clip(rub, 0, 1)
    bare = np.array([0.62, 0.40, 0.225])
    col = col * (1 - 0.50 * rub[..., None]) + bare * (0.5 * rub[..., None]) * (0.86 + 0.14 * (1 - ring[..., None]))
    # handling: slightly darker where hands take it, by the hook, and along the lower edge
    hand = np.exp(-(Xg / 3.4) ** 2) * 0.17 + 0.10 * np.exp(-np.clip(Yg - (m - h), 0, None) / 0.35)
    hole = np.exp(-(Xg / 0.62) ** 2 - ((Yg - body.ft(0.0)) / 0.45) ** 2)
    col = col * (1 - np.clip(hand * (1 + 0.35 * band(1.4, 0.8)) + 0.42 * hole, 0, 0.7))[..., None]
    height = -0.0022 * ring + 0.0010 * streak - 0.0022 * fl
    rough = 0.46 + 0.05 * band(1.5, 0.6) + 0.22 * rub + 0.05 * fl
    # scratches and dents
    sc = np.zeros((H, W), np.float32)
    for _ in range(int(60 * wear * (x1 - x0) / 44)):
        a = rng.uniform(0, W); b = np.interp(a, np.arange(W), (m - y0) * pp) + rng.normal(0, 0.8) * pp
        l = np.exp(rng.normal(np.log(1.1), 0.6)) * pp
        g = rng.normal(0.0, 0.55)
        c1 = rng.normal(0, 0.05) * l
        t_ = np.linspace(0, 1, 14)
        px = a + l * t_ * np.cos(g) - c1 * np.sin(np.pi * t_) * np.sin(g)
        py = b + l * t_ * np.sin(g) + c1 * np.sin(np.pi * t_) * np.cos(g)
        cv2.polylines(sc, [np.int32(np.c_[px, py] * 16)], False, float(rng.uniform(0.25, 0.9)), 1, cv2.LINE_AA, 4)
    sc = cv2.GaussianBlur(sc, (0, 0), 0.7)
    dn = np.zeros((H, W), np.float32)
    for _ in range(int(16 * wear * (x1 - x0) / 44)):
        a = rng.uniform(-body.half * 0.92, body.half * 0.92)
        mm, hh, _d = body.slice(np.array([a]))
        b = mm[0] + hh[0] * rng.choice([rng.uniform(-0.8, 0.8), 0.93, -0.93])
        s1, s2 = rng.uniform(0.05, 0.16), rng.uniform(0.03, 0.08)
        g = rng.uniform(0, np.pi)
        u, v = (Xg - a) * np.cos(g) + (Yg - b) * np.sin(g), -(Xg - a) * np.sin(g) + (Yg - b) * np.cos(g)
        dn += np.exp(-(u / s1) ** 2 - (v / s2) ** 2).astype(np.float32) * rng.uniform(0.4, 1.0)
    col = col * (1 - 0.30 * np.clip(dn, 0, 1)[..., None]) * (1 + 0.60 * sc[..., None])
    height = height - 0.022 * dn - 0.0022 * sc
    rough = np.clip(rough + 0.10 * sc, 0.2, 0.85)
    col = np.clip(col * np.asarray(tint), 0.01, 0.9)
    return np.dstack([col, rough]).astype(np.float32), height.astype(np.float32), inside


# ------------------------------------------------------------------ both sizes
def big():
    xs = [0, 1.6, 3.2, 6.0, 9.5, 13.5, 17.5, 20.5, 22.0]
    top = [0.0, -0.06, -0.38, -1.42, -2.72, -4.22, -5.86, -7.22, -7.98]
    bot = [-3.95, -3.95, -4.00, -4.42, -5.32, -6.62, -8.10, -9.32, -9.98]
    return Body(22.0, xs, top, bot, ([0, 3, 10, 18, 22], [1.55, 1.50, 1.40, 1.55, 1.50]), 1.05)


def small():
    k = (592 / PP) / 44.0
    xs = [0, 1.3, 2.6, 4.6, 7.2, 10.0, 12.6, 22.0 * k]
    top = [0.0, -0.06, -0.34, -1.08, -2.05, -3.12, -4.24, -5.22]
    bot = [-3.25, -3.25, -3.30, -3.62, -4.28, -5.16, -6.16, -7.02]
    return Body(22.0 * k, xs, top, bot, ([0, 3, 8, 12, 15], [1.45, 1.40, 1.30, 1.40, 1.35]), 0.92)


def main():
    out = sys.argv[1]
    which = next((a for a in sys.argv[2:] if a in ("big", "small", "both")), "both")
    draft = "--draft" in sys.argv
    import room
    np.save(os.path.join(out, "room.npy"), room.room(fill=0.85))
    for name, body, seed, tint, hk in (("hanger", big(), 4, (1.0, 1.0, 1.0), {}),
                                       ("hanger-small", small(), 12, (1.05, 1.06, 1.08), {"r": 2.05, "stem": 1.15, "cy": 4.7})):
        if which != "both" and (which == "big") != (name == "hanger"):
            continue
        V, F = body.mesh()
        x0, x1 = -body.half - 0.3, body.half + 0.3
        y0, y1 = V[:, 1].min() - 0.3, V[:, 1].max() + 0.3
        tp = 40 if draft else 72
        A, h, _ = wood(body, (x0, x1, y0, y1), tp, seed, tint)
        np.savez(os.path.join(out, name + "-wood.npz"), color=A, height=h)
        uv = (V[:, :2] - [x0, y0]) / [x1 - x0, y1 - y0]
        np.savez(os.path.join(out, name + "-body.npz"), V=V, F=F, uv=uv[F.ravel()])
        path, rad, rest = hook(**hk)
        TV, TF, al, ro = tube(path, rad)
        np.savez(os.path.join(out, name + "-hook.npz"), V=TV, F=TF, a_along=al, a_round=ro)
        cup = [(0.0, 0.30), (0.20, 0.30), (0.25, 0.29), (0.34, 0.25), (0.42, 0.17), (0.47, 0.07), (0.49, -0.02), (0.49, -0.10), (0.45, -0.20)]
        cup = np.array(cup)
        s = np.linspace(0, len(cup) - 1, 60)
        cup = np.c_[np.interp(s, np.arange(len(cup)), cup[:, 0]), np.interp(s, np.arange(len(cup)), cup[:, 1])]
        LV, LF = lathe(cup)
        np.savez(os.path.join(out, name + "-cup.npz"), V=LV, F=LF, a_along=LV[:, 1] * 3, a_round=np.arctan2(LV[:, 0], LV[:, 2]) / 6.283)
        m = 0.4
        ytop = path[:, 1].max() + 0.19
        job = {"camera": {"x0": -body.half - m, "x1": body.half + m, "y0": y0 + 0.3 - m, "y1": ytop + m, "ppcm": PP * (2 if draft else 3)},
               "env": "room.npy", "spp": 48 if draft else 160, "denoise": False, "bounces": {"max": 6, "diffuse": 4, "glossy": 4, "transmission": 2},
               "materials": {"wood": {"kind": "wood", "tex": name + "-wood.npz"}, "steel": {"kind": "wire", "rough": 0.23},
                             "cup": {"kind": "wire", "rough": 0.30}},
               "objects": [{"type": "mesh", "name": "body", "file": name + "-body.npz", "material": "wood"},
                           {"type": "mesh", "name": "hook", "file": name + "-hook.npz", "material": "steel"},
                           {"type": "mesh", "name": "cup", "file": name + "-cup.npz", "material": "cup"}],
               "out": name + ".exr",
               "marks": {"hook": rest.tolist(), "left": [-body.half, float(body.ft(-body.half + 1.0))], "right": [body.half, float(body.ft(body.half - 1.0))]}}
        # shoulder tips: where the top edge starts to turn down
        for side, sg in (("left", -1), ("right", 1)):
            x = sg * (body.half - 0.55)
            mm, hh, _d = body.slice(np.array([x]))
            job["marks"][side] = [float(x), float(mm[0] + hh[0])]
        json.dump(job, open(os.path.join(out, name + ".json"), "w"), indent=1)
        print(name, "cm wide", round(2 * body.half, 1), "high", round(ytop - y0 - 0.3, 1), "texture", A.shape)


if __name__ == "__main__":
    main()
