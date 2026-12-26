"""The tailor's dummy: one shape used twice, as a body for the cloth and as an object to render."""
from __future__ import annotations

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import cKDTree

# z, half width, front depth, back depth, centre y, squareness.  cm; z = 0 at the back neck point
S = np.array([
    [8.2, 5.35, 5.2, 4.7, -2.3, 2.0],
    [5.5, 5.40, 5.3, 4.8, -1.7, 2.0],
    [3.0, 5.60, 5.4, 4.9, -1.1, 2.0],
    [1.0, 5.90, 5.5, 4.9, -0.6, 2.0],
    [-0.4, 6.45, 5.8, 5.0, -0.3, 2.0],
    [-1.6, 8.40, 6.2, 5.4, -0.2, 2.05],
    [-3.0, 12.2, 6.9, 6.2, 0.0, 2.1],
    [-4.6, 16.4, 7.9, 7.3, 0.0, 2.15],
    [-6.3, 19.0, 9.0, 8.3, 0.0, 2.2],
    [-8.8, 20.3, 10.4, 9.5, 0.0, 2.3],
    [-12.0, 20.5, 11.7, 10.4, 0.0, 2.35],
    [-16.0, 19.7, 12.6, 10.9, 0.0, 2.35],
    [-20.0, 18.8, 13.0, 11.0, 0.0, 2.35],
    [-24.0, 18.1, 12.9, 10.7, 0.0, 2.35],
    [-30.0, 17.2, 12.1, 9.8, 0.0, 2.3],
    [-37.0, 16.0, 11.0, 8.8, 0.0, 2.3],
    [-44.0, 15.3, 10.3, 8.4, 0.0, 2.3],
    [-51.0, 15.9, 10.5, 9.4, 0.0, 2.3],
    [-58.0, 17.2, 11.1, 11.0, 0.0, 2.3],
    [-64.0, 17.9, 11.3, 11.9, 0.0, 2.35],
    [-69.0, 17.8, 11.0, 11.8, 0.0, 2.35],
    [-73.0, 17.3, 10.6, 11.3, 0.0, 2.35],
])[::-1]
ZLO, ZHI = -73.0, 8.2
_f = [PchipInterpolator(S[:, 0], S[:, k]) for k in range(1, 6)]


def surface(th, z):
    """th: 0 = centre front, pi/2 = image right side, pi = centre back"""
    a, f, b, c, n = (g(z) for g in _f)
    s, co = np.sin(th), np.cos(th)
    d = np.where(co >= 0, f, b)
    r = (np.abs(s / a) ** n + np.abs(co / d) ** n) ** (-1 / n)
    x, y = r * s, c - r * co
    # the arm plates: the sides are cut by a gently domed oval
    pl = 18.9 + 0.0055 * np.clip(z + 15, -30, 30) ** 2 * 0 + 0.55 * np.sqrt(np.clip(1 - ((z + 14) / 9.5) ** 2 - ((y + 0.3) / 7.0) ** 2, 0, 1))
    lim = np.where((z > -26) & (z < -2), pl, 1e3)
    x = np.sign(x) * np.minimum(np.abs(x), lim)
    return np.stack([x, y, z * np.ones_like(x)], -1)


def grid(nt=360, nz=420):
    """even arc spacing in z so the shoulders are well covered"""
    zz = np.linspace(ZLO, ZHI, 4000)
    p = surface(np.full_like(zz, np.pi / 2), zz)
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(p[:, 0]), np.diff(zz)))])
    z = np.interp(np.linspace(0, s[-1], nz), s, zz)
    th = np.linspace(-np.pi, np.pi, nt + 1)
    TH, Z = np.meshgrid(th, z)
    return TH, Z, surface(TH, Z)


ARM = {  # invisible arms that only fill the sleeves: shoulder, elbow, wrist and radii
    "pts": np.array([[19.1, 0.4, -9.6], [24.8, 1.4, -35.5], [25.9, -5.4, -56.5]]),
    "rad": np.array([5.1, 4.3, 3.6]),
}


PADS = [[12.5, 0.5, -4.5, 1.0, 20.9, 0.5, -5.9, 1.0, 1.6]]   # shoulder pads: tapered, wider than high


def _capsules(P, pts, rad):
    d = np.full(len(P), 1e9)
    for a, b, ra, rb in zip(pts[:-1], pts[1:], rad[:-1], rad[1:]):
        v = b - a
        t = np.clip(((P - a) @ v) / (v @ v), 0, 1)
        d = np.minimum(d, np.linalg.norm(P - a - t[:, None] * v, axis=1) - (ra * (1 - t) + rb * t))
    return d


def body_sdf(h=0.6, pad=5.0):
    """voxel distance field of the form, cm"""
    TH, Z, P = grid(300, 360)
    pts = P.reshape(-1, 3)
    rr = np.linspace(0, 1, 40)[1:-1]
    cap = []
    for zc in (ZLO, ZHI):
        e = surface(np.linspace(-np.pi, np.pi, 160), np.full(160, zc))
        c = e.mean(0)
        cap += [c + (e - c) * r for r in rr]
    pts = np.vstack([pts] + cap)
    lo = np.array([-26.0, -19.0, ZLO - pad]); hi = np.array([26.0, 18.0, ZHI + pad])
    n = np.ceil((hi - lo) / h).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[k] + h * np.arange(n[k]) for k in range(3)], indexing="ij"), -1).reshape(-1, 3)
    d, _ = cKDTree(pts).query(g, workers=-1)
    zc = np.clip(g[:, 2], ZLO, ZHI)
    a, f, b, c, m = (q(zc) for q in _f)
    y = g[:, 1] - c
    F = np.abs(g[:, 0] / a) ** m + np.abs(y / np.where(y < 0, f, b)) ** m - 1
    pl = 18.9 + 0.55 * np.sqrt(np.clip(1 - ((zc + 14) / 9.5) ** 2 - ((g[:, 1] + 0.3) / 7.0) ** 2, 0, 1))
    inside = (F < 0) & (g[:, 2] > ZLO) & (g[:, 2] < ZHI) & ~((zc > -26) & (zc < -2) & (np.abs(g[:, 0]) > pl))
    return np.where(inside, -d, d).reshape(n), lo, h


def arm_sdf(side, h=0.7, pts=None, rad=None):
    pts = (ARM["pts"] if pts is None else np.asarray(pts, float)) * [1 if side == "R" else -1, 1, 1]
    rad = ARM["rad"] if rad is None else np.asarray(rad, float)
    lo = pts.min(0) - rad.max() - 3; hi = pts.max(0) + rad.max() + 3
    n = np.ceil((hi - lo) / h).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[k] + h * np.arange(n[k]) for k in range(3)], indexing="ij"), -1).reshape(-1, 3)
    return _capsules(g, pts, rad).reshape(n), lo, h


def girth(z):
    p = surface(np.linspace(-np.pi, np.pi, 720), np.full(720, float(z)))
    return np.linalg.norm(np.diff(p, axis=0), axis=1).sum()


if __name__ == "__main__":
    import sys
    import preview
    TH, Z, P = grid(200, 240)
    nz, nt = TH.shape
    i = np.arange(nz * nt).reshape(nz, nt)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    T = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    preview.sheet(sys.argv[1], [(P.reshape(-1, 3), T, (0.75, 0.72, 0.66))], ppcm=8)
    for n, z in (("chest", -21), ("waist", -44), ("hip", -64), ("neck", 3)):
        print(n, round(girth(z), 1))
