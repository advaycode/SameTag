"""A hood that has been pushed back, drawn rather than dropped: a soft bag lying behind the neck with its mouth
towards the front. Letting one fall in the solver gave crumpled or balloon-like hoods every time, so the shape
is designed here, cut to that shape (rest lengths are taken from it) and the solver only settles it."""
from __future__ import annotations

import numpy as np
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator, PchipInterpolator
from scipy.spatial import cKDTree

from mesher import arclen, edge_ids, length, resample, spline, vid

Y0 = -1.7                                      # the neck's axis
# angle from the front (deg): section from the opening's edge, over the roll, round the bottom, back to the neck seam
KEYS = {
    0: [(6.9, -5.2)],
    14: [(7.5, -2.4), (8.0, -3.4)],
    28: [(8.2, 0.1), (9.1, -1.2), (8.9, -3.2)],
    45: [(8.8, 1.9), (10.3, 1.5), (11.1, -0.5), (10.2, -2.4)],
    73: [(9.3, 3.5), (11.2, 3.8), (12.9, 2.3), (13.4, 0.0), (12.4, -1.4), (10.2, -1.2)],
    100: [(9.7, 4.4), (11.9, 4.8), (14.2, 3.2), (15.1, 0.0), (14.4, -2.3), (12.2, -2.0), (9.8, -0.6)],
    130: [(10.3, 4.9), (12.8, 5.2), (15.5, 3.2), (16.8, -0.8), (16.6, -4.6), (15.0, -5.4), (12.6, -2.0), (9.4, 0.3)],
    155: [(10.9, 5.2), (13.6, 5.4), (16.8, 2.8), (18.4, -2.6), (18.8, -9.0), (17.4, -11.6), (15.6, -8.0), (13.2, -1.6), (9.6, 0.8)],
    180: [(11.3, 5.4), (14.2, 5.6), (17.8, 2.8), (19.8, -4.0), (20.4, -13.0), (18.8, -18.0), (17.0, -14.6), (15.4, -6.0), (12.0, 0.4), (8.8, 1.2)],
}
NS = 81


def sections(neck, sg, roll=1.0, rise=0.0, tip=0.0, size=1.0):
    """-> angles, (angle, along, [r, z]) sections of equal steps, and the rim as a space curve"""
    phi, C = [], []
    a = np.degrees(np.arctan2(neck[:, 0], -(neck[:, 1] - Y0)))
    a[0], a[-1] = 0.0, 180.0
    rn, zn = np.hypot(neck[:, 0], neck[:, 1] - Y0), neck[:, 2]
    for p, pts in KEYS.items():
        e = np.array([np.interp(p, a, rn), np.interp(p, a, zn)])
        if p == 0:
            C.append(np.repeat(e[None], NS, 0)); phi.append(p); continue
        q = e + (np.array(pts, float) - e) * (1 + (size - 1) * min(p / 40, 1))
        s = np.sin(np.radians(p))
        w = np.linspace(1, 0, len(q) + 1)[:-1, None]
        up = np.clip(q[:, 1] + 3.0, 0, None) / 8.0                             # the top moves, what lies on the coat does not
        q[:, 1] += rise * up * np.interp(p, [0, 30, 100, 180], [0, 0.3, 0.8, 1.0]) + sg * tip * s * up * 0.6
        q[:, 0] += (roll - 1) * (q[:, 0] - q[0, 0]) + sg * tip * s * 0.5 * w[:, 0]
        c = spline(np.vstack([q, e]), 400)
        C.append(resample(c, NS - 1)); phi.append(p)
    phi = np.array(phi, float)
    f = PchipInterpolator(phi, np.stack(C), axis=0)
    ph = np.linspace(0, 180, 181)
    S = f(ph)
    rim = np.stack([S[:, 0, 0] * np.sin(np.radians(ph)), Y0 - S[:, 0, 0] * np.cos(np.radians(ph)), S[:, 0, 1]], 1)
    return ph, S, rim, np.interp(ph, a, np.arange(len(neck)))


def down(m, body, sg, face, bk, roll=1.0, rise=0.0, tip=0.0, size=1.0):
    """start positions for one half of the hood"""
    r = m.res
    n = "hoodR" if sg > 0 else "hoodL"
    ms = r["meshes"][n]
    uv = ms["uv"] * [sg, 1]
    nk = np.array(list(ms["edges"]["nF"]) + list(ms["edges"]["nK"]))
    nk = nk[np.argsort(uv[nk, 0])]
    nk = nk[np.r_[True, np.diff(uv[nk, 0]) > 1e-6]]
    N = body[vid(r, n, nk)] * [sg, 1, 1]
    ph, S, rim, at = sections(N, sg, roll, rise, tip, size)
    # the same family of lines on the flat piece: from the opening to the neck seam, the last one is the centre seam
    F = np.asarray(face, float)[::-1]; F = resample(F, 400)                    # corner -> crown
    sF = arclen(F) / length(F)
    s = arclen(rim) / length(rim)
    a = np.stack([np.interp(s, sF, F[:, k]) for k in range(2)], 1)
    b = np.stack([np.interp(at, np.arange(len(nk)), uv[nk, k]) for k in range(2)], 1)
    B = resample(np.asarray(bk, float)[::-1], NS - 1)                              # crown -> nape
    sig = np.linspace(0, 1, NS)
    bulge = B - (B[0] + (B[-1] - B[0]) * sig[:, None])
    beta = np.interp(ph, [0, 180], [0, 1]) ** 1.7
    Q = a[:, None] + (b - a)[:, None] * sig[None, :, None] + beta[:, None, None] * bulge[None]
    pr = np.radians(ph)[:, None]
    P3 = np.stack([S[..., 0] * np.sin(pr), Y0 - S[..., 0] * np.cos(pr), S[..., 1]], -1)
    q, p = Q[1:].reshape(-1, 2), P3[1:].reshape(-1, 3)
    X = LinearNDInterpolator(q, p)(uv)
    bad = ~np.isfinite(X[:, 0])
    if bad.any():
        X[bad] = NearestNDInterpolator(q, p)(uv[bad])
    X = X * [sg, 1, 1]
    X[nk] = body[vid(r, n, nk)]
    return X


def settle(m, names=("hoodR", "hoodL"), body=("back", "frontR", "frontL", "sleeveR", "sleeveL"), gap=0.6, it=30):
    """fair the drawn hood and keep it clear of the coat it lies on (works on m.X0, before draping)"""
    from scipy.sparse import coo_matrix, diags
    T = m.T
    pid = m.res["pid"]
    h = np.isin(pid, [m.names.index(k) for k in names])
    b = np.isin(pid, [m.names.index(k) for k in body])
    X = m.X0
    Tb = T[b]
    nrm = np.zeros_like(X)
    fn = np.cross(X[Tb[:, 1]] - X[Tb[:, 0]], X[Tb[:, 2]] - X[Tb[:, 0]])
    for k in range(3):
        np.add.at(nrm, Tb[:, k], fn)
    ib = np.unique(Tb); nrm = nrm[ib] / np.linalg.norm(nrm[ib], axis=1)[:, None]
    if ((X[ib] - X[ib].mean(0)) * nrm).sum(1).mean() < 0:
        nrm = -nrm
    tr = cKDTree(X[ib])
    Th = T[h]
    ih = np.unique(Th); free = ih[~np.isin(ih, ib)]
    e = np.unique(np.sort(np.vstack([Th[:, [0, 1]], Th[:, [1, 2]], Th[:, [2, 0]]]), 1), axis=0)
    n = len(X)
    A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
    rim = np.unique(np.concatenate([edge_ids(m.res, k, "face") for k in names]))
    A = diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
    lock = np.ones(n, bool); lock[free] = False; lock[rim] = True
    near = ~lock
    dn = cKDTree(X[ib[np.isin(ib, ih)]]).query(X)[0]
    for i in range(it):
        for w in (0.5, -0.52):
            D = A @ X - X
            X[near] += w * D[near]
        d, j = tr.query(X[free])
        g = ((X[free] - X[ib[j]]) * nrm[j]).sum(1)
        want = gap * np.clip(dn[free] / 3.0, 0, 1)
        push = np.clip(want - g, 0, 1.5) * (d < 6.0)
        X[free] += push[:, None] * nrm[j] * 0.7
    return X


def waves(M, seed, amp=0.22, lo=5.0, hi=13.0, n=16):
    """soft dents and swells in a hood's cloth, none at its seams (function for Dressed.lift)"""
    rng = np.random.default_rng(seed + 300)
    ed = cKDTree(np.vstack([resample(np.asarray(M[k], float), 300) for k in ("hood_back", "hood_neck")]))
    tab = {}

    def f(panel, p):
        if not panel.startswith("hood"):
            return np.zeros(len(p))
        if panel not in tab:
            a = rng.uniform(-0.6, 0.6, n) + np.pi / 2 * (rng.random(n) < 0.3); w = np.exp(rng.uniform(np.log(lo), np.log(hi), n))
            tab[panel] = (2 * np.pi / w * np.cos(a), 2 * np.pi / w * np.sin(a), rng.uniform(0, 6.28, n), np.sqrt(w / hi))
        kx, ky, ph, am = tab[panel]
        h = (np.sin(p[:, :1] * kx + p[:, 1:] * ky + ph) * am).sum(1) / np.sqrt(n / 2)
        d = ed.query(np.abs(p[:, :1]) * [1, 0] + p[:, 1:] * [0, 1])[0]
        rim = np.clip(np.abs(p[:, 0]) / 4.0, 0.35, 1)                 # the hem of the opening is firmer
        return amp * h * np.clip((d - 0.4) / 4.0, 0, 1) * rim
    return f
