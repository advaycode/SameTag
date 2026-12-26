"""How each tailored coat is finished: cloth, seams, stitching, pockets, buttons."""
from __future__ import annotations

import numpy as np
from scipy.spatial import cKDTree

import solid
from dress import (Dressed, Paint, add_button, fbm, flat_mesh, join_meshes, lathe, offset, patch, put, rod, rounded)
from forms import mirror, smooth
from mesher import arclen, bez, join, length, line, resample


def tuck(d, under, over, zone, gap=0.42, soft=14):
    """push a hidden layer behind the layer that covers it, so nothing pokes through.
    zone(xyz) limits it; everything is measured along the line of sight."""
    from scipy.sparse import coo_matrix
    V, T = d.V, d.T
    pid = d.pid
    U = np.unique(T[np.isin(pid, [d.names.index(n) for n in under])])
    To = T[np.isin(pid, [d.names.index(n) for n in over])]
    mv = np.zeros(len(V))
    U = U[zone(V[U])]
    if not len(U):
        return
    lo = V[U][:, [0, 2]].min(0) - 1; hi = V[U][:, [0, 2]].max(0) + 1
    pp = 14.0
    W, H = (np.ceil((hi - lo) * pp)).astype(int) + 1
    deep = np.full((H, W), -1e9)                     # farthest surface of the covering layer at each point
    a = V[To]
    sel = (a[:, :, 0].max(1) > lo[0]) & (a[:, :, 0].min(1) < hi[0]) & (a[:, :, 2].max(1) > lo[1]) & (a[:, :, 2].min(1) < hi[1])
    for t in a[sel]:
        p = (t[:, [0, 2]] - lo) * pp
        x0, y0 = np.maximum(np.floor(p.min(0)).astype(int), 0); x1, y1 = np.ceil(p.max(0)).astype(int)
        x1, y1 = min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        det = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (p[1, 1] - p[0, 1])
        if abs(det) < 1e-9:
            continue
        u = ((gx - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (gy - p[0, 1])) / det
        v = ((p[1, 0] - p[0, 0]) * (gy - p[0, 1]) - (gx - p[0, 0]) * (p[1, 1] - p[0, 1])) / det
        ok = (u >= -0.02) & (v >= -0.02) & (u + v <= 1.02)
        y = t[0, 1] * (1 - u - v) + t[1, 1] * u + t[2, 1] * v
        k = deep[y0:y1 + 1, x0:x1 + 1]
        k[ok] = np.maximum(k[ok], y[ok])
    q = np.round((V[U][:, [0, 2]] - lo) * pp).astype(int)
    need = deep[q[:, 1], q[:, 0]] + gap - V[U][:, 1]
    mv[U] = np.where(need > -5, np.maximum(need, 0), 0)
    mv0 = mv.copy()
    n = len(V)
    e = np.vstack([T[:, [1, 2]], T[:, [2, 0]], T[:, [0, 1]]])
    ok = np.isin(np.tile(pid, 3), [d.names.index(k) for k in under]); e = e[ok]
    A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr(); A.data[:] = 1
    g = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
    for _ in range(soft):
        mv = np.maximum((A @ mv) / g, mv0)
    d.V = V.copy(); d.V[:, 1] += mv
    refresh(d)
    return mv.max()


_PHI = {}


def clear_body(d, gap=0.10, over=(), extra=0.42, zone=5.0, arms=True):
    """nothing of the dummy may show through: push the cloth out to its own thickness above the form.
    over: names of panels that lie on another layer, and get room for it within `zone` cm of the front line"""
    import dummy
    from scipy.ndimage import map_coordinates
    from scipy.sparse import coo_matrix
    if not _PHI:
        _PHI["b"] = dummy.body_sdf()
    phi, lo, h = _PHI["b"]
    val = lambda P: map_coordinates(phi, ((P - lo) / h).T, order=1, mode="nearest")
    n = len(d.V)
    need = np.full(n, d.thick / 2 + gap)
    for k in over:
        v = np.unique(d.T[d.pid == d.names.index(k)])
        need[v] += extra * (np.abs(d.V[v, 0]) < zone)
    T = d.T
    e = np.vstack([T[:, [1, 2]], T[:, [2, 0]], T[:, [0, 1]]])
    A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr(); A.data[:] = 1
    g = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
    V = d.V.copy()
    worst = 0.0
    for _ in range(3):
        lack = np.maximum(need - val(V), 0)
        worst = max(worst, float(lack.max()))
        if lack.max() < 0.01:
            break
        G = np.stack([val(V + np.eye(3)[a] * 0.4) - val(V - np.eye(3)[a] * 0.4) for a in range(3)], 1)
        G /= np.linalg.norm(G, axis=1)[:, None] + 1e-9
        mv = lack.copy()
        for _ in range(10):
            mv = np.maximum((A @ mv) / g, lack)
        V += G * mv[:, None] * (val(V) < 3.0)[:, None]
    d.V = V
    refresh(d)
    return worst


def press_collar(m, X, gap=0.50, rounds=4):
    """iron the leaf of the collar down on to the shoulders and the back, one cloth thickness above them"""
    from mesher import panel_ids
    from scipy.sparse import coo_matrix
    X = X.copy()
    M, r = m.meta, m.res
    ids = panel_ids(r, "collar")
    uv = r["meshes"]["collar"]["uv"]
    share = M["ridge"](uv[:, 0])
    f = np.clip((uv[:, 1] / M["wid"] - share) / (1 - share), 0, 1)
    ramp = smooth(0.08, 0.55, f)
    T = m.T
    pick = []
    for n in ("back", "frontR", "frontL"):
        s = m.tri_of(n)
        if n != "back" and "B" in M:
            q = r["rest"].mean(1) * ([1, 1] if n == "frontR" else [-1, 1])
            s = s & (((q - M["B"]) @ M["n"]) > 1.5)
        pick.append(T[s])
    F = np.vstack(pick)
    F = F[X[F].mean(1)[:, 2] > -26]
    Nb = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]); Nb /= np.linalg.norm(Nb, axis=1)[:, None] + 1e-12
    Tc = T[m.tri_of("collar")]
    e = np.vstack([Tc[:, [1, 2]], Tc[:, [2, 0]], Tc[:, [0, 1]]]); N = len(X)
    A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (N, N)).tocsr(); A.data[:] = 1
    A = A[ids][:, ids]; g = np.asarray(A.sum(1)).ravel()[:, None]
    w = np.random.default_rng(0).dirichlet([1, 1, 1], 8)
    B = np.vstack([np.einsum("a,kab->kb", q, X[F]) for q in w]); NB = np.tile(Nb, (len(w), 1))
    tr = cKDTree(B)
    keep = np.where(f > 0.04, 1.0, 0.0)[:, None]
    for it in range(rounds):
        P = X[ids]
        dist, j = tr.query(P, k=16)
        nn = NB[j].mean(1); nn /= np.linalg.norm(nn, axis=1)[:, None]
        sd = ((P[:, None] - B[j]) * NB[j]).sum(-1).mean(1)
        need = gap - sd                                   # > 0: too close, < 0: too far
        mv = nn * np.where(need > 0, need, need * ramp)[:, None] * keep
        for _ in range(10 if it < rounds - 1 else 3):
            mv = (0.5 * mv + 0.5 * (A @ mv) / g) * keep
        X[ids] = P + mv
    return X


class Folds:
    """Folds that wearing leaves in a coat, laid on as shallow ridges: each one a line on the pattern,
    high in the middle, dying out at its ends, with a softer and a steeper side."""

    def __init__(self, seed=1):
        self.f = {}
        self.rng = np.random.default_rng(seed)

    def add(self, panel, pts, amp, width, ends=(0.5, 0.5), skew=0.25, wob=0.35):
        c = resample(np.asarray(pts, float) if len(pts) > 2 else line(pts[0], pts[1]), 60)
        t = np.linspace(0, 1, len(c))
        k = self.rng.uniform(0, 6.28, 2)
        nrm = offset(c, 1.0) - c
        c = c + nrm * (wob * np.sin(2.2 * np.pi * t + k[0]) * np.sin(np.pi * t))[:, None]
        a, b = ends
        env = smooth(0, max(a, 1e-3), t) * (1 - smooth(1 - max(b, 1e-3), 1, t))
        self.f.setdefault(panel, []).append((c, nrm, env * amp, width * (0.85 + 0.3 * self.rng.random()), skew))
        return self

    def __call__(self, panel, p):
        h = np.zeros(len(p))
        for c, nrm, env, w, skew in self.f.get(panel, []):
            lo, hi = c.min(0) - 4 * w, c.max(0) + 4 * w
            s = np.nonzero((p[:, 0] > lo[0]) & (p[:, 0] < hi[0]) & (p[:, 1] > lo[1]) & (p[:, 1] < hi[1]))[0]
            if not len(s):
                continue
            d, j = cKDTree(c).query(p[s], k=3)
            wt = 1 / (d + 1e-3); wt /= wt.sum(1)[:, None]
            sd = np.einsum("kj,kj->k", np.einsum("ka,kaj->kj", wt, p[s][:, None] - c[j]), np.einsum("ka,kaj->kj", wt, nrm[j]))
            dd = np.abs(sd) * 0 + d[:, 0]
            q = dd / (w * np.where(sd > 0, 1 + skew, 1 - skew))
            prof = np.exp(-q ** 2) - 0.42 * np.exp(-((q - 1.75) / 0.95) ** 2)
            h[s] += (env[j] * wt).sum(1) * prof
        return h


def uneven(seed, amp=0.16, lo=9.0, hi=24.0, n=14, panels=("front", "back", "sleeve"), top=-12.0):
    """no cloth hangs perfectly smooth: a few broad, shallow waves in random directions"""
    rng = np.random.default_rng(seed + 100)
    tab = {}

    def f(panel, p):
        if not panel.startswith(panels):
            return np.zeros(len(p))
        if panel not in tab:
            a = rng.uniform(0, np.pi, n); w = np.exp(rng.uniform(np.log(lo), np.log(hi), n))
            tab[panel] = (2 * np.pi / w * np.cos(a) * 1.25, 2 * np.pi / w * np.sin(a) * 0.55, rng.uniform(0, 6.28, n), np.sqrt(w / hi))
        kx, ky, ph, am = tab[panel]
        h = (np.sin(p[:, :1] * kx + p[:, 1:] * ky + ph) * am).sum(1) / np.sqrt(n / 2)
        if not panel.startswith("sleeve"):                      # cloth lies flat where it rests on the shoulders
            h = h * (0.15 + 0.85 * smooth(top, top - 20, p[:, 1]))
        return amp * h
    return f


def worn_folds(M, seed=1, k=1.0, body=1.0):
    """elbow creases, drag at the armholes, a slight pull at the button, soft waves at the hem"""
    F = Folds(seed)
    rng = F.rng
    b, cap, SL, hem = M["b"], M["cap"], M["SL"], M["hem_w"]
    ve = -cap - 0.33 * (SL - cap)
    for s, fs in (("R", -1), ("L", 1)):
        w = 0.5 * (b + hem)
        n = "sleeve" + s
        j = lambda a: rng.uniform(-a, a)
        ka, ve_ = k * rng.uniform(0.75, 1.2), ve + j(1.6)
        # creases fan out from the hollow of the elbow
        for a0, dv0, dv1, am, wd, l in ((0.92, 5.2, 9.5, 0.34, 1.25, 0.95), (0.95, 1.8, 3.6, 0.46, 1.15, 1.15), (0.96, -1.4, -2.2, 0.50, 1.15, 1.10),
                                        (0.94, -4.6, -8.0, 0.38, 1.25, 1.0), (0.80, 9.5, 16.0, 0.26, 1.6, 0.9)):
            p0 = np.array([fs * w * a0, ve_ + dv0 + j(0.9)]); p1 = np.array([fs * w * (a0 - l * rng.uniform(0.75, 1.15)) + j(1.0), ve_ + dv1 + j(1.6)])
            m_ = 0.5 * (p0 + p1) + [0, 0.8 + j(0.5)]
            F.add(n, bez(p0, m_, m_, p1, 60), am * ka * rng.uniform(0.55, 1.25), wd, (0.25, 0.6))
        # the head of the sleeve pulls from the shoulder down to the underarm
        F.add(n, bez([fs * b * 0.28, -4.5], [fs * b * 0.42, -11], [fs * b * 0.66, -17], [fs * b * 0.86, -21.5], 60), 0.24 * k, 1.9, (0.45, 0.4))
        F.add(n, bez([fs * b * 0.05, -9.0], [fs * b * 0.16, -17], [fs * b * 0.42, -25], [fs * b * 0.78, -30], 60), 0.20 * k, 2.2, (0.5, 0.4))
        F.add(n, bez([fs * hem * 0.75, -SL + 9.5], [fs * hem * 0.3, -SL + 8.4], [fs * hem * 0.0, -SL + 9.5], [-fs * hem * 0.3, -SL + 12], 60), 0.20 * k, 1.5, (0.3, 0.6))
    for s, sg in (("R", 1), ("L", -1)):
        n = "front" + s
        f = lambda q: np.asarray(q, float) * [sg, 1]
        F.add(n, f(bez([18.6, -21.0], [16.6, -25], [15.2, -31], [15.6, -38], 60)), 0.24 * k * body, 2.0, (0.4, 0.55))      # below the armhole
        y = M["buttons"][0]
        F.add(n, f(bez([2.2, y - 0.5], [7, y + 2.0], [12, y + 5.5], [17, y + 10.5], 60)), 0.16 * k * body, 2.3, (0.25, 0.6))
        F.add(n, f(bez([2.2, y - 1.5], [6, y - 4.0], [10, y - 8.0], [14, y - 13], 60)), 0.13 * k * body, 2.6, (0.25, 0.6))
        L = M["L"]
        x = 13.5 + 2.5 * rng.random()
        k_ = k * body * np.clip((L - 55) / 45, 0.35, 1.0)                # short coats barely flute
        y0 = -max(0.66 * L, L - 36.0); ys = lambda t: y0 + (-L - 2 - y0) * t
        F.add(n, f(bez([x - 2.5, ys(0)], [x - 1.5, ys(0.35)], [x, ys(0.7)], [x + 1.0, ys(1)], 60)), 0.85 * k_, 4.0, (0.75, 0.001), 0.1)
        F.add(n, f(bez([x - 9, ys(0.28)], [x - 9, ys(0.5)], [x - 8.6, ys(0.75)], [x - 8.2, ys(1)], 60)), -0.5 * k_, 3.4, (0.8, 0.001), 0.1)
    return F


def refresh(d):
    d.N = solid.vnormal(d.V, d.T)
    t = d.thick
    d.surf = solid.Surface(d.V + d.N * t / 2, d.T, d.C, d.pid, d.names, d.N)
    d.back = solid.Surface(d.V - d.N * t / 2, d.T, d.C, d.pid, d.names, -d.N)


# ------------------------------------------------------------------ cloth patterns, painted in pattern cm
def lin(c):
    c = np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def plain(pa, panel, shift):
    pass


SLEEVE_DROP = 7.75          # a sleeve hangs from the shoulder point: this much lower than the same height on the body


def _soft(x, a, b, w):
    """1 between a and b (cm), with an edge w wide"""
    return np.clip((x - a) / w + 0.5, 0, 1) * np.clip((b - x) / w + 0.5, 0, 1)


def melange(pa, seed, amp=0.10, wl=0.22, cloud=0.05):
    """flecks along the yarn and a faint cloudiness, as in any wool dyed in the fleece"""
    a = fbm((pa.h, pa.w), pa.pp, wl, seed, 2, stretch=(1.0, 2.2)); b = fbm((pa.h, pa.w), pa.pp, wl, seed + 1, 2, stretch=(2.2, 1.0))
    c = fbm((pa.h, pa.w), pa.pp, 9.0, seed + 2, 4)
    pa.rgb *= np.clip(1 + amp * 0.7 * (a + b) + cloud * c, 0.4, 1.8)[..., None].astype(np.float32)


def check(ground, over, line_, period=13.0, band=0.5, pin=0.36, fine=0.22, phase=(0.0, 0.0)):
    """a woven check: the same stripes in warp and weft, mixed by a 2/2 twill, as on a real loom"""
    G, O, P = lin(ground), lin(over), lin(line_)

    def stripes(t):
        u = np.mod(t / period + 0.5, 1.0) * period - period / 2                   # centred on a dark band
        n = _soft(np.abs(u), -1, band * period / 2, 0.10)
        c = _soft(np.abs(np.abs(u) - period / 2), -1, pin / 2, 0.07)               # thin pale line in the middle of the ground
        e = _soft(np.abs(np.abs(u) - band * period / 2 + 0.95), -1, 0.14, 0.07)     # and a thin ground line near the band's edge
        n = n * (1 - e)
        return n, c

    def f(pa, panel, shift):
        X, Y = pa.X - shift[0] - phase[0] * period, pa.Y - shift[1] - phase[1] * period
        wob = 0.05 * np.sin(Y * 0.31 + 1.0) if not np.isscalar(Y) else 0
        nx, cx = stripes(X + wob); ny, cy = stripes(Y + 0.05 * np.sin(X * 0.27))
        warp = G * (1 - nx - cx)[..., None].clip(0) + O * nx[..., None] + P * cx[..., None]
        weft = G * (1 - ny - cy)[..., None].clip(0) + O * ny[..., None] + P * cy[..., None]
        tw = 0.5 + 0.5 * np.sin(2 * np.pi * (X + Y) / fine)
        tw = np.clip(0.5 + (tw - 0.5) * 1.5, 0.12, 0.88)[..., None]
        pa.rgb *= (warp * tw + weft * (1 - tw)).astype(np.float32)
        melange(pa, 3 + len(panel) + ord(panel[-1]))
    return f


def herringbone(dark, light, col=2.1, per=0.46, slope=1.15):
    """chevrons in upright columns; at every turn the lines jump by half a step, as they do in the cloth"""
    D, L_ = lin(dark), lin(light)

    def f(pa, panel, shift):
        X, Y = pa.X - shift[0], pa.Y - shift[1]
        s0 = len(panel) + ord(panel[-1])
        X = X + fbm((pa.h, pa.w), pa.pp, 7.0, s0 + 50, 2) * 0.045                 # the loom is not a ruler
        t = X / col + 0.5
        k = np.floor(t)
        u = (t - k) * col
        up = np.mod(k, 2) == 0
        u = np.where(up, u, col - u)
        jit = fbm((pa.h, pa.w), pa.pp, 1.2, s0, 3) * 0.045
        ph = (Y + jit + slope * u) / per + 0.5 * np.mod(k, 2)
        v = np.clip(0.5 + 0.62 * np.sin(2 * np.pi * ph), 0, 1)
        v = v * np.where(up, 1.0, 0.90) + np.where(up, 0.0, 0.02)                  # light runs differently over the two slants
        pa.rgb *= (D + (L_ - D) * v[..., None]).astype(np.float32)
        pa.ht += (0.014 * (v - 0.5)).astype(np.float32)
        melange(pa, s0 + 7, amp=0.13, cloud=0.045)
    return f


def piping(d, sc, R, colour, r=0.15):
    """the cord sewn in where the neck facing meets the lining"""
    a = np.linspace(-0.02, np.pi + 0.02, 240)
    P, _ = d.back("back", np.stack([R * np.cos(a), -R * np.sin(a) / 1.2 - 0.06], 1), 0.03)
    V, T = rod(P, r, 12)
    sc.mat("piping", "satin", colour, seed=44, rough=0.35)
    sc.mesh("piping", V, T, "piping", cm=np.zeros((T.size, 2)))


def near_armhole(d, M, tarm, tcap, w=2.6):
    """triangles whose inner side lies close to the armhole seam"""
    c = d.cen
    q = np.zeros(len(d.T), bool)
    for k, n in enumerate(d.names):
        s = np.nonzero(d.pid == k)[0]
        if n.startswith("sleeve"):
            q[s] = tcap.query(c[s])[0] < w
        elif n.startswith(("front", "back")):
            q[s] = tarm.query(np.abs(c[s][:, :1]) * [1, 0] + c[s][:, 1:] * [0, 1])[0] < w
    return q


# ------------------------------------------------------------------ the tailored coat
def tailored(sc, m, X, look):
    """look: cloth (kind, colour, options), pattern(paint, panel, shift), lining, buttons, pockets ..."""
    M = m.meta
    thick = look.get("thick", 0.36)
    d = Dressed(m, press_collar(m, X), k=2, thick=thick, tidy=look.get("tidy", 6))
    B, u, n, brk, ext, hw = M["B"], M["u"], M["n"], M["brk"], M["ext"], M["hw"]
    L, SL = M["L"], M["SL"]
    refl = lambda p: np.asarray(p, float) - 2 * ((np.asarray(p, float) - B) @ n)[..., None] * n
    pattern = look.get("pattern", plain)
    st = dict(tint=look.get("thread", (0.80, 0.77, 0.72)), pitch=look.get("pitch", 0.36), width=0.07)
    se = look.get("stitch_in", 0.62)
    seam = dict(depth=0.085, width=0.15, dark=0.16, shoulder=0.03, sw=0.9)

    # -- raise the cloth where seams are pressed: allowances underneath, a full sleeve head
    arm, side = M["arm"], M["side"]
    trees = dict(arm=cKDTree(resample(arm, 300)), side=cKDTree(resample(side, 500)))
    capc = resample(M["capc"], 300)
    tcap = cKDTree(np.vstack([capc, mirror(capc)]))

    def bump(panel, p):
        if panel.startswith("sleeve"):
            e = tcap.query(p)[0]
            top = smooth(-14, -2, p[:, 1])
            return 0.24 * np.exp(-((e - 0.9) / 0.75) ** 2) * (0.35 + 0.65 * top) - 0.05 * np.exp(-(e / 0.3) ** 2)
        if panel.startswith(("front", "back")):
            q = np.abs(p[:, :1]) * [1, 0] + p[:, 1:] * [0, 1]
            e = trees["arm"].query(q)[0]
            return -0.06 * np.exp(-(e / 0.5) ** 2) + 0.05 * np.exp(-((e - 1.0) / 0.5) ** 2)
        return np.zeros(len(p))
    folds = look.get("folds", worn_folds)(M, look.get("seed", 1), look.get("worn", 1.0), look.get("worn_body", 1.0))
    d.lift(folds)
    d.lift(uneven(look.get("seed", 1), look.get("uneven", 0.16)))
    d.lift(bump)
    zone = lambda P: (np.abs(P[:, 0]) < ext + 5) & (P[:, 2] < -14)
    if m.on == "dummy":
        print("cleared", round(clear_body(d, over=["frontR"], extra=thick + 0.05, zone=ext + 1.5), 2))
    print("tucked", tuck(d, ["frontL"], ["frontR"], zone))

    # -- paint
    outer, inner = {}, {}
    cl = look["cloth"]
    kind, colour, opt = cl[0], cl[1], (cl[2] if len(cl) > 2 else {})
    k = 0

    def mat(name, pa):
        nonlocal k
        k += 1
        return sc.mat(name, kind, colour, tex=pa.tex(), seed=k, **opt)

    for s, sg in (("R", 1), ("L", -1)):
        F = "front" + s
        fl = (lambda c: np.asarray(c, float)) if sg > 0 else (lambda c: np.asarray(c, float) * [-1, 1])
        pts = m.res["meshes"][F]["uv"]
        # outside of the front
        pa = Paint(pts)
        pattern(pa, F, (0, 0))
        pa.groove(fl(arm), **seam); pa.groove(fl(side), **seam)
        pa.groove(fl(line(M["sp"], [M["nb"], M["sn"]])), **seam)
        pa.groove(fl(M["neck"]), **seam)
        for q in look.get("front_seams", lambda M: [])(M):
            pa.groove(fl(q), depth=0.06, width=0.14, dark=0.13, shoulder=0.02, sw=0.8)
        fe = line([-ext, brk + 1.0], [-ext, -M["Lf"]])
        pa.stitch(fl(offset(fe, se)), seed=11, **st)
        hem = M["hem"]
        pa.valley(fl(offset(hem, 4.2)), 0.022, 0.22)
        if (sg > 0) == look.get("over_right", True):
            for y in M["buttons"]:
                if look.get("holes", True):
                    pa.hole(fl([look.get("hole_x", M["btn_x"]) - 0.25, y]), 0 if sg > 0 else 180, look.get("hole", 3.0), tint=look.get("hole_tint", (0.62, 0.56, 0.50)))
        for q in look.get("pocket_lines", lambda M: [])(M):
            pa.groove(fl(q), depth=0.05, width=0.10, dark=0.22)
        outer[F] = (mat("o_" + F, pa), pa)
        # inside of the front = lapel and facing
        pb = Paint(pts)
        pattern(pb, F + "_facing", (0, 0))
        el, no, go = M["edge_l"], line(refl(M["Q"]), refl(M["Pk"])), M["gor"]
        round_ = np.vstack([resample(no, 60), resample(el, 300)[1:]])
        pb.stitch(fl(_inset(round_, se)), seed=12, **st)
        pb.groove(fl(go), depth=0.10, width=0.13, dark=0.22, shoulder=0.02)
        if (sg > 0) == look.get("lapel_hole_right", True) and look.get("lapel_hole", True):
            t = (M["Q"] - M["R"]) / np.linalg.norm(M["Q"] - M["R"])
            w = (B - M["Pk"]) / np.linalg.norm(B - M["Pk"])
            a = M["Pk"] + w * 3.6 - t * 1.7
            a0, a1 = refl(a), refl(a - t * 2.4)
            v = fl(a1) - fl(a0)
            pb.hole(fl(a0), np.degrees(np.arctan2(v[1], v[0])), 2.3, keyhole=False, tint=look.get("hole_tint", (0.62, 0.56, 0.50)))
        inner[(F, "facing")] = (mat("f_" + F, pb), pb)
    # back
    pa = Paint(m.res["meshes"]["back"]["uv"]); pattern(pa, "back", (0, 0))
    for c in (arm, mirror(arm), side, mirror(side), line([0, 0], [0, -L])):
        pa.groove(c, **seam)
    outer["back"] = (mat("o_back", pa), pa)
    # sleeves
    b, hem_w, cap, und = M["b"], M["hem_w"], M["cap"], M["und"]
    for s, fs in (("R", -1), ("L", 1)):
        F = "sleeve" + s
        pa = Paint(m.res["meshes"][F]["uv"]); pattern(pa, F, (0, SLEEVE_DROP))
        for c in (M["capc"], mirror(M["capc"]), und, mirror(und)):
            pa.groove(c, **seam)
        # the two seams of a tailored sleeve: one at the inner front, one down the back of the elbow
        y = np.linspace(-SL, -cap * 0.62, 200)
        w = np.interp(y, [-SL, -cap, 0], [hem_w, b, b])
        pa.groove(np.stack([fs * w * 0.80, y], 1), depth=0.06, width=0.14, dark=0.13, shoulder=0.02)
        pa.groove(np.stack([-fs * w * (0.52 + 0.06 * np.sin(np.pi * (y - y[0]) / (y[-1] - y[0]))), y], 1), depth=0.06, width=0.14, dark=0.13, shoulder=0.02)
        pa.valley(np.stack([np.linspace(-hem_w, hem_w, 80), np.full(80, -SL + 4.2)], 1), 0.02, 0.22)
        outer[F] = (mat("o_" + F, pa), pa)
    # collar: the side we see is the inner side of the sheet
    uvc = m.res["meshes"]["collar"]["uv"]
    pa = Paint(uvc); pattern(pa, "collar", (0, 0)); outer["collar"] = (mat("o_collar", pa), pa)
    pb = Paint(uvc); pattern(pb, "collar", (0, 0))
    TT, wid, na = M["TT"], M["wid"], M["notch_at"]
    round_ = np.vstack([line([TT, na], [TT, wid], 30), line([TT, wid], [-TT, wid], 300)[1:], line([-TT, wid], [-TT, na], 30)[1:]])
    pb.stitch(_inset(round_, se), seed=13, **st)
    for x in (TT, -TT):
        pb.groove(line([x, 0], [x, na]), depth=0.10, width=0.13, dark=0.22, shoulder=0.02)
    inner[("collar", "facing")] = (mat("f_collar", pb), pb)
    for F in ("back", "sleeveR", "sleeveL"):                 # turned-up hems and cuffs
        inner[(F, "facing")] = outer[F]
    inner["facing"] = (sc.mat("f_plain", kind, colour, seed=31, **opt), None)
    inner["lining"] = (sc.mat("lining", "satin", look.get("lining", "#5B4632"), seed=32), None)

    # -- which side is what
    c = d.cen
    fac = np.zeros(len(d.T), bool)
    for s, sg in (("R", 1), ("L", -1)):
        q = d.pid == d.names.index("front" + s)
        x, y = c[:, 0] * sg, c[:, 1]
        fac |= q & ((x < np.interp(y, [brk, 0], [8.5, 13.0])) | (y < -L + 4.5))
        q = d.pid == d.names.index("sleeve" + s)
        fac |= q & (y < -SL + 4.5)
    q = d.pid == d.names.index("back")
    fac |= q & ((c[:, 1] < -L + 4.5) | (np.hypot(c[:, 0], c[:, 1] * 1.2) < 12))
    fac |= d.pid == d.names.index("collar")
    near = solid.edge_distance(d.V, d.T)[d.T].min(1) < look.get("see_in", 7.0)
    if m.on == "hanger":
        near |= d.pid == d.names.index("back")
    fac |= near_armhole(d, M, trees["arm"], tcap)
    d.build(sc, "coat", outer, inner, fac | near, fac)

    if m.on == "hanger":
        piping(d, sc, 12.0, look.get("piping", "#D8C7A6"))

    # -- pockets
    for i, q in enumerate(look.get("pockets", lambda M: [])(M)):
        pocket(d, sc, i, q, mat, pattern, st, se)

    # -- buttons
    bt = look.get("button", {})
    R = bt.get("R", 1.25)
    sc.mat("horn", bt.get("kind", "horn"), bt.get("color", "#3A2516"), **{k_: v for k_, v in bt.items() if k_ not in ("R", "color", "kind", "holes", "thread")})
    sc.mat("hole", "plastic", "#0E0906", rough=0.8)
    sc.mat("sewing", "thread", bt.get("thread", "#6B4E33"))
    rng = np.random.default_rng(3)
    F = "frontR" if look.get("over_right", True) else "frontL"
    for i, (x, y) in enumerate(look.get("button_at", lambda M: [(M["btn_x"], y) for y in M["buttons"]])(M)):
        add_button(sc, f"btn{i}", d.surf.frame(F, [x, y]), ("horn", "hole", "sewing"), R=R, holes=bt.get("holes", 4), off=0.05,
                   rot=rng.uniform(-25, 25), face=0.55)
    G = "frontL" if F == "frontR" else "frontR"
    for i, (x, y) in enumerate(look.get("button_left", lambda M: [])(M)):
        add_button(sc, f"btl{i}", d.surf.frame(G, [x, y]), ("horn", "hole", "sewing"), R=R, holes=bt.get("holes", 4), off=0.05, rot=rng.uniform(-25, 25), face=0.55)
    return d


def pocket(d, sc, i, q, mat, pattern, st, se):
    """q = (panel, kind, box) ; kinds: flap, welt, patch (box = x0, x1, y0, y1, slant, corner radius), poly (box = corners)"""
    F, kind_, box = q[:3]
    if kind_ == "poly":
        P = np.asarray(box, float)
        e = [line(P[a], P[(a + 1) % len(P)], 40) for a in range(len(P))]
        pp = Paint(np.vstack(e)); pattern(pp, F, (0, 0))
        ring = np.vstack([c[:-1] for c in e] + [e[0][:1]])
        pp.stitch(_inset(ring, 0.30), seed=30 + i, **st)
        patch(d, sc, f"welt{i}", F, e, mat(f"m_welt{i}", pp), pp, off=0.04, thick=0.26, stiff=8, h=0.35)
        return
    x0, x1, y0, y1, slant, r = box
    e = rounded(x0, x1, y0, y1, r=r, slant=slant) if kind_ != "welt" else rounded(x0, x1, y0, y1, r=0.02, slant=slant, corners=(False, False))
    pp = Paint(np.vstack(e)); pattern(pp, F, (0, 0))
    f = lambda t: y0 + (t - x0) / (x1 - x0) * slant
    if kind_ in ("flap", "patch"):
        rim = np.vstack([resample(np.asarray(e[4], float), 40), resample(np.asarray(e[5], float), 30)[1:], resample(np.asarray(e[0], float), 160)[1:],
                         resample(np.asarray(e[1], float), 30)[1:], resample(np.asarray(e[2], float), 40)[1:]])
        pp.stitch(_inset(rim, se if kind_ == "flap" else 0.45), seed=20 + i, **st)
        if kind_ == "flap":
            pp.valley(np.asarray(e[3], float), 0.06, 0.25)
            off = lambda uv: 0.04 + 0.16 * np.clip((y1 - y0 - (uv[:, 1] - f(uv[:, 0]))) / (y1 - y0), 0, 1)
            patch(d, sc, f"flap{i}", F, e, mat(f"m_flap{i}", pp), pp, off=off, thick=0.30, stiff=18)
        else:
            top = np.asarray(e[3], float) - [0, 2.6]
            pp.groove(top[top[:, 0].argsort()], depth=0.03, width=0.10, dark=0.10)
            pp.stitch(top[top[:, 0].argsort()], seed=40 + i, **st)
            # sewn down round the edge, a little loose at the mouth
            off = lambda uv: 0.02 + 0.22 * np.clip(1 - (f(uv[:, 0]) + y1 - y0 - uv[:, 1]) / 7.0, 0, 1) * np.sin(np.pi * np.clip((uv[:, 0] - x0) / (x1 - x0), 0, 1))
            patch(d, sc, f"patch{i}", F, e, mat(f"m_patch{i}", pp), pp, off=off, thick=0.30, stiff=10)
    else:
        for c_ in (e[2], e[4]):
            pp.stitch(_inset(np.asarray(c_, float), 0.18), seed=30 + i, **st)
        pp.valley(np.asarray(e[0], float), 0.05, 0.2)
        patch(d, sc, f"welt{i}", F, e, mat(f"m_welt{i}", pp), pp, off=0.03, thick=0.24, stiff=8, h=0.35)


def _inset(c, k):
    """line k cm inside a counter-clockwise outline, trimmed where it would fold over itself at corners"""
    c = np.asarray(c, float)
    c = resample(c, max(200, int(length(c) / 0.06)))              # long straight sides need points too
    q = offset(c, k)
    dist = cKDTree(resample(c, 2000)).query(q)[0]
    q = q[dist > k * 0.985]
    return resample(q, max(50, int(length(q) / 0.12)))


LOOKS = {}
LOOKS["camel-overcoat"] = dict(
    cloth=("coatwool", "#BD9C78", dict(sheen=0.26)), lining="#A9845A", thread=(0.80, 0.76, 0.70),
    front_seams=lambda M: [join(bez([20.6, -30.5], [19.6, -36], [19.3, -46], [20.3, -57], 60)), bez([20.6, -63.5], [21.4, -75], [21.9, -90], [22.3, -M["L"] - 0.5], 60),
                           bez([11.2, -31], [11.0, -38], [11.4, -50], [12.0, -57.5], 60)],
    pocket_lines=lambda M: [line([7.4, -57.15], [23.6, -58.15])],
    pockets=lambda M: [("frontR", "flap", (7.6, 23.4, -63.6, -57.6, -1.0, 1.6)), ("frontL", "flap", (-23.4, -7.6, -64.6, -58.6, 1.0, 1.6)),
                       ("frontR", "welt", (8.2, 18.2, -28.4, -25.9, 1.2, 0))],
    button=dict(R=1.3, color="#3B2415", color2="#8B6238", scale=5.0, thread="#5A3F28"),
)
side_panel = lambda M: bez([20.6, -31], [20.0, -45], [21.0, -70], [22.0, -M["L"] - 0.5], 80)
bust_dart = lambda M: bez([11.2, -31], [11.0, -38], [11.4, -47], [12.0, -52.5], 60)

LOOKS["green-plaid"] = dict(
    cloth=("coatwool", "#FFFFFF", dict(sheen=0.22, weave=0.6, mott=0.85)), lining="#64806D", piping="#C9CDB4", thread=(0.62, 0.62, 0.62), seed=4,
    pattern=check("#2C6140", "#1A2442", "#BFC3A8", period=12.6, phase=(0.0, 0.10)), hole_tint=(0.35, 0.35, 0.35),
    front_seams=lambda M: [side_panel(M)],
    pockets=lambda M: [("frontR", "patch", (7.2, 23.2, -76.5, -57.0, 0.0, 2.6)), ("frontL", "patch", (-23.2, -7.2, -76.5, -57.0, 0.0, 2.6)),
                       ("frontR", "welt", (8.2, 18.2, -28.4, -25.9, 1.2, 0))],
    button=dict(R=1.3, color="#1D1511", color2="#5B4634", scale=6.0, thread="#1B1B1B"),
)
LOOKS["charcoal-herringbone"] = dict(
    cloth=("coatwool", "#FFFFFF", dict(sheen=0.20, weave=0.15, mott=0.75)), lining="#8B8F99", piping="#3A3C42", thread=(0.62, 0.62, 0.62), seed=7,
    pattern=herringbone("#1E1F22", "#74767A"), hole_tint=(0.35, 0.35, 0.35), front_seams=lambda M: [side_panel(M), bust_dart(M)],
    pockets=lambda M: [("frontR", "poly", [(12.6, -67.0), (15.4, -66.4), (18.6, -51.6), (15.8, -52.2)]), ("frontL", "poly", [(-12.6, -67.0), (-15.8, -52.2), (-18.6, -51.6), (-15.4, -66.4)]),
                       ("frontR", "welt", (8.4, 18.4, -28.4, -25.9, 1.2, 0))],
    button=dict(R=1.3, color="#141416", color2="#3A3A40", scale=5.0, rough=0.24, thread="#0F0F10"),
)
LOOKS["navy-peacoat"] = dict(
    cloth=("coatwool", "#232B42", dict(sheen=0.34, weave=0.8)), lining="#5B6C99", piping="#C9CCD6", thread=(0.70, 0.70, 0.74), seed=9, hole_tint=(0.5, 0.5, 0.55),
    front_seams=lambda M: [side_panel(M)], hole_x=-6.6, hole=3.2, lapel_hole=True,
    pockets=lambda M: [("frontR", "poly", [(14.0, -64.5), (17.0, -64.0), (19.2, -48.2), (16.2, -48.7)]), ("frontL", "poly", [(-14.0, -64.5), (-16.2, -48.7), (-19.2, -48.2), (-17.0, -64.0)])],
    button_at=lambda M: [(sx * M["btn_x"], y) for y in M["buttons"] for sx in (1, -1)] + [(10.2, -28.6)],
    button_left=lambda M: [(-10.2, -28.6)],
    button=dict(R=1.55, color="#10131C", color2="#2A3044", scale=5.0, rough=0.26, thread="#0C0E14", rim=0.22),
)


def dress(gid, sc, m, X):
    import casual_looks                                      # noqa: F401  (adds the closed-front coats to LOOKS)
    look = LOOKS[gid]
    return look.get("make", tailored)(sc, m, X, look)
