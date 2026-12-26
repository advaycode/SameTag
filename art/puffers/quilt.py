"""Sewing patterns for padded coats -> meshes.

A Piece is a flat shape in centimetres (x across, y up the grain) with a named outline and named
stitch lines. A quilted piece becomes two cloth layers, shell and lining, that are one and the same
along the outline and along every stitch line and free everywhere else, so padding can be blown in
between. Pieces are sewn together along named edges.
"""
from __future__ import annotations

import os
import sys

import numpy as np
from matplotlib.path import Path
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import Delaunay, cKDTree

sys.path.insert(1, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "garments"))
from mesher import arclen, bez, join, length, line, resample, spline  # noqa: E402,F401

SHELL, LINING, SINGLE = 0, 1, 2


def _tri(q, poly, h):
    t = Delaunay(q).simplices
    ok = poly.contains_points(q[t].mean(1))
    a = q[t]
    ar = 0.5 * ((a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1]) - (a[:, 2, 0] - a[:, 0, 0]) * (a[:, 1, 1] - a[:, 0, 1]))
    ok &= np.abs(ar) > 2e-3 * h * h
    t, ar = t[ok], ar[ok]
    t[ar < 0] = t[ar < 0][:, ::-1]
    return t


class Piece:
    def __init__(self, name, edges, lines=None, quilted=True, h_scale=1.0, ease=(1.0, 1.0), ease_l=(1.0, 1.0), k=None, bend=1.0,
                 mass=1.0, shrink=None, line_shrink=0.95, fill=1.0, flip=False):
        """edges: [(name, polyline)] once round the outline. lines: {name: polyline} stitch lines.
        ease: how much bigger than the pattern the shell is cut (across, up). shrink: {edge: factor}
        how far the sewing thread draws that edge in; line_shrink the same for the stitch lines."""
        self.name = name
        self.edges = [(n, np.asarray(c, float)) for n, c in edges]
        self.lines = {k_: np.asarray(v, float) for k_, v in (lines or {}).items()}
        self.quilted, self.h_scale, self.ease, self.ease_l = quilted, h_scale, ease, ease_l
        self.k, self.bend, self.mass = k, bend, mass
        self.shrink, self.line_shrink, self.fill = dict(shrink or {}), line_shrink, fill
        self.flip = flip                                  # pattern drawn as seen from the inside

    def edge(self, n):
        return dict(self.edges)[n]

    def outline(self):
        return join(*[c for _, c in self.edges])

    def mesh(self, h, counts, rng, smooth=14):
        h = h * self.h_scale
        bpts, eidx, k = [], {}, 0
        for name, c in self.edges:
            n = counts.get((self.name, name)) or max(1, int(round(length(c) / h)))
            r = resample(c, n)
            eidx[name] = list(range(k, k + n + 1))
            bpts.append(r[:-1])
            k += n
        nb = k
        for name in eidx:
            eidx[name] = [i % nb for i in eidx[name]]
        b = np.vstack(bpts)
        ring = np.vstack([b, b[:1]])
        poly = Path(ring)
        dense = resample(ring, nb * 6)
        td, tb = cKDTree(dense), cKDTree(b)
        fixed = [p for p in b]
        lidx = {}
        for name, c in self.lines.items():
            n = max(1, int(round(length(c) / h)))
            r = resample(c, n)
            tf = cKDTree(np.array(fixed))
            ids = []
            for q, p in enumerate(r):
                end = q in (0, n)
                d, j = tf.query(p)
                if d < (0.75 if end else 0.5) * h:
                    ids.append(int(j))
                    continue
                if not end and td.query(p)[0] < 0.5 * h:
                    ids.append(int(tb.query(p)[1]))
                    continue
                ids.append(len(fixed))
                fixed.append(p)
            lidx[name] = [a for a, z in zip(ids, [None] + ids[:-1]) if a != z]
        fixed = np.array(fixed)
        nf = len(fixed)
        lo, hi = b.min(0), b.max(0)
        dy = h * np.sqrt(3) / 2
        ys = np.arange(lo[1] + dy * 0.5, hi[1], dy)
        pts = [np.stack([np.arange(lo[0] + (0.25 + 0.5 * (i % 2)) * h, hi[0], h), ], 1) for i, y in enumerate(ys)]
        pts = np.vstack([np.hstack([x, np.full_like(x, y)]) for x, y in zip(pts, ys)]) if len(ys) else np.zeros((0, 2))
        pts = pts + rng.uniform(-0.15, 0.15, pts.shape) * h
        if len(pts):
            keep = poly.contains_points(pts) & (td.query(pts)[0] > 0.66 * h)
            if nf > nb:
                keep &= cKDTree(fixed[nb:]).query(pts)[0] > 0.72 * h
            pts = pts[keep]
        allp = np.vstack([fixed, pts])
        t = _tri(allp, poly, h)
        for it in range(smooth):
            e = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
            i, j = np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]]
            cnt = np.bincount(i, minlength=len(allp))
            nx = np.stack([np.bincount(i, allp[j, a], minlength=len(allp)) for a in (0, 1)], 1) / np.maximum(cnt, 1)[:, None]
            allp[nf:] = 0.5 * allp[nf:] + 0.5 * nx[nf:]
            if it % 4 == 3:
                t = _tri(allp, poly, h)
        t = _tri(allp, poly, h)
        used = np.zeros(len(allp), bool)
        used[t.ravel()] = True
        if not used.all():
            remap = np.cumsum(used) - 1
            allp, t = allp[used], remap[t]
            eidx = {k_: [int(remap[i]) for i in v if used[i]] for k_, v in eidx.items()}
            lidx = {k_: [int(remap[i]) for i in v if used[i]] for k_, v in lidx.items()}
        bnd = np.unique(np.concatenate([np.array(v) for v in eidx.values()]))
        return dict(uv=allp, tris=t, edges={k_: np.array(v) for k_, v in eidx.items()},
                    lines={k_: np.array(v) for k_, v in lidx.items()}, bnd=bnd, h=h)


class Quilt:
    def __init__(self, name):
        self.name, self.pieces, self.seams, self.welds = name, {}, [], []

    def add(self, p):
        self.pieces[p.name] = p
        return p

    def sew(self, a, b, flip=False):
        """a, b: (piece, edge)"""
        self.seams.append((a, b, flip))

    def attach(self, piece, edge, onto, linename):
        """weld an edge of a single-layer piece to a stitch line drawn on another piece"""
        self.welds.append((piece, edge, onto, linename))

    def build(self, h, seed=1, smooth=14):
        return Built(self, h, seed, smooth)


class Built:
    """The sewn mesh at one resolution."""

    def __init__(self, g, h, seed, smooth):
        rng = np.random.default_rng(seed)
        self.g, self.h = g, h
        parent = {}

        def find(k):
            parent.setdefault(k, k)
            while parent[k] != k:
                parent[k] = parent[parent[k]]
                k = parent[k]
            return k

        for a, b, _ in g.seams:
            parent[find(a)] = find(b)
        groups = {}
        for a, b, _ in g.seams:
            for k in (a, b):
                groups.setdefault(find(k), set()).add(k)
        counts = {}
        for ks in groups.values():
            L = max(length(g.pieces[p].edge(e)) for p, e in ks)
            hs = min(g.pieces[p].h_scale for p, e in ks)
            n = max(1, int(round(L / (h * hs))))
            for k in ks:
                counts[k] = n
        self.names = list(g.pieces)
        self.meshes = {n: p.mesh(h, counts, rng, smooth) for n, p in g.pieces.items()}
        # raw numbering: piece by piece, shell layer then lining layer
        self.start, off = {}, 0
        for n in self.names:
            m = len(self.meshes[n]["uv"])
            for l in ((SHELL, LINING) if g.pieces[n].quilted else (SINGLE,)):
                self.start[n, l] = off
                off += m
        nraw = off
        ia, ib = [], []
        self.closed = {}
        for n in self.names:
            ms = self.meshes[n]
            if g.pieces[n].quilted:
                st = np.unique(np.concatenate([ms["bnd"]] + [v for k, v in ms["lines"].items()]))
                self.closed[n] = st
                ia.append(self.start[n, SHELL] + st); ib.append(self.start[n, LINING] + st)
        for (pa, ea), (pb, eb), flip in g.seams:
            a = self.raw(pa, self.meshes[pa]["edges"][ea])
            b = self.raw(pb, self.meshes[pb]["edges"][eb])
            assert len(a) == len(b), (pa, ea, len(a), pb, eb, len(b))
            ia.append(a); ib.append(b[::-1] if flip else b)
        ia, ib = np.concatenate(ia), np.concatenate(ib)
        _, lab = connected_components(coo_matrix((np.ones(len(ia)), (ia, ib)), (nraw, nraw)), directed=False)
        _, first, inv = np.unique(lab, return_index=True, return_inverse=True)
        self.inv = inv                                   # raw -> welded
        self.n = int(inv.max()) + 1
        T, R, L, P, C = [], [], [], [], []
        dens, bend, kk, sep = [], [], [], []
        for q, n in enumerate(self.names):
            p, ms = g.pieces[n], self.meshes[n]
            t, uv = ms["tris"], ms["uv"]
            for l in ((SHELL, LINING) if p.quilted else (SINGLE,)):
                tt = t[:, ::-1] if (l == LINING) != p.flip else t       # shell normals out, lining normals in
                T.append(inv[self.start[n, l] + tt])
                e = p.ease if l != LINING else p.ease_l
                r = uv[tt]
                c = r.mean(1, keepdims=True)
                s = np.stack([self._field(e[0], c[:, 0]) * np.ones(len(c)), self._field(e[1], c[:, 0]) * np.ones(len(c))], 1)[:, None, :]
                R.append(c + (r - c) * s)
                C.append(uv[tt])
                m = len(tt)
                L.append(np.full(m, l)); P.append(np.full(m, q))
                dens.append(self._field(p.mass, c[:, 0]) * np.ones(m)); bend.append(self._field(p.bend, c[:, 0]) * np.ones(m))
                kk.append(np.broadcast_to(np.asarray(p.k if p.k is not None else (1.0, 1.0, 1.0), float), (m, 3)))
                sep.append(np.full(m, 1 if p.quilted else 0))
        self.T, self.rest, self.C = np.vstack(T), np.vstack(R), np.vstack(C)
        self.layer, self.pid = np.concatenate(L), np.concatenate(P)
        self.mass, self.bend, self.k, self.sep = np.concatenate(dens), np.concatenate(bend), np.vstack(kk), np.concatenate(sep)
        self.mate = np.arange(self.n)
        self.stitched = np.zeros(self.n, bool)
        for n in self.names:
            m = len(self.meshes[n]["uv"])
            if g.pieces[n].quilted:
                a, b = inv[self.start[n, SHELL] + np.arange(m)], inv[self.start[n, LINING] + np.arange(m)]
                self.mate[a] = b; self.mate[b] = a
                self.stitched[inv[self.start[n, SHELL] + self.closed[n]]] = True
            else:
                self.stitched[inv[self.raw(n, self.meshes[n]["bnd"])]] = True
        # where each vertex sits on the pattern: piece, flat position, layer (2 = on a seam)
        self.vuv, self.vpc, self.vly = np.zeros((self.n, 2)), np.full(self.n, -1), np.full(self.n, 2)
        for q, n in enumerate(self.names):
            for l in ((SHELL, LINING) if g.pieces[n].quilted else (SINGLE,)):
                i = self.vid(n, None, l)
                self.vuv[i], self.vpc[i], self.vly[i] = self.meshes[n]["uv"], q, l
        self.vly[self.stitched] = 2
        self._threads()
        self._check()

    def _check(self):
        """sewn neighbours must have the same side out"""
        for l in (SHELL, LINING):
            s = (self.layer == l) | (self.layer == SINGLE) if l == SHELL else self.layer == l
            T = self.T[s]
            e = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]).astype(np.int64)
            _, i, c = np.unique(e[:, 0] * self.n + e[:, 1], return_inverse=True, return_counts=True)
            bad = c[i] > 1
            if bad.any():
                pid = np.tile(self.pid[s], 3)[bad]
                raise AssertionError(f"layer {l}: {bad.sum()} edges join opposite sides: {sorted({self.names[k] for k in pid})}")

    @staticmethod
    def _field(f, c):
        return f(c[:, 0], c[:, 1]) if callable(f) else float(f)

    def raw(self, piece, i, layer=None):
        l = layer if layer is not None else (SHELL if self.g.pieces[piece].quilted else SINGLE)
        return self.start[piece, l] + np.asarray(i)

    def vid(self, piece, i=None, layer=None):
        i = np.arange(len(self.meshes[piece]["uv"])) if i is None else i
        return self.inv[self.raw(piece, i, layer)]

    def edge_ids(self, piece, edge):
        return self.vid(piece, self.meshes[piece]["edges"][edge])

    def line_ids(self, piece, ln):
        return self.vid(piece, self.meshes[piece]["lines"][ln])

    def _threads(self):
        """sewing threads: every seam and stitch line, drawn in a little"""
        E, L0, F, chains = [], [], [], []
        for n in self.names:
            p, ms = self.g.pieces[n], self.meshes[n]
            runs = [(v, p.shrink[k]) for k, v in ms["edges"].items() if k in p.shrink]
            if p.line_shrink is not None:
                for k, v in ms["lines"].items():
                    f = p.shrink.get(k, p.line_shrink)
                    if f is not None:
                        runs.append((v, f))
            for v, f in runs:
                if len(v) < 2:
                    continue
                uv = ms["uv"][v]
                w = self.vid(n, v)
                L = np.linalg.norm(np.diff(uv, axis=0), axis=1)
                mid = 0.5 * (uv[1:] + uv[:-1])
                ff = f(mid[:, 0], mid[:, 1]) if callable(f) else np.full(len(L), float(f))
                E.append(np.stack([w[:-1], w[1:]], 1)); L0.append(L * ff); F.append(ff)
                chains.append(w)
        E, L0 = np.vstack(E), np.concatenate(L0)
        ok = E[:, 0] != E[:, 1]
        E, L0 = np.sort(E[ok], 1), L0[ok]
        u, i = np.unique(E, axis=0, return_inverse=True)
        self.thE = u
        self.thL = np.bincount(i.ravel(), L0) / np.bincount(i.ravel())
        # the same threads again over longer spans (see cloth._taut)
        key = u[:, 0].astype(np.int64) * self.n + u[:, 1]
        LE, LL = [], []
        for w in chains:
            a, b = np.minimum(w[:-1], w[1:]).astype(np.int64), np.maximum(w[:-1], w[1:])
            s = np.concatenate([[0], np.cumsum(np.where(a == b, 0, self.thL[np.clip(np.searchsorted(key, a * self.n + b), 0, len(key) - 1)]))])
            for d in (3, 8, 20, 50):
                k = np.arange(0, len(w) - d, max(1, d // 3))
                if len(k):
                    LE.append(np.stack([w[k], w[k + d]], 1)); LL.append(s[k + d] - s[k])
        LE, LL = np.vstack(LE), np.concatenate(LL)
        ok = LE[:, 0] != LE[:, 1]
        self.spE, self.spL = LE[ok], LL[ok]

    def place(self, fn):
        """fn(piece, uv) -> (point, outward normal) cm. Returns welded start positions."""
        x, c = np.zeros((self.n, 3)), np.zeros(self.n)
        self.base = {}
        for n in self.names:
            P, N = fn(n, self.meshes[n]["uv"])
            self.base[n] = (P, N)
            for l, s in (((SHELL, 0.22), (LINING, -0.22)) if self.g.pieces[n].quilted else ((SINGLE, 0.0),)):
                i = self.vid(n, None, l)
                np.add.at(x, i, P + N * s); np.add.at(c, i, 1)
        return x / c[:, None]

    def tri_of(self, piece, layer=None):
        s = self.pid == self.names.index(piece)
        return s if layer is None else s & (self.layer == layer)

    def transfer(self, src, X):
        """positions for this mesh from a solved mesh of the same garment at another resolution"""
        out, c = np.zeros((self.n, 3)), np.zeros(self.n)
        for n in self.names:
            uv = self.meshes[n]["uv"]
            ms = src.meshes[n]
            t, suv = ms["tris"], ms["uv"]
            tree = cKDTree(suv[t].mean(1))
            j, W = locate(uv, suv, t, tree)
            for l in ((SHELL, LINING) if self.g.pieces[n].quilted else (SINGLE,)):
                Y = X[src.vid(n, None, l)]
                P = (Y[t[j]] * W[..., None]).sum(1)
                i = self.vid(n, None, l)
                np.add.at(out, i, P); np.add.at(c, i, 1)
        return out / c[:, None]


def locate(pts, uv, t, tree=None, k=14, clamp=True):
    """triangle and barycentric weights of flat points"""
    tree = tree or cKDTree(uv[t].mean(1))
    _, j = tree.query(pts, k=min(k, len(t)))
    j = j.reshape(len(pts), -1)
    q = uv[t[j]]
    a, b, c = q[:, :, 0], q[:, :, 1], q[:, :, 2]
    d = (b[..., 0] - a[..., 0]) * (c[..., 1] - a[..., 1]) - (c[..., 0] - a[..., 0]) * (b[..., 1] - a[..., 1])
    px, py = pts[:, None, 0], pts[:, None, 1]
    u = ((px - a[..., 0]) * (c[..., 1] - a[..., 1]) - (c[..., 0] - a[..., 0]) * (py - a[..., 1])) / d
    v = ((b[..., 0] - a[..., 0]) * (py - a[..., 1]) - (px - a[..., 0]) * (b[..., 1] - a[..., 1])) / d
    w = 1 - u - v
    bad = np.maximum(0, -np.minimum(np.minimum(u, v), w))
    m = bad.argmin(1)
    r = np.arange(len(pts))
    W = np.stack([w[r, m], u[r, m], v[r, m]], 1)
    if clamp:
        W = np.clip(W, 0, None)
        W /= W.sum(1)[:, None]
    return j[r, m], W


def subdivide(V, T, C, crease, k=1, attrs=None):
    """Loop subdivision that keeps the edges listed in `crease` (m,2) sharp. C: per-corner data.
    Returns V, T, C, tag (parent triangle), crease (subdivided), attrs"""
    tag = np.arange(len(T))
    attrs = dict(attrs or {})
    crease = np.sort(np.asarray(crease, np.int64).reshape(-1, 2), 1)
    for _ in range(k):
        n = len(V)
        e = np.vstack([T[:, [1, 2]], T[:, [2, 0]], T[:, [0, 1]]])
        opp = np.concatenate([T[:, 0], T[:, 1], T[:, 2]])
        key = np.sort(e, 1).astype(np.int64)
        kk = key[:, 0] * n + key[:, 1]
        u, inv, cnt = np.unique(kk, return_inverse=True, return_counts=True)
        U = np.stack([u // n, u % n], 1)
        te = inv.reshape(3, -1).T
        m = len(U)
        sharp = np.isin(u, crease[:, 0] * n + crease[:, 1]) | (cnt != 2)
        S = np.stack([np.bincount(inv, V[opp, a], minlength=m) for a in range(3)], 1)
        E = 0.5 * (V[U[:, 0]] + V[U[:, 1]])
        s = ~sharp
        E[s] = 0.375 * (V[U[s, 0]] + V[U[s, 1]]) + 0.125 * S[s]
        i, j = np.r_[U[:, 0], U[:, 1]], np.r_[U[:, 1], U[:, 0]]
        deg = np.bincount(i, minlength=n)
        nb = np.stack([np.bincount(i, V[j, a], minlength=n) for a in range(3)], 1)
        beta = np.where(deg == 3, 3 / 16, 3 / (8 * np.maximum(deg, 1)))
        Vn = V * (1 - deg * beta)[:, None] + nb * beta[:, None]
        sU = U[sharp]
        i, j = np.r_[sU[:, 0], sU[:, 1]], np.r_[sU[:, 1], sU[:, 0]]
        sd = np.bincount(i, minlength=n)
        sb = np.stack([np.bincount(i, V[j, a], minlength=n) for a in range(3)], 1)
        two = sd == 2
        Vn[two] = 0.75 * V[two] + 0.125 * sb[two]
        Vn[sd > 2] = V[sd > 2]
        Vn[sd == 1] = V[sd == 1]
        for nme, q in attrs.items():
            attrs[nme] = np.concatenate([q, 0.5 * (q[U[:, 0]] + q[U[:, 1]])])
        V = np.vstack([Vn, E])
        ei = np.nonzero(np.isin(u, crease[:, 0] * n + crease[:, 1]))[0]
        crease = np.sort(np.vstack([np.stack([U[ei, 0], ei + n], 1), np.stack([U[ei, 1], ei + n], 1)]), 1)
        a, b, c = T.T
        bc, ca, ab = (te + n).T
        ca_, cb_, cc_ = C[:, 0], C[:, 1], C[:, 2]
        mbc, mca, mab = 0.5 * (cb_ + cc_), 0.5 * (cc_ + ca_), 0.5 * (ca_ + cb_)
        T = np.vstack([np.stack([a, ab, ca], 1), np.stack([b, bc, ab], 1), np.stack([c, ca, bc], 1), np.stack([ab, bc, ca], 1)])
        C = np.concatenate([np.stack([ca_, mab, mca], 1), np.stack([cb_, mbc, mab], 1), np.stack([cc_, mca, mbc], 1),
                            np.stack([mab, mbc, mca], 1)])
        tag = np.tile(tag, 4)
    return V, T, C, tag, crease, attrs
