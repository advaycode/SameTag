"""Solved cloth -> a scene to render: smooth shell and lining, zip, cuffs, stitches, hanger."""
from __future__ import annotations

import os
import sys

import numpy as np
from scipy.sparse import coo_matrix

import trims
from pucker import gather
from quilt import LINING, SHELL, SINGLE, locate, subdivide

sys.path.insert(1, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "garments"))
from sceneio import Scene  # noqa: E402


def vnormal(V, T):
    f = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    n = np.stack([np.bincount(T.ravel(), np.repeat(f[:, a], 3), minlength=len(V)) for a in range(3)], 1)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-15)


def adjacency(T, n):
    e = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
    A.data[:] = 1
    return A


def taubin(V, T, it=2, lam=0.45, fixed=None):
    A = adjacency(T, len(V))
    deg = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
    l = np.full(len(V), lam)
    if fixed is not None:
        l[fixed] = 0
    for _ in range(it):
        for q in (l, -1.03 * l):
            V = V + q[:, None] * ((A @ V) / deg[:, None] - V)
    return V


class Look:
    """Finds the draped 3D place of a flat pattern point."""

    def __init__(self, m, X):
        self.m, self.X = m, X
        self.N = {}
        for l in (SHELL, LINING, SINGLE):
            T = m.T[m.layer == l]
            self.N[l] = vnormal(X, T) if len(T) else None

    def __call__(self, piece, pts, layer=SHELL):
        ms = self.m.meshes[piece]
        j, W = locate(np.atleast_2d(np.asarray(pts, float)), ms["uv"], ms["tris"])
        i = self.m.vid(piece, None, layer)[ms["tris"][j]]
        P = (self.X[i] * W[..., None]).sum(1)
        N = trims.unit((self.N[layer][i] * W[..., None]).sum(1))
        return P, N


def surface(m, X, layer, k=1, offset=0.0, smooth=1, only=None):
    """one cloth layer, subdivided, creased along every sewn line. Returns V, T, C(cm), piece id per triangle"""
    s = m.layer == layer
    if only is not None:
        s &= np.isin(m.pid, [m.names.index(n) for n in only])
    T, C, pid = m.T[s], m.C[s], m.pid[s]
    V = X.copy()
    if smooth:
        V = taubin(V, T, smooth, fixed=m.stitched)
    if offset:
        w = (~m.stitched).astype(float)
        A = adjacency(T, len(V))
        deg = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
        w = np.minimum(w, 0.5 * w + 0.5 * (A @ w) / deg)
        V = V + vnormal(V, T) * (offset * w)[:, None]
    C = C + (pid[:, None, None] * np.array([37.0, 91.0]))
    V, T, C, tag, cr, _ = subdivide(V, T, C, m.thE, k)
    used = np.unique(T)
    re = np.full(len(V), -1)
    re[used] = np.arange(len(used))
    return V[used], re[T], C, pid[tag]


def tuck(V, T, Vs, Ts, gap=0.07, reach=0.9, where=None):
    """push the lining V behind the shell Vs wherever the two touch or cross, so neither shades or pierces the other.
    where: triangles of the lining that may move (fronts and sleeves)"""
    from scipy.spatial import cKDTree
    Ns, t, A = vnormal(Vs, Ts), cKDTree(Vs), adjacency(T, len(V))
    deg = np.maximum(np.asarray(A.sum(1)).ravel(), 1)[:, None]
    seen = np.clip((-facing(Vs, Ts)[:, 1] - 0.05) / 0.25, 0, 1)[t.query(V)[1]][:, None]        # only where the shell is what one sees
    if where is not None:
        ok = np.zeros(len(V)); ok[T[where].ravel()] = 1
        ok[T[~where].ravel()] = 0
        seen = seen * ok[:, None]
    for _ in range(3):
        d, j = t.query(V, k=4, distance_upper_bound=reach)
        far = ~np.isfinite(d)
        j = np.where(far, 0, j)
        out = np.where(far, -np.inf, ((V[:, None] - Vs[j]) * Ns[j]).sum(2)) + gap       # how far it stands out, the worst of four
        k = out.argmax(1)
        q = np.arange(len(V))
        S = Ns[j[q, k]] * np.maximum(out[q, k], 0)[:, None]
        S = np.where(np.linalg.norm(S, axis=1)[:, None] > 0, S, 0.5 * (A @ S) / deg)        # ease into the cloth around it
        V = V - S * seen
    return V


def in_front(m, pid):
    """triangles of the fronts and sleeves"""
    return np.isin(pid, [i for i, n in enumerate(m.names) if n.startswith(("front", "sleeve"))])


def facing(V, T, it=10):
    """which way the cloth looks as a whole: normals smoothed over small folds"""
    N, A = vnormal(V, T), adjacency(T, len(V))
    for _ in range(it):
        N = N + A @ N
        N /= np.linalg.norm(N, axis=1)[:, None] + 1e-12
    return N


def towards(V, T, it=10, y=-0.05):
    """per triangle: does the cloth around it, as a whole, face the camera? A small fold in such cloth is still cloth"""
    return facing(V, T, it)[T].mean(1)[:, 1] < y


def seen(V, T, m, X, r=1.3):
    """per triangle: is it drawn from behind too? Cloth that faces the camera, and a strip along every open edge,
    where the two layers part and the wall would show through"""
    from scipy.spatial import cKDTree
    E = [("hood", "eR"), ("hood", "eL"), ("collar", "top"), ("collar", "eR"), ("collar", "eL"), ("frontR", "hem"), ("frontL", "hem"), ("back", "hem"),
         ("sleeveR", "hem"), ("sleeveL", "hem")]
    P = np.concatenate([X[m.edge_ids(n, e)] for n, e in E if n in m.names])
    return towards(V, T) | (cKDTree(P).query(V[T].mean(1))[0] < r)


def smooth_line(P, w=9, closed=False):
    k = np.ones(w) / w
    p = np.pad(P, ((w // 2, w // 2), (0, 0)), "wrap" if closed else "edge")
    return np.stack([np.convolve(p[:, a], k, "valid") for a in range(P.shape[1])], 1)


def edge_frame(P, N, closed, inward):
    """D: off the edge, square to the edge line and to the cloth normal"""
    t = np.roll(P, -1, 0) - np.roll(P, 1, 0) if closed else np.gradient(P, axis=0)
    t = trims.unit(t)
    N = trims.unit(N - t * (N * t).sum(1, keepdims=True))
    D = np.cross(t, N)
    if ((P - inward) * D).sum(1).mean() < 0:
        D = -D
    return N, D


class Dresser:
    """builds the scene step by step; one method per part of the coat"""

    def __init__(self, c, m, X, folder, colors, name=None):
        self.c, self.m, self.X = c, m, X
        self.sc = Scene(name or c.name, folder)
        col = dict(shell="#F7BC24", lining="#9fb0bd", cuff="#E9A512", tape="#E0A010", teeth="#EDB62A", metal="#c9ccd0", wood="#C69561",
                   wood_dark="#96663d", thread="#D99A12", tab=None, rough=0.44, sheen=0.14, spec=0.5, crinkle=0.35, wrinkle=0.35, gather=0.13, gather_lam=0.85, gather_reach=1.3)
        col.update(colors)
        self.col = col
        self.look = Look(m, X)
        self.lo, self.hi, self.ends = X.min(0), X.max(0), {}
        self.info = {}
        for s in "RL":                                                       # where a sleeve opens
            n, e = ("cuff" + s, "bot") if c.cuff else ("sleeve" + s, "hem")
            self.ends[s] = X[m.edge_ids(n, e)].mean(0)

    def grow(self, V):
        self.lo, self.hi = np.minimum(self.lo, V.min(0)), np.maximum(self.hi, V.max(0))

    def nylon(self):
        sc, col, m, X, c = self.sc, self.col, self.m, self.X, self.c
        sc.mat("shell", "nylon", col["shell"], seed=1, rough=col["rough"], sheen=col["sheen"], spec=col["spec"], crinkle=col["crinkle"], wrinkle=col["wrinkle"], cull=True)
        sc.mat("lining", "nylon", col["lining"], seed=2, rough=0.5, sheen=0.05, crinkle=0.7, cull=True)
        V, T, C, pid = surface(m, X, SHELL, 1, 0.10)
        if col["gather"]:
            V = gather(m, V, T, C - pid[:, None, None] * np.array([37.0, 91.0]), pid, vnormal(V, T), col["gather"], col["gather_lam"],
                       col["gather_reach"], c.seed, dict(band=0.6, pk=0.5))
        sc.mats["shell_near"] = {k: v for k, v in sc.mats["shell"].items() if k != "cull"}
        sc.mats["lining_near"] = {k: v for k, v in sc.mats["lining"].items() if k != "cull"}
        sc.mesh("shell", V, T, ["shell", "shell_near"], mi=seen(V, T, m, X).astype(int), cm=C)
        self.grow(V)
        Vs, Ts = V, T
        V, T, C, pid = surface(m, X, LINING, 1, 0.05)
        V = tuck(V, T, Vs, Ts, where=in_front(m, pid))
        # beside the zip the inner layer is made of shell cloth and seen from both sides, so no light comes through there
        x = (C - pid[:, None, None] * np.array([37.0, 91.0])).mean(1)[:, 0]
        near = np.isin(pid, [m.names.index(n) for n in ("frontR", "frontL")]) & (np.abs(x) < c.zx + c.band)
        sc.mesh("lining", V, T, ["lining", "shell_near", "lining_near"], mi=np.where(near, 1, np.where(seen(V, T, m, X), 2, 0)), cm=C)

    def zip(self):
        sc, col, m, X, look, c = self.sc, self.col, self.m, self.X, self.look, self.c
        zips = [n for n in m.names if n.startswith("zip")]
        if not zips:
            return
        sc.mat("tape", "tape", col["tape"], seed=3)
        V, T, C, _ = surface(m, X, SINGLE, 2, 0.0, only=zips)
        sc.mesh("tape", V, T, "tape", cm=C)
        sc.mat("teeth", "plastic", col["teeth"], rough=0.35)
        parts, frames = [], {}
        for s, sg in (("R", 1), ("L", -1)):
            runs = [("zip" + s, "cB", False), ("zip" + s, "cT", True)] + ([("zipc" + s, "cT", True)] if "zipc" + s in m.names else [])
            for n, e, op in runs:
                ids = m.edge_ids(n, e)
                uv = m.meshes[n]["uv"][m.meshes[n]["edges"][e]]
                o = np.argsort(uv[:, 1])
                P, N = X[ids[o]], look.N[SINGLE][ids[o]]
                parts.append(trims.zip_teeth(P, N, sg, open_=op))
                frames[n, e] = (P, N)
        P, N = frames["zipR", "cB"]
        p, up, out, right = trims.line_frame(P, N, 0.4)
        if right[:, 0].mean() < 0:
            right = -right
        i = -2
        V, T = trims.join_meshes(parts)
        sc.mesh("teeth", V, T, "teeth")
        sc.mat("metal", "metal", col["metal"], rough=0.3)
        sc.mesh("slider", *trims.slider(p[i], up[i], out[i], right[i]), "metal")
        if col["tab"]:
            sc.mat("tab", "plastic", col["tab"], rough=0.45)
        sc.mesh("tab", *trims.pull_tab(p[i], up[i], out[i], right[i], swing=0.10, over=(p, out)), "tab" if col["tab"] else "metal")
        # the little box at the bottom of the zip
        V, T = trims.superbox((0.42, 0.55, 0.16), 0.4, 16, 8)
        sc.mesh("box", *trims.stamp(V, T, (p[1] + out[1] * 0.1)[None], right[1][None], up[1][None], out[1][None]), "teeth")

    def cuffs(self):
        sc, col, look, c = self.sc, self.col, self.look, self.c
        if not c.cuff:
            return
        rng = np.random.default_rng(c.seed + 77)
        sc.mat("cuff", "knit", col["cuff"], seed=4, pitch=0.5)
        for s in "RL":
            hm, SL = c.hem_w, c.SL
            nu, nv = 300, 14
            u = np.linspace(-hm, hm, nu + 1)[:-1]
            v = np.linspace(-SL - 0.02, -SL - c.cuff + 0.02, nv)
            U, Vv = np.meshgrid(u, v)
            P, _ = look("cuff" + s, np.stack([U.ravel(), Vv.ravel()], 1), SINGLE)
            P = P.reshape(nv, nu, 3)
            ker = np.ones(15) / 15                                       # knit is springy: no cloth-solver jitter in it
            P = np.stack([np.stack([np.convolve(np.r_[r[-7:, k], r[:, k], r[:7, k]], ker, "valid") for k in range(3)], 1) for r in P])
            # it closes in towards the wrist and is never a perfect ring
            ctr = P.mean(1, keepdims=True)
            w = np.linspace(0, 1, nv)[:, None, None]
            th = np.linspace(0, 2 * np.pi, nu, endpoint=False)[None, :, None]
            a1, a2, a3 = rng.uniform(0, 2 * np.pi, 3)
            k = 1 - 0.10 * w ** 1.4 + 0.035 * w * np.sin(2 * th + a1) + 0.022 * np.sin(3 * th + a2) * w + 0.012 * np.sin(5 * th + 6 * w + a3)
            P = ctr + (P - ctr) * k
            V, Q, UV, pitch = trims.knit_cuff(P, u, v, ribs=c.ribs)
            sc.mesh("cuff" + s, V, Q, "cuff", cm=UV)
            self.ends[s] = P[-1].mean(0)
            self.grow(V)
        sc.mats["cuff"]["pitch"] = float(pitch)

    def bindings(self, cuffs=True, hem=True, half=0.60, thick=0.30, mat="bind", collar=False):
        """elastic tape folded over the raw edges. Returns the edge lines"""
        from scipy.spatial import cKDTree
        from pile import binding
        sc, m, X, look, c = self.sc, self.m, self.X, self.look, self.c
        lines = []

        def bind(ids, closed, inward, k):
            P, N = smooth_line(X[ids], 11, closed), trims.unit(smooth_line(look.N[SHELL][ids], 11, closed))
            q = np.vstack([P, P[:1]]) if closed else P
            q = trims.resample(q, max(40, int(np.linalg.norm(np.diff(q, axis=0), axis=1).sum() / 0.12)))
            q = q[:-1] if closed else q
            N, D = edge_frame(q, N[cKDTree(P).query(q)[1]], closed, inward)
            V, Q, U = binding(q, N, D, half, thick, closed=closed)
            sc.mesh(f"bind{k}", V, Q, mat, cm=U)
            self.grow(V)
            lines.append(q)
        if cuffs:
            for k, s in enumerate("RL"):
                n = "sleeve" + s
                near = np.argsort(np.abs(m.meshes[n]["uv"][:, 1] + c.SL - 4))[:200]
                bind(m.edge_ids(n, "hem")[:-1], True, X[m.vid(n, near, SHELL)].mean(0), k)
        if hem:
            ids = np.concatenate([m.edge_ids("frontR", "hem"), m.edge_ids("back", "hem")[::-1][1:], m.edge_ids("frontL", "hem")[1:]])
            bind(ids, False, X[ids].mean(0) + [0, 0, 10], 2)
        if collar and "collar" in m.names:
            ids = m.edge_ids("collar", "top")
            bind(ids, False, X[ids].mean(0) - [0, 0, 10], 3)
        return lines

    def stitches(self, r=0.024):
        """sewing thread on every line that shows"""
        sc, col, m, X, look, c = self.sc, self.col, self.m, self.X, self.look, self.c
        if not col["thread"]:
            return
        sts = []
        for n in m.names:
            ms = m.meshes[n]
            if not c.g.pieces[n].quilted:
                continue
            for k in ms["lines"]:
                ids = m.line_ids(n, k)
                P, N = X[ids], look.N[SHELL][ids]
                s_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
                keep = np.concatenate([[True], np.diff(s_) > 1e-6])
                if keep.sum() < 4:
                    continue
                q = np.linspace(0, s_[-1], max(4, int(s_[-1] / 0.22)))         # the needle pulls the line straight
                P = np.stack([np.interp(q, s_[keep], P[keep, a]) for a in range(3)], 1)
                N = np.stack([np.interp(q, s_[keep], N[keep, a]) for a in range(3)], 1)
                sts.append(trims.stitches(P, N, step=0.33, gap=0.20, lift=0.035))
        if sts:
            sc.mat("thread", "thread", col["thread"])
            sc.curves("stitches", np.concatenate(sts), r, "thread")
            sc.objs[-1]["taper"] = "both"

    def hanger(self):
        sc, col, c = self.sc, self.col, self.c
        sc.mat("wood", "wood", col["wood"], dark=col["wood_dark"])
        sc.mat("steel", "metal", "#bfc2c5", rough=0.24)
        c.hanger_caps()
        z0, z1 = c.hang_z[0] + 0.9, c.hang_z[1] + 1.5
        V, T, zt = trims.hanger(c.hanger + 1.0, z0 + 0.35, z1 - 0.2, y=0.2)
        sc.mesh("hanger", V, T, "wood")
        w, f, cap, rail, ztop = trims.hook(zt, y=0.2, stem=c.hook_stem)
        sc.mesh("hook", *w, "steel")
        sc.mesh("ferrule", *f, "steel")
        sc.mesh("hooktip", *cap, "steel")
        self.hi[2] = max(self.hi[2], ztop)
        self.info["rail"] = rail

    def done(self):
        self.info.update(lo=self.lo, hi=self.hi, ends=self.ends)
        return self.sc, self.info


def dress(c, m, X, folder, colors, hung=True, name=None):
    """c: puffer.Coat, colors: dict of cloth colours and settings"""
    if colors.get("cloth") == "fleece":
        import teddy
        return teddy.dress(c, m, X, folder, colors, hung, name)
    if colors.get("cloth") == "parka":
        import parka
        return parka.dress(c, m, X, folder, colors, hung, name)
    d = Dresser(c, m, X, folder, colors, name)
    d.nylon(); d.zip(); d.cuffs(); d.stitches()
    if d.col.get("bind"):
        d.sc.mat("bind", "knit", d.col["bind"], seed=6, pitch=0.16)
        d.bindings(half=0.62, thick=0.24)
    if hung:
        d.hanger()
    return d.done()


def measure(c, m, X):
    """what a tape measure would say, cm"""
    look = Look(m, X)

    def path(piece, uvs, layer=SHELL):
        return look(piece, uvs, layer)[0]

    def tape(P, w=9):
        """length of a tape laid over the tops of the tubes"""
        d = np.linalg.norm(np.diff(P, axis=0), axis=1)
        return d.sum()
    # points where the stitch lines cross the middle of the back, then straight between them
    lv = [-c.L + 0.05] + list(c.levels) + [-0.05]
    P = path("back", [[0.0, y] for y in sorted(set(lv))])
    back = tape(P)
    sp = np.array(c.sp)
    # shoulder: centre back neck to shoulder point along the shoulder seam, then down the sleeve over its stitch lines
    a = path("back", [[0.0, -0.05]])[0]
    b = path("back", [[c.nb, c.sn - 0.05]])[0]
    s = path("sleeveR", [[0.0, -0.05]])[0]
    ys = [-0.05] + sorted(c.sl_levels, reverse=True) + [-c.SL + 0.05]
    Q = path("sleeveR", [[0.0, y] for y in ys])
    sleeve = np.linalg.norm(b - a) + np.linalg.norm(s - b) + tape(Q) + (c.cuff if c.cuff else 0)
    # half the girth under the arms, laid flat
    y = c.ap[1] - 1.0
    g = 0.0
    if c.levels:
        k = int(np.argmin([abs(q + c.rise - y) for q in c.levels]))
        for n in ("frontR", "frontL", "back"):
            ids = m.line_ids(n, f"q{k}")
            g += np.linalg.norm(np.diff(X[ids], axis=0), axis=1).sum()
        g += 2 * (c.zx + c.band)
    else:
        for n, a, b in (("frontR", 0.0, c.hw - 0.1), ("frontL", -c.hw + 0.1, 0.0), ("back", -c.hw + 0.1, c.hw - 0.1)):
            a, b = (max(a, c.zx + 0.02), b) if n == "frontR" else (a, min(b, -c.zx - 0.02)) if n == "frontL" else (a, b)
            P = path(n, np.stack([np.linspace(a, b, 24), np.full(24, y)], 1))
            g += np.linalg.norm(np.diff(P, axis=0), axis=1).sum()
        g += 2 * c.zx
    return dict(sleeve=round(float(sleeve), 1), width=round(float(g / 2), 1), back=round(float(back), 1))
