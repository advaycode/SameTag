"""Teddy fleece coat: curly pile, elastic bindings, zipped pockets, a nylon chest pocket."""
from __future__ import annotations

import numpy as np
from matplotlib.path import Path
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

import trims
from dress import Dresser, smooth_line, in_front, seen, surface, tuck, vnormal
from pile import curls
from pucker import ripple
from quilt import LINING, SHELL, resample

OFF = np.array([37.0, 91.0])


def patch(look, piece, box, h=0.18, lift=0.42, swell=0.30, soft=3.0, round_=(1.0, 1.0, 0.0, 0.0), layer=SHELL, pucker=0.0):
    """a flat piece of cloth sewn on: box (x0,x1,y0,y1) on the pattern. round_: corner radii bottom-left, bottom-right,
    top-right, top-left. Returns V, T, cm, and the outline (n,3), normals"""
    x0, x1, y0, y1 = box
    nx, ny = int((x1 - x0) / h) + 1, int((y1 - y0) / h) + 1
    a, b = np.linspace(0, 1, nx), np.linspace(0, 1, ny)
    A, B = np.meshgrid(a, b)
    W, H = x1 - x0, y1 - y0
    # squeeze the rows near a rounded corner
    y = B * H
    left, right = np.zeros(ny), np.zeros(ny)
    for r, side, top in ((round_[0], 0, 0), (round_[1], 1, 0), (round_[2], 1, 1), (round_[3], 0, 1)):
        if r <= 0:
            continue
        q = (H - y[:, 0]) if top else y[:, 0]
        d = np.where(q < r, r - np.sqrt(np.maximum(r * r - (r - q) ** 2, 0)), 0)
        if side:
            right = np.maximum(right, d)
        else:
            left = np.maximum(left, d)
    X = x0 + left[:, None] + A * (W - left - right)[:, None]
    P, N = look(piece, np.stack([X.ravel(), (y0 + y).ravel()], 1), layer)
    P, N = P.reshape(ny, nx, 3), N.reshape(ny, nx, 3)
    P = np.stack([gaussian_filter(P[..., k], soft, mode="nearest") for k in range(3)], -1)
    N = trims.unit(np.stack([gaussian_filter(N[..., k], soft * 1.5, mode="nearest") for k in range(3)], -1))
    ex = np.minimum(X - X[:, :1], X[:, -1:] - X)
    ey = np.minimum(y, H - y)
    e = np.minimum(ex, ey)
    s = lift + swell * (1 - np.exp(-np.maximum(e - 0.35, 0) / 0.8)) * 1.0 - 0.10 * np.exp(-((e - 0.32) / 0.10) ** 2)
    if pucker:
        s = s + ripple(X, y, e, int(abs(x0) * 10), pucker)
    top = P + N * s[..., None]
    low = P + N * 0.05
    i = np.arange(ny * nx).reshape(ny, nx)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    ring = np.concatenate([i[0], i[1:, -1], i[-1, ::-1][1:], i[::-1, 0][1:-1]])
    V = np.vstack([top.reshape(-1, 3), low.reshape(-1, 3)[ring]])
    m, r2 = len(ring), nx * ny + np.arange(len(ring))
    k = np.arange(m)
    k2 = (k + 1) % m
    q = np.vstack([q, np.stack([ring[k], r2[k], r2[k2], ring[k2]], 1)])
    cm = np.concatenate([np.stack([X.ravel(), (y0 + y).ravel()], 1), np.stack([X.ravel(), (y0 + y).ravel()], 1)[ring]])
    if N.reshape(-1, 3)[:, 1].mean() < 0:                       # facing the camera: anticlockwise seen from the front
        pass
    f = np.cross(V[q[0, 1]] - V[q[0, 0]], V[q[0, 2]] - V[q[0, 0]])
    if f @ N.reshape(-1, 3)[0] < 0:
        q = q[:, ::-1]
    # stitch line a little inside the edge
    return V, q, cm[q], P, N, s, (X, y0 + y)


def dress(c, m, X, folder, colors, hung=True, name=None):
    col = dict(trim="#123f4a", seam="#4f8490", clump=0.46, per=40, height=0.52, fibre=0.021, chest=True)
    col.update(colors)
    d = Dresser(c, m, X, folder, col, name)
    col, sc, look = d.col, d.sc, d.look
    sc.mat("skin", "pile", col["shell"], seed=1, cull=True)
    sc.mat("inside", "pile", col["lining"], seed=2, cull=True)
    sc.mat("trim", "nylon", col["trim"], seed=5, rough=0.5, crinkle=0.4)
    sc.mat("bind", "knit", col["trim"], seed=6, pitch=0.16)
    V, T, C, pid = surface(m, X, SHELL, 1, 0.05, smooth=2)
    uv = (C - pid[:, None, None] * OFF).mean(1)
    # the zipped pocket: a strip of smooth nylon let into the pile
    pk = c.pocket_lines()["pk"] if c.pockets else None
    inpk = np.zeros(len(T), bool)
    if pk is not None:
        for s, sg in (("R", 1), ("L", -1)):
            t = pid == m.names.index("front" + s)
            inpk[t] = Path(pk * [sg, 1]).contains_points(uv[t])
    sc.mats["skin_near"] = {k: v for k, v in sc.mats["skin"].items() if k != "cull"}
    sc.mesh("skin", V, T, ["skin", "trim", "skin_near"], mi=np.where(inpk, 1, np.where(seen(V, T, m, X), 2, 0)), cm=C)
    d.grow(V)
    N = vnormal(V, T)
    Vl, Tl, Cl, pl = surface(m, X, LINING, 1, 0.03, smooth=2)
    Vl = tuck(Vl, Tl, V, T, where=in_front(m, pl))
    sc.mesh("inside", Vl, Tl, "inside", cm=Cl)
    lines = d.bindings()                                      # edges bound with elastic
    # ---- where the pile thins out: along bindings and the zip
    zp = [resample(X[m.edge_ids(n, "out")], 400) for n in m.names if n.startswith("zip")]
    te = cKDTree(np.vstack(lines))
    tz = cKDTree(np.vstack(zp))
    keep = lambda p: np.minimum(np.clip((te.query(p)[0] - 0.55) / 0.35, 0, 1), np.clip((tz.query(p)[0] - 0.12) / 0.30, 0, 1))
    bare = inpk.copy()
    # ---- chest pocket
    if col["chest"]:
        bx = (7.6, 15.2, -24.4, -15.2)
        t = pid == m.names.index("frontR")
        bare |= t & (uv[:, 0] > bx[0] + 0.1) & (uv[:, 0] < bx[1] - 0.1) & (uv[:, 1] > bx[2] + 0.1) & (uv[:, 1] < bx[3] - 0.1)
        Vp, Q, U, P0, N0, s0, _ = patch(look, "frontR", bx, round_=(1.0, 1.0, 0, 0))
        sc.mesh("chest", Vp, Q, "trim", cm=U)
        fb = (bx[0] - 0.12, bx[1] + 0.12, bx[3] - 3.1, bx[3] + 0.35)
        Vp, Q, U, P, N_, s, (XX, YY) = patch(look, "frontR", fb, lift=0.86, swell=0.12, round_=(1.2, 1.2, 0, 0), soft=4.0)
        sc.mesh("flap", Vp, Q, "trim", cm=U)
        sts = []
        for P_, M_, s_ in ((P0, N0, s0), (P, N_, s)):                     # sewn on with a row of stitches
            g, (ny, nx) = P_ + M_ * s_[..., None], s_.shape
            for idx in ((slice(2, ny - 2), 2), (slice(2, ny - 2), nx - 3), (2, slice(2, nx - 2)), (ny - 3, slice(2, nx - 2))):
                sts.append(trims.stitches(g[idx], M_[idx], step=0.30, gap=0.12, lift=0.03))
        sc.mat("thread", "thread", col["seam"])
        sc.curves("stitches", np.concatenate(sts), 0.022, "thread")
        sc.objs[-1]["taper"] = "both"
        # press stud
        i = np.unravel_index(np.argmin((XX - (fb[0] + fb[1]) / 2) ** 2 + (YY - (fb[2] + 0.95)) ** 2), XX.shape)
        o, n = P[i] + N_[i] * (s[i] + 0.02), N_[i]
        Vs, Ts = trims.superbox((0.52, 0.52, 0.17), 0.9, 40, 14)
        Vs = np.vstack([Vs])
        r = trims.unit(np.cross([0, 0, 1.0], n)); u = np.cross(n, r)
        sc.mat("stud", "metal", col["metal"], rough=0.32)
        sc.mesh("stud", *trims.stamp(Vs, Ts, o[None], r[None], u[None], n[None]), "stud")
    # ---- pile
    F, Q = curls(V, T[~bare], N, col["clump"], col["per"], col["height"], seed=c.seed, keep=keep)
    # the inside of the collar is fleece too
    t = pl == m.names.index("collar")
    F2, Q2 = curls(Vl, Tl[t], vnormal(Vl, Tl), col["clump"], col["per"], col["height"] * 0.9, seed=c.seed + 1, keep=keep)
    sc.mat("fibre", "fibre", col["shell"], tinted=True, through=0.35)
    sc.curves("pile", np.concatenate([F, F2]), col["fibre"], "fibre", tip=0.55, col=np.concatenate([Q, Q2]))
    # ---- pocket zips
    if pk is not None:
        a, b, u = c.pk["a"], c.pk["b"], c.pk["u"]
        for s, sg in (("R", 1), ("L", -1)):
            L = np.linspace(0.5, np.linalg.norm(b - a) - 0.5, 80)
            P, N_ = look("front" + s, (a + u * L[:, None]) * [sg, 1])
            P = smooth_line(P, 9) + N_ * 0.10
            P, N_ = P[::-1], trims.unit(smooth_line(N_, 9))[::-1]
            parts = [trims.zip_teeth(P, N_, q, pitch=0.24, size=(0.13, 0.06, 0.08)) for q in (1, -1)]
            sc.mesh("pteeth" + s, *trims.join_meshes(parts), "trim")
            p, up, out, right = trims.line_frame(P, N_, 0.4)
            right = right * (np.sign(right[:, 0].mean()) or 1)
            V_, T_ = trims.join_meshes([trims.slider(p[-2], up[-2], out[-2], right[-2], w=0.40), trims.pull_tab(p[-2], up[-2], out[-2], right[-2], L=1.9, w=0.28, swing=0.05 * sg)])
            sc.mats.setdefault("metal", dict(kind="metal", color=col["metal"], rough=0.3))
            sc.mesh("pslider" + s, V_, T_, "metal")
    d.zip()
    if hung:
        d.hanger()
    return d.done()
