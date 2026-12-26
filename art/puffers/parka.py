"""Child's parka: matt cotton shell, storm flap with press studs, bellows pockets, drawcord, sherpa hood, fur trim."""
from __future__ import annotations

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

import trims
from dress import Dresser, edge_frame, smooth_line, in_front, seen, surface, tuck, vnormal
from fur import fur
from pile import curls
from pucker import gather, ripple
from quilt import LINING, SHELL
from teddy import patch


class Front:
    """the front-most cloth at any point of the picture, so that sewn-on parts always lie on top"""

    def __init__(self, V, r=0.55):
        self.V, self.r, self.t = V, r, cKDTree(V[:, [0, 2]])

    def y(self, p):
        d, j = self.t.query(np.atleast_2d(p)[:, [0, 2]], k=24, distance_upper_bound=self.r * 2)
        y = np.where(np.isfinite(d), self.V[np.minimum(j, len(self.V) - 1), 1], np.inf)
        return y.min(1)


def pad(P, lift=0.30, swell=0.22, edge=0.5, groove=0.62, back=0.1):
    """a stitched strip of cloth over the grid P (rows, cols, 3), rows upwards, columns to the image left.
    Returns V, quads, cm, outline points on top"""
    R, C = P.shape[:2]
    du, dv = np.gradient(P, axis=1), np.gradient(P, axis=0)
    N = trims.unit(np.cross(dv, du))
    if N[..., 1].mean() > 0:
        N = -N
    N = trims.unit(np.stack([gaussian_filter1d(gaussian_filter1d(N[..., k], 3, axis=0, mode="nearest"), 1.5, axis=1, mode="nearest") for k in range(3)], -1))
    x = np.cumsum(np.concatenate([np.zeros((R, 1)), np.linalg.norm(np.diff(P, axis=1), axis=2)], 1), 1)
    y = np.cumsum(np.concatenate([np.zeros((1, C)), np.linalg.norm(np.diff(P, axis=0), axis=2)], 0), 0)
    e = np.minimum(np.minimum(x, x[:, -1:] - x), np.minimum(y, y[-1:] - y))
    s = lift * np.clip(e / 0.10, 0, 1) ** 0.5 + swell * (1 - np.exp(-np.maximum(e - 0.3, 0) / 0.9)) - 0.09 * np.exp(-((e - groove) / 0.10) ** 2) + ripple(x, y, e, 3)
    top, low = P + N * s[..., None], P - N * back
    i = np.arange(R * C).reshape(R, C)
    q = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)
    ring = np.concatenate([i[0], i[1:, -1], i[-1, ::-1][1:], i[::-1, 0][1:-1]])
    m, r2 = len(ring), R * C + np.arange(len(ring))
    k = np.arange(m); k2 = (k + 1) % m
    q2 = np.stack([ring[k], ring[k2], r2[k2], r2[k]], 1)
    V = np.vstack([top.reshape(-1, 3), low.reshape(-1, 3)[ring]])
    cm = np.stack([x.ravel(), y.ravel()], 1)
    cm = np.vstack([cm, cm[ring] + 0.1])
    Q = np.vstack([q, q2])
    f = np.cross(V[q[0, 1]] - V[q[0, 0]], V[q[0, 2]] - V[q[0, 0]])
    if f @ N[0, 0] < 0:
        Q = Q[:, ::-1]
    return V, Q, cm[Q], top, N, e


def inset(top, N, e, d, step=0.32, lift=0.03):
    """stitches a distance d inside the outline of a pad"""
    R, C = top.shape[:2]
    r = lambda a, w: int(np.argmin(np.abs(a - w)))
    x = e[R // 2]
    c0 = r(x[:C // 2], d); c1 = C - 1 - r(x[::-1][:C // 2], d)
    y = e[:, C // 2]
    r0 = r(y[:R // 2], d); r1 = R - 1 - r(y[::-1][:R // 2], d)
    out = []
    for idx in ((slice(r0, r1 + 1), c0), (slice(r0, r1 + 1), c1), (r0, slice(c0, c1 + 1)), (r1, slice(c0, c1 + 1))):
        out.append(trims.stitches(top[idx], N[idx], step=step, gap=0.12, lift=lift))
    return np.concatenate(out)


def stud(sc, P, N, name, r=0.52):
    """press studs: a shallow metal cap with a rim"""
    V, T = trims.superbox((r, r, 0.13), 0.95, 44, 14)
    d = np.hypot(V[:, 0], V[:, 1])
    V[:, 2] += np.where(V[:, 2] > 0, 0.045 * np.exp(-((d - r * 0.80) / 0.07) ** 2) - 0.03 * np.exp(-(d / (r * 0.55)) ** 2), 0)
    n = trims.unit(np.atleast_2d(N))
    R = trims.unit(np.cross(np.array([0, 0, 1.0]), n))
    sc.mesh(name, *trims.stamp(V, T, np.atleast_2d(P), R, np.cross(n, R), n), "stud")


def dress(c, m, X, folder, colors, hung=True, name=None):
    col = dict(thread="#4a5f88", cord="#d8c7a6", fur="#D9C3A0", sherpa="#FBF3E4", stud="#b7a98c")
    col.update(colors)
    d = Dresser(c, m, X, folder, col, name)
    col, sc, look = d.col, d.sc, d.look
    sc.mat("shell", "cotton", col["shell"], seed=1, cull=True, rough=0.72, crease=1.2, crumple=1.4)
    sc.mat("lining", "pile", col["sherpa"], seed=2, cull=True)
    V, T, C, pid = surface(m, X, SHELL, 1, 0.05, smooth=2)
    V = gather(m, V, T, C - pid[:, None, None] * np.array([37.0, 91.0]), pid, vnormal(V, T), 0.060, 1.45, 1.7, c.seed, dict(band=0.0))
    sc.mats["shell_near"] = {k: v for k, v in sc.mats["shell"].items() if k != "cull"}
    sc.mesh("shell", V, T, ["shell", "shell_near"], mi=seen(V, T, m, X).astype(int), cm=C)
    d.grow(V)
    Vl, Tl, Cl, pl = surface(m, X, LINING, 1, 0.03, smooth=2)
    Vl = tuck(Vl, Tl, V, T, where=in_front(m, pl))
    sc.mats["lining_near"] = {k: v for k, v in sc.mats["lining"].items() if k != "cull"}
    sc.mesh("lining", Vl, Tl, ["lining", "lining_near"], mi=seen(Vl, Tl, m, X).astype(int), cm=Cl)
    sc.mat("part", "cotton", col["shell"], seed=8, rough=0.72, crease=0.8, crumple=1.1)
    sc.mat("stud", "metal", col["stud"], rough=0.34)
    sc.mat("thread", "thread", col["thread"])
    front = Front(np.vstack([V, X[m.vid("zipR", None, 2)], X[m.vid("zipL", None, 2)]]) if "zipR" in m.names else V)
    sts = []

    def seam(piece, uv, n=300, lift=0.03):
        P, N = look(piece, uv, SHELL)
        P = smooth_line(P, 5)
        sts.append(trims.stitches(P + N * 0.05, N, step=0.30, gap=0.12, lift=lift))

    # ---- storm flap over the zip, sewn to the front on the image right
    zx, bd = c.zx, c.band
    xa, wid = zx + bd + 0.75, 4.9
    y0, y1 = -c.L - c.front_drop + 0.9, -c.fd - 3.0
    v = np.linspace(y0, y1, 190)
    A, _ = look("frontR", np.stack([xa + 1.7 * np.linspace(1, 0, len(v)) ** 1.2, v], 1))
    A = np.stack([gaussian_filter1d(A[:, k], 15 if k == 0 else 5, mode="nearest") for k in range(3)], 1)
    # square to the seam in the plane of the picture, then laid on whatever cloth is in front there
    t = np.gradient(A[:, [0, 2]], axis=0)
    t = np.stack([gaussian_filter1d(q, 12, mode="nearest") for q in t.T], 1)
    t /= np.linalg.norm(t, axis=1)[:, None]
    way = np.stack([-t[:, 1], 0 * t[:, 0], t[:, 0]], 1)
    u = np.linspace(0, 1, 26)
    P = A[:, None] + way[:, None] * (u * wid)[None, :, None]
    fy = front.y(P.reshape(-1, 3)).reshape(P.shape[:2])
    fy = np.where(np.isfinite(fy), fy, np.nan)
    for i in range(len(fy)):                                       # nothing behind it (the open neck): carry the level on
        ok = np.isfinite(fy[i])
        fy[i] = np.interp(u, u[ok], fy[i, ok]) if ok.any() else A[i, 1]
    y = fy
    for _ in range(3):
        y = gaussian_filter1d(gaussian_filter1d(y, 4, axis=0, mode="nearest"), 2.0, axis=1, mode="nearest")
        y = np.minimum(y, fy)
    P[..., 1] = gaussian_filter1d(gaussian_filter1d(y, 2, axis=0, mode="nearest"), 1.2, axis=1, mode="nearest") - 0.16
    rng = np.random.default_rng(c.seed)
    free = u[None] ** 2
    P[..., 1] -= 0.30 * free * (0.6 + 0.6 * gaussian_filter1d(rng.standard_normal(len(v)), 14, mode="nearest")[:, None] * 5)   # the free edge lifts here and there
    Vf, Qf, U, top, N, e = pad(P)
    sc.mesh("flap", Vf, Qf, "part", cm=U)
    front = Front(np.vstack([front.V, Vf]))
    d.grow(Vf)
    sts.append(inset(top, N, e, 0.62))
    ks = np.linspace(0.055, 0.93, 6)
    r = (ks * (len(v) - 1)).astype(int)
    j = int(0.62 * len(u))
    stud(sc, top[r, j] + N[r, j] * 0.05, N[r, j], "studs")
    # ---- bellows pockets with flaps
    for s, sg in (("R", 1), ("L", -1)):
        n = "front" + s
        x0, x1 = 6.9, 18.6
        bx = (x0, x1) if sg > 0 else (-x1, -x0)
        yb = -c.L + 4.4
        Vp, Q, Uc, *_ = patch(look, n, (*bx, yb, yb + 14.6), lift=0.55, swell=0.75, round_=(1.4, 1.4, 0, 0), soft=5.0, pucker=0.05)
        sc.mesh("pocket" + s, Vp, Q, "part", cm=Uc)
        d.grow(Vp)
        fb = (bx[0] - 0.25, bx[1] + 0.25, yb + 10.0, yb + 15.6)
        Vp, Q, Uc, Pp, Np, sp, (XX, YY) = patch(look, n, fb, lift=1.45, swell=0.16, round_=(1.0, 1.0, 0, 0), soft=6.0, pucker=0.045)
        sc.mesh("pflap" + s, Vp, Q, "part", cm=Uc)
        d.grow(Vp)
        g = Pp + Np * sp[..., None]
        ny, nx = XX.shape
        a, b = 4, 4
        for idx in ((slice(a, ny - a), b), (slice(a, ny - a), nx - 1 - b), (a, slice(b, nx - b)), (ny - 1 - a, slice(b, nx - b)), (ny - 1 - a - 3, slice(b, nx - b))):
            sts.append(trims.stitches(g[idx], Np[idx], step=0.30, gap=0.12, lift=0.03))
        cx = (fb[0] + fb[1]) / 2
        for off in (-3.9, 3.9):
            i = np.unravel_index(np.argmin((XX - cx - off) ** 2 + (YY - fb[2] - 1.25) ** 2), XX.shape)
            stud(sc, g[i] + Np[i] * 0.05, Np[i], f"stud{s}{off:.0f}")
    # ---- double rows of stitching: armholes, shoulders, hem, along the waist channel
    from forms import mirror
    arm = c.arm_c
    t = trims.unit(np.gradient(arm, axis=0))
    nn = np.stack([-t[:, 1], t[:, 0]], 1)
    nn = nn * np.sign(((np.array([0, arm[:, 1].mean()]) - arm) * nn).sum(1).mean())
    for off in (0.25, 0.85):
        a = arm + nn * off
        a = a[(a[:, 1] > arm[0, 1] + 0.6) & (a[:, 1] < arm[-1, 1] - 0.4)]
        seam("frontR", a); seam("frontL", mirror(a)[::-1])
    hx = np.linspace(xa + 0.2, c.hw - 0.2, 60)
    hy = -c.L - c.front_drop + c.up(hx) * (c.rise + c.front_drop) / c.rise
    for off in (1.7, 2.3):
        seam("frontR", np.stack([hx, hy + off], 1)); seam("frontL", np.stack([-hx[::-1], hy[::-1] + off], 1))
    for n in ("frontR", "frontL"):
        for k in m.meshes[n]["lines"]:
            if k == "band":
                continue
            ids = m.line_ids(n, k)
            sts.append(trims.stitches(X[ids] + look.N[SHELL][ids] * 0.05, look.N[SHELL][ids], step=0.30, gap=0.12, lift=0.03))
    sc.curves("stitches", np.concatenate(sts), 0.022, "thread")
    sc.objs[-1]["taper"] = "both"
    # ---- drawcord out of two eyelets in the waist channel
    if c.lines:
        ym = float(np.mean(c.lines)) - c.front_drop * 0.6
        sc.mat("cord", "knit", col["cord"], seed=9, pitch=0.12)
        sc.mat("toggle", "plastic", "#3a3f49", rough=0.42)
        for s, sg, le in (("R", 1, 9.0), ("L", -1, 7.6)):
            xs = xa + 2.3 if sg > 0 else -(wid - xa + 3.3)
            p, n_ = look("front" + s, [[xs, ym]])
            p, n_ = p[0], n_[0]
            stud(sc, (p + n_ * 0.12)[None], n_[None], "eye" + s, 0.40)
            k = np.linspace(0, 1, 60)
            path = np.stack([p[0] + sg * 0.5 * np.sin(k * 2.6) * k + 0.18 * np.sin(k * 7 + sg), np.zeros(60), p[2] - k * le], 1)
            path[:, 1] = p[1]
            fy = gaussian_filter1d(front.y(path), 3, mode="nearest") - 0.42
            path[:, 1] = fy - 0.25 * np.sin(np.pi * np.clip(k * 1.4, 0, 1))
            path[0] = p - n_ * 0.1
            path[1] = p + n_ * 0.3
            path = smooth_line(path, 3)
            Vc, Tc = trims.tube(path, 0.17, 12)
            sc.mesh("cord" + s, Vc, Tc, "cord", cm=np.stack([Vc[Tc][..., 0] * 3, Vc[Tc][..., 2]], -1))
            i = int(0.72 * 60)
            ax = trims.unit(path[i + 2] - path[i - 2])
            Vt, Tt = trims.superbox((0.42, 0.42, 0.85), 0.55, 24, 12)
            rx = trims.unit(np.cross(ax, [0, 1.0, 0])); ry = np.cross(ax, rx)
            sc.mesh("toggle" + s, *trims.stamp(Vt, Tt, path[i][None], rx[None], ry[None], ax[None]), "toggle")
            Vt, Tt = trims.superbox((0.30, 0.30, 0.34), 0.9, 20, 12)
            sc.mesh("knot" + s, *trims.stamp(Vt, Tt, path[-3][None], rx[None], ry[None], ax[None]), "cord", cm=None)
    # ---- zip, cuffs
    d.zip(); d.cuffs()
    # ---- sherpa inside the hood
    sc.mat("fibre", "fibre", col["sherpa"], tinted=True, through=0.35)
    t = pl == m.names.index(c.topname)
    F, Qc = curls(Vl, Tl[t], vnormal(Vl, Tl), 0.50, 40, 0.55, seed=c.seed + 1)
    if c.hood:                                   # the sherpa turns in behind the edge, so nothing shows between edge and hood
        rim, _ = rim_line(m, X, look)
        r = smooth_line(trims.resample(rim, 500), 13)[::2]            # the same soft line the fur grows from
        r = r[r[:, 2] > r[:, 2].max() - 5.0]
        w = np.clip((r[:, 2] - r[:, 2].max() + 5.0) / 2.5, 0, 1)[:, None]
        G = np.stack([r + w * np.array(q) for q in ((0, 0.1, 0.35), (0, 1.0, -0.4), (0, 2.4, -1.5), (0, 4.4, -3.0))], 1)
        i = np.arange(G.shape[0] * 4).reshape(-1, 4)
        Tq = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)
        G = G.reshape(-1, 3)
        sc.mesh("turnin", G, Tq, "lining_near", cm=np.stack([G[Tq][..., 0], G[Tq][..., 1]], -1))
        F2, Q2 = curls(G, np.vstack([Tq[:, :3], Tq[:, [0, 2, 3]]]), np.tile(trims.unit(np.array([0, -0.75, -0.66])), (len(G), 1)), 0.50, 40, 0.5, seed=c.seed + 2)
        F, Qc = np.concatenate([F, F2]), np.concatenate([Qc, Q2])
    sc.curves("sherpa", F, 0.021, "fibre", tip=0.55, col=Qc)
    # ---- fur round the hood
    ids = np.concatenate([m.edge_ids("hood", "eR"), m.edge_ids("hood", "eL")[::-1][1:]]) if c.hood else None
    if ids is not None:
        e = X[ids]
        o = np.argsort(m.meshes["hood"]["uv"][np.concatenate([m.meshes["hood"]["edges"]["eR"], m.meshes["hood"]["edges"]["eL"][::-1][1:]]), 1])
        rim, nrm = rim_line(m, X, look)
        q = trims.resample(rim, 500)
        nq = nrm[cKDTree(rim).query(q)[1]]
        q = smooth_line(q, 13)
        nq = trims.unit(smooth_line(nq, 31))
        hoodmid = X[m.vid("hood", None, SHELL)].mean(0)
        N_, D_ = edge_frame(q, nq, False, hoodmid)
        H, Ch = fur(q, N_, D_, seed=c.seed + 5)
        sc.mat("fur", "fibre", col["fur"], tinted=True, through=0.30)
        sc.curves("fur", H, 0.012, "fur", tip=0.25, col=Ch)
        d.grow(H.reshape(-1, 3))
    if hung:
        d.hanger()
    return d.done()


def rim_line(m, X, look):
    """the front edge of the hood from one side of the neck over the top to the other side, with shell normals"""
    ms = m.meshes["hood"]
    out = []
    for e in ("eR", "eL"):
        i = np.asarray(ms["edges"][e])
        i = i[np.argsort(ms["uv"][i, 1])]
        out.append(m.vid("hood", i, SHELL))
    ids = np.concatenate([out[0], out[1][::-1]])
    return X[ids], look.N[SHELL][ids]
