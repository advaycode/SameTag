"""A child's mitten, knitted stitch by stitch.

1. pattern()  who is knitted into whom: rounds of stitches, a thumb gusset, decreases at the tips
2. hang()     that net of stitches takes its shape: every stitch wants its own size, the wool is a bit
              stiff, the mitten was worn (so it is not flat) and now hangs from the middle of its cuff
3. loops()    each stitch becomes a real loop of yarn pulled through the one before it
4. settle()   the loops push each other into place (yarn.py)
5. spin()     plies and fibres are wound along the yarn, with loose ends (yarn.py)

Knitted from the cuff down, the way most mittens are, so the V of each stitch points at the cuff.
x right, y up, z to the viewer, centimetres. Built with the thumb on the right; the other one is
knitted again with another seed and flipped before the light is set, so the two are partners, not copies.
"""
from __future__ import annotations

import json
import os
import sys
import time

import numba as nb
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yarn import Spin, frames, resample, settle, spin, wobble, flyaways

W, H = 0.54, 0.39                       # one stitch: across, and from round to round


# ================================================================== 1. pattern
class Pattern:
    def __init__(self, front=14, cuff=12, plain=1, gusset=5, hand=(28, 30, 32, 33, 34), last=35, thumb_last=30, thumb_dec=(28, 29), rib=1):
        self.front, self.cuff = front, cuff
        self.G0 = cuff + plain
        self.RS = self.G0 + 2 * gusset                       # first round after the thumb is set aside
        n = front
        W_ = self.wales = {}                                 # name -> [first round, last round]
        self.partner = {}
        F = [("f", i) for i in range(n)]
        B = [("b", i) for i in range(n)]
        for w in F + B:
            W_[w] = [0, last]
        for side in "fb":                                    # decreases run one stitch in from each side,
            for d, r in enumerate(hand):                     # so the middle columns go straight to the tip
                for w, p in (((side, 1 + d), (side, 2 + d)), ((side, n - 2 - d), (side, n - 3 - d))):
                    W_[w][1] = r
                    self.partner[w] = p
        GL = [("gl", i) for i in range(gusset)]
        GR = [("gr", i) for i in range(gusset)]
        for i in range(gusset):
            for s in ("gl", "gr"):
                W_[(s, i)] = [self.G0 + 2 * i, thumb_last]
        self.G = GL[::-1] + GR
        # two stitches cast on across the gap, for the hand and again for the thumb
        E = [("e", 0), ("e", 1)]
        T = [("t", 0), ("t", 1)]
        W_[E[0]] = [self.RS, self.RS + 1]; self.partner[E[0]] = F[-1]
        W_[E[1]] = [self.RS, self.RS + 3]; self.partner[E[1]] = B[0]
        W_[T[0]] = [self.RS, self.RS + 1]; self.partner[T[0]] = self.G[0]
        W_[T[1]] = [self.RS, self.RS + 2]; self.partner[T[1]] = self.G[-1]
        # thumb tip: every other stitch goes, twice
        g = self.G
        for i in (1, 4, 7):
            W_[g[i]][1] = thumb_dec[0]; self.partner[g[i]] = g[i - 1]
        for i in (3, 6, 9):
            W_[g[i]][1] = thumb_dec[1]; self.partner[g[i]] = g[i - 1]
        self.last, self.thumb_last = last, thumb_last
        self.rings = []                                      # (tube, round, ordered wales)
        A = F + self.G + B
        for r in range(self.RS):
            self.rings.append(("A", r, [w for w in A if W_[w][0] <= r <= W_[w][1]]))
        for r in range(self.RS, last + 1):
            self.rings.append(("B", r, [w for w in F + E + B if W_[w][0] <= r <= W_[w][1]]))
        for r in range(self.RS, thumb_last + 1):
            self.rings.append(("C", r, [w for w in self.G + T[::-1] if W_[w][0] <= r <= W_[w][1]]))
        self.order = {"A": A, "B": F + E + B, "C": self.G + T[::-1]}
        self.F, self.B, self.E, self.T = F, B, E, T
        # vertices: the line between two neighbours, once per round
        self.v0 = {}
        n = 0
        for t, r, ws in self.rings:
            self.v0[(t, r)] = (n, {w: i for i, w in enumerate(ws)}, len(ws))
            n += len(ws)
        self.crotch = n
        self.nv = n + 1
        self.rib = rib

    def tube(self, w, r):
        if r < self.RS:
            return "A"
        return "C" if w[0] in ("gl", "gr", "t") else "B"

    def alive(self, w, r):
        a, b = self.wales[w]
        return a <= r <= b

    def purl(self, w, r):
        """1x1 rib over the cuff (rib=2 gives 2x2)"""
        if r >= self.cuff or w[0] not in "fb":
            return False
        i = w[1] + (self.front if w[0] == "b" else 0)
        return (i // self.rib) % 2 == 1

    def lr(self, w, r):
        """vertices on the left and right of a stitch; also answers just outside a wale's life"""
        a, b = self.wales[w]
        if r > b and w in self.partner:
            return self.lr(self.partner[w], r)
        if r < a:
            if w[0] in "et":                                 # cast on across the gap
                r = self.RS - 1
                x = self.v0[("A", r)]
                left, right = x[0] + x[1][self.G[0]], x[0] + x[1][self.B[0]]
                near = w[1] == 0
                if w[0] == "e":
                    return (left, self.crotch) if near else (self.crotch, right)
                return (self.crotch, left) if near else (right, self.crotch)
            t = self.tube(w, r)
            o = self.order[t]
            i = o.index(w)
            n0, ix, k = self.v0[(t, r)]
            for j in range(1, len(o)):
                q = o[(i + j) % len(o)]
                if q in ix:
                    return n0 + ix[q], n0 + ix[q]
        t = self.tube(w, r)
        n0, ix, k = self.v0[(t, r)]
        i = ix[w]
        return n0 + i, n0 + (i + 1) % k


# ================================================================== 2. hang
@nb.njit(cache=True)
def _relax(X, m, E, L, K, B, KB, Tq, press, zw, kz, Rp, Rd, ext, pin, pinx, steps, damp, cap):
    n = len(X)
    V = np.zeros((n, 3))
    F = np.zeros((n, 3))
    for s in range(steps):
        F[:] = 0
        for e in range(len(E)):
            i, j = E[e, 0], E[e, 1]
            d0, d1, d2 = X[j, 0] - X[i, 0], X[j, 1] - X[i, 1], X[j, 2] - X[i, 2]
            l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2) + 1e-9
            f = K[e] * (l - L[e]) / l
            F[i, 0] += f * d0; F[i, 1] += f * d1; F[i, 2] += f * d2
            F[j, 0] -= f * d0; F[j, 1] -= f * d1; F[j, 2] -= f * d2
        for e in range(len(B)):
            i, j, k = B[e, 0], B[e, 1], B[e, 2]
            for a in range(3):
                g = KB[e] * (X[i, a] - 2 * X[j, a] + X[k, a])
                F[i, a] -= g; F[j, a] += 2 * g; F[k, a] -= g
        if press != 0.0:
            for q in range(len(Tq)):
                a, b, c = Tq[q, 0], Tq[q, 1], Tq[q, 2]
                u0, u1, u2 = X[b, 0] - X[a, 0], X[b, 1] - X[a, 1], X[b, 2] - X[a, 2]
                v0, v1, v2 = X[c, 0] - X[a, 0], X[c, 1] - X[a, 1], X[c, 2] - X[a, 2]
                n0, n1, n2 = u1 * v2 - u2 * v1, u2 * v0 - u0 * v2, u0 * v1 - u1 * v0
                for w in (a, b, c):
                    F[w, 0] += press * n0; F[w, 1] += press * n1; F[w, 2] += press * n2
        for i in range(n):
            o = X[i, 2] - zw[i, 1]
            if o > zw[i, 0]:
                F[i, 2] -= kz * (o - zw[i, 0])
            elif o < -zw[i, 0]:
                F[i, 2] -= kz * (o + zw[i, 0])
            for a in range(3):
                F[i, a] += ext[i, a]
        for q in range(len(Rp)):
            i, j = Rp[q, 0], Rp[q, 1]
            d0, d1, d2 = X[j, 0] - X[i, 0], X[j, 1] - X[i, 1], X[j, 2] - X[i, 2]
            l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2) + 1e-9
            if l < Rd:
                f = 0.15 * (l - Rd) / l
                F[i, 0] += f * d0; F[i, 1] += f * d1; F[i, 2] += f * d2
                F[j, 0] -= f * d0; F[j, 1] -= f * d1; F[j, 2] -= f * d2
        for q in range(len(pin)):
            for a in range(3):
                F[pin[q], a] += 0.4 * (pinx[q, a] - X[pin[q], a])
        for i in range(n):
            sp = 0.0
            for a in range(3):
                V[i, a] = damp * V[i, a] + F[i, a]
                sp += V[i, a] ** 2
            sp = np.sqrt(sp)
            k = cap / sp if sp > cap else 1.0
            for a in range(3):
                V[i, a] *= k
                X[i, a] += V[i, a]
    return X


def oval(s, a, b, p=2.6):
    """point at share s of the way round a flattened tube, starting at its left end, front first"""
    t = np.linspace(0, 2 * np.pi, 721)
    x = -np.sign(np.cos(t)) * np.abs(np.cos(t)) ** (2 / p) * a
    z = np.sign(np.sin(t)) * np.abs(np.sin(t)) ** (2 / p) * b
    d = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(z)))]
    d /= d[-1]
    return np.interp(s % 1, d, x), np.interp(s % 1, d, z), None


class Shape:
    """how this one mitten hangs: numbers that differ between the left and the right"""

    def __init__(self, seed=1, thumb=26.0, lean=0.0, depth=1.18, press=0.0006, dents=0.10, tip=0.0, cuff_w=0.80, swing=0.0, creases=0.00018):
        self.seed, self.thumb, self.lean, self.depth, self.press, self.dents = seed, thumb, lean, depth, press, dents
        self.tip, self.cuff_w, self.swing, self.creases = tip, cuff_w, swing, creases


def hang(P, S, steps=14000, verbose=False):
    rng = np.random.default_rng(S.seed)
    X = np.zeros((P.nv, 3))
    th = np.radians(S.thumb)
    full = P.front * 2 * W
    k_c, k_p = 1.28 * S.cuff_w, 0.72 * S.cuff_w
    if P.rib == 2:
        k_c = k_p = S.cuff_w

    def width(w, r):
        if r < P.cuff:
            f = k_p if P.purl(w, r) else k_c
            t = np.clip((r - (P.cuff - 3)) / 3.0, 0, 1) * 0.5
            u = np.clip((2 - r) / 3.0, 0, 1) * 0.10          # the cast-on edge is a little looser
            return W * (f * (1 - t) + t + u)
        if r == P.cuff:
            return W * 0.90
        return W

    # ---- first guess
    for t, r, ws in P.rings:
        n0, ix, k = P.v0[(t, r)]
        wd = np.array([width(w, r) for w in ws])
        c = np.r_[0, np.cumsum(wd)]
        per = c[-1]
        y = -r * H
        if t in "AB":
            shift = max(0.0, per - full) / 4 if t == "A" and r >= P.G0 else 0.0
            b = min(S.depth, per / 7)
            a = max((per / 2 - b * 0.9) / 1.93, 0.12)
            s = (c[:-1]) / per
            x, z, _ = oval(s, a, b)
            X[n0:n0 + k] = np.c_[x + shift, np.full(k, y), z]
        else:
            # thumb: a small tube heading down and out
            j = r - P.RS
            b = min(0.8, per / 6)
            a = max((per / 2 - b * 0.9) / 1.93, 0.12)
            s = c[:-1] / per
            x, z, _ = oval(s, a, b)
            base = np.array([full / 4 + 0.9, -(P.RS - 1) * H])
            d = np.array([np.sin(th), -np.cos(th)])
            e = np.array([np.cos(th), np.sin(th)])
            q = base + d * (j + 1) * H
            X[n0:n0 + k] = np.c_[q[0] + e[0] * x, q[1] + e[1] * x, z]
    n0, ix, k = P.v0[("A", P.RS - 1)]
    X[P.crotch] = 0.5 * (X[n0 + ix[P.G[0]]] + X[n0 + ix[P.B[0]]]) + [-0.05, -0.1, 0]
    # ---- springs
    E, L, K, Bq, KB, tri = {}, [], [], [], [], []

    def edge(i, j, l, k_):
        if i == j:
            return
        a = (min(i, j), max(i, j))
        if a in E:
            return
        E[a] = len(L)
        L.append(l); K.append(k_)

    for t, r, ws in P.rings:
        n0, ix, kk = P.v0[(t, r)]
        for w in ws:
            l, rr = P.lr(w, r)
            edge(l, rr, width(w, r), 0.10)
        for i in range(kk):
            Bq.append((n0 + (i - 1) % kk, n0 + i, n0 + (i + 1) % kk)); KB.append(0.010 if r >= P.cuff else 0.006)
    for t, r, ws in P.rings:
        for w in ws:
            a, b = P.lr(w, r)
            hh = H * (1.02 if r < P.cuff else 1.0)
            if P.alive(w, r + 1):
                c, d = P.lr(w, r + 1)
                edge(a, c, hh, 0.12); edge(b, d, hh, 0.12)
                g = np.hypot(hh, 0.5 * (width(w, r) + width(w, r + 1)))
                edge(a, d, g, 0.025); edge(b, c, g, 0.025)
                tri += [(a, c, b), (b, c, d)]
            elif r + 1 <= (P.last if t in "AB" else P.thumb_last) and w in P.partner:
                c, d = P.lr(P.partner[w], r + 1)            # folds into its neighbour
                m = d if w not in (P.E[0], P.T[0]) or True else c
                right = P.order[P.tube(w, r + 1)]
                m = d if right.index(P.partner[w]) < right.index(w) else c
                edge(a, m, hh, 0.10); edge(b, m, hh, 0.10)
                tri += [(a, m, b)]
            if not P.alive(w, r - 1) and r > 0:
                c, d = P.lr(w, r - 1)
                edge(a, c, hh, 0.10); edge(b, d, hh, 0.10)
                tri += [(c, a, b)] if c == d else [(c, a, d), (d, a, b)]
    for wl in P.wales:                                       # stiffness along every column
        a0, b0 = P.wales[wl]
        ls = [P.lr(wl, r)[0] for r in range(a0, b0 + 1)]
        for i in range(1, len(ls) - 1):
            if len({ls[i - 1], ls[i], ls[i + 1]}) == 3:
                Bq.append((ls[i - 1], ls[i], ls[i + 1])); KB.append(0.012 if a0 + i > P.cuff else 0.016)
    # tips: the last stitches are drawn together on the yarn tail
    for t, r in (("B", P.last), ("C", P.thumb_last)):
        n0, ix, kk = P.v0[(t, r)]
        for i in range(kk):
            for j in range(i + 1, kk):
                edge(n0 + i, n0 + j, 0.20, 0.03)
    E_ = np.array(list(E), np.int64)
    L_, K_ = np.array(L), np.array(K)
    Bq, KB, tri = np.array(Bq, np.int64), np.array(KB), np.array(tri, np.int64)
    # hand-knitting is never even: rounds and stitches differ
    L_ = L_ * (1 + 0.035 * rng.standard_normal(len(L_)))
    # how far it stands off its middle plane
    row = np.zeros(P.nv); tube = np.zeros(P.nv, int); fr = np.zeros(P.nv)
    for t, r, ws in P.rings:
        n0, ix, kk = P.v0[(t, r)]
        row[n0:n0 + kk] = r
        tube[n0:n0 + kk] = "ABC".index(t)
    row[P.crotch] = P.RS - 1
    from scipy.interpolate import RegularGridInterpolator
    lo = rng.standard_normal((7, 9)) * S.dents
    dent = RegularGridInterpolator((np.linspace(-20, 1, 7), np.linspace(-7, 9, 9)), lo, method="cubic", bounds_error=False, fill_value=0.0)
    d0 = np.interp(row, [0, 3, P.cuff - 1, P.cuff + 4, P.RS + 1, P.last - 5, P.last], np.array([1.0, 0.95, 0.92, 1.0, 1.04, 0.86, 0.25]) * S.depth)
    d0 = np.where(tube == 2, np.interp(row, [P.RS, P.thumb_last - 3, P.thumb_last], [0.98, 0.86, 0.30]), d0)
    zoff = np.interp(row, [0, P.cuff, P.RS, P.last], [0, 0.0, 0.05, S.tip])
    zw = np.stack([d0 * (1 + dent(np.c_[X[:, 1], X[:, 0]])), zoff], 1)
    # the loop sits on the back edge, in the middle; it lifts that edge a little
    n0, ix, kk = P.v0[("A", 0)]
    top = np.argsort(np.abs(X[n0:n0 + kk, 0]) + 10 * (X[n0:n0 + kk, 2] > 0))[:3] + n0
    pin = np.array(top, np.int64)
    pinx = X[top].copy()
    pinx[:, 1] += [0.16, 0.10, 0.10]
    pinx[:, 0] *= 0.9
    m = np.ones(P.nv)
    X[:, 0] += np.tan(np.radians(S.lean)) * X[:, 1]
    from scipy.spatial import cKDTree
    X0 = X.copy()
    # what pulls on it: its own weight, the way the thumb was left, and soft creases from being worn
    ext = np.zeros((P.nv, 3))
    ext[:, 1] = -0.00004
    ext[tube == 2, 0] += S.swing * 0.00004
    ext[tube == 2, 1] += S.swing * 0.00002
    gy, gx = np.linspace(-16, 1, 10), np.linspace(-7, 9, 9)
    cr = RegularGridInterpolator((gy, gx), rng.standard_normal((10, 9)), method="cubic", bounds_error=False, fill_value=0.0)
    ext[:, 2] += S.creases * cr(np.c_[X[:, 1], X[:, 0]]) * np.where(row < 2, 0.3, 1.0)
    for it in range(14):
        # pairs that must not touch: thumb against hand, front against back
        pr = cKDTree(X).query_pairs(0.55, output_type="ndarray")
        far = np.linalg.norm(X0[pr[:, 0]] - X0[pr[:, 1]], axis=1) > 0.75
        sep = (tube[pr[:, 0]] + tube[pr[:, 1]] == 3) & (np.minimum(row[pr[:, 0]], row[pr[:, 1]]) > P.RS + 1)
        pr = pr[far | sep].astype(np.int64)
        if len(pr) == 0:
            pr = np.zeros((0, 2), np.int64)
        X = _relax(X, m, E_, L_, K_, Bq, KB, tri, S.press, zw, 0.06, pr, 0.46, ext, pin, pinx, steps // 14, 0.93, 0.02)
    if verbose:
        l = np.linalg.norm(X[E_[:, 0]] - X[E_[:, 1]], axis=1)
        print("stitch sizes against their own %:", np.percentile((l / L_ - 1) * 100, [1, 10, 50, 90, 99]).round(1))
    P.tri = tri
    # outward normals
    N = np.zeros_like(X)
    f = np.cross(X[tri[:, 1]] - X[tri[:, 0]], X[tri[:, 2]] - X[tri[:, 0]])
    for a in range(3):
        np.add.at(N, tri[:, a], f)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    return X, N


# ================================================================== 3. loops
def catmull(p, t):
    """p (4,...,3), t (...)"""
    t = t[..., None]
    return 0.5 * (2 * p[1] + (p[2] - p[0]) * t + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * t ** 2 + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * t ** 3)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Cloth:
    """position on the hanging mitten for wale w, across x in -.5...5, at fractional round q"""

    def __init__(self, P, X, N):
        self.P, self.X, self.N = P, X, N
        self.tabs = {}
        for w in P.wales:
            a, b = P.wales[w]
            end = P.last if P.tube(w, 99) == "B" else P.thumb_last
            rows = np.arange(-2, end + 4)
            pl, pr, nl, nr = (np.zeros((len(rows), 3)) for _ in range(4))
            for i, r in enumerate(rows):
                rr = int(np.clip(r, max(0, a - 1) if a else 0, end))
                l, g = P.lr(w, rr)
                pl[i], pr[i], nl[i], nr[i] = X[l], X[g], N[l], N[g]
            # beyond the cast-on edge carry straight on; past the tip run together to a point
            k0 = 2
            for i in (1, 0):
                pl[i], pr[i] = 2 * pl[i + 1] - pl[i + 2], 2 * pr[i + 1] - pr[i + 2]
            tube = "B" if P.tube(w, 99) == "B" else "C"
            n0, ix, k = P.v0[(tube, end)]
            c = X[n0:n0 + k].mean(0)
            n1, ix1, k1 = P.v0[(tube, end - 3)]
            ax = c - X[n1:n1 + k1].mean(0); ax /= np.linalg.norm(ax)
            for j, i in enumerate(range(end + 3, len(rows))):
                s = [0.42, 0.16, 0.05][min(j, 2)]
                for q in (pl, pr):
                    q[i] = c + (q[end + 2] - c) * s + ax * [0.10, 0.02, -0.12][min(j, 2)]
            self.tabs[w] = (pl, pr, nl, nr)

    def __call__(self, w, x, q):
        pl, pr, nl, nr = self.tabs[w]
        f = np.clip(q + 2, 1, len(pl) - 2.001)
        i = f.astype(int)
        t = f - i
        ii = np.stack([i - 1, i, i + 1, i + 2])
        a, b = catmull(pl[ii], t), catmull(pr[ii], t)
        na = nl[i] * (1 - t)[:, None] + nl[i + 1] * t[:, None]
        nb_ = nr[i] * (1 - t)[:, None] + nr[i + 1] * t[:, None]
        na /= np.linalg.norm(na, axis=1, keepdims=True) + 1e-9
        nb_ /= np.linalg.norm(nb_, axis=1, keepdims=True) + 1e-9
        s = (x + 0.5)[:, None]
        e = b - a
        c1 = a + e / 3 - na * ((e / 3) * na).sum(1, keepdims=True)
        c2 = b - e / 3 + nb_ * ((e / 3) * nb_).sum(1, keepdims=True)
        p = (1 - s) ** 3 * a + 3 * (1 - s) ** 2 * s * c1 + 3 * (1 - s) * s ** 2 * c2 + s ** 3 * b
        n = na * (1 - s) + nb_ * s
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        return p, n


def loops(P, X, N, seed=1, M=24, a=0.24, b=0.80, yc=0.52, c=0.088, ridge=0.17, jit=0.05):
    rng = np.random.default_rng(seed + 100)
    C = Cloth(P, X, N)
    u = np.linspace(-np.pi, np.pi, M, endpoint=False)
    pts, nxt, info, off = [], [], [], 0
    for t, r, ws in P.rings:
        ring = []
        k = len(ws)
        big = 1 + 0.02 * rng.standard_normal()                       # this round was knitted looser or tighter
        for i, w in enumerate(ws):
            s0 = -1.0 if P.purl(w, r) else 1.0
            s1 = -1.0 if P.purl(w, r + 1) else 1.0
            sl = -1.0 if P.purl(ws[i - 1], r) else 1.0
            sr = -1.0 if P.purl(ws[(i + 1) % k], r) else 1.0
            aa = a * (1 + jit * rng.standard_normal())
            bb = b * big * (1 + 0.6 * jit * rng.standard_normal())
            x = u / (2 * np.pi) + aa * np.sin(2 * u) + 0.02 * rng.standard_normal() * np.cos(u / 2) ** 2
            q = r + yc + bb * np.cos(u)
            au = np.abs(u)
            s = s1 + (s0 - s1) * smooth(au, 0.9, 2.1)
            f = smooth(au, 2.3, np.pi) * 0.5
            s = s * (1 - f) + np.where(u < 0, sl, sr) * f
            z = -c * np.cos(2 * u) * s
            xc = np.clip(x, -0.62, 0.62)
            p, n = C(w, np.clip(xc, -0.5, 0.5), q)
            over = xc - np.clip(xc, -0.5, 0.5)
            if np.any(over != 0):
                p2, _ = C(w, np.clip(xc, -0.5, 0.5) - np.sign(over) * 0.1, q)
                p = p + (p - p2) * (np.abs(over) / 0.1)[:, None]
            if r < P.cuff + 1:                                        # ribs: plain columns stand up, purl columns sink
                up = (s0 if r < P.cuff else 1.0) * ridge * np.cos(np.pi * np.clip(x, -0.5, 0.5))
                up = up * (1 - smooth(q, P.cuff - 1.2, P.cuff + 0.6))
                z = z * 1.0 + up
            ring.append(p + n * z[:, None])
        p = np.vstack(ring)
        m = len(p)
        pts.append(p)
        nxt.append(np.r_[np.arange(1, m), 0] + off)
        info.append((t, r, off, m))
        off += m
    return np.vstack(pts), np.concatenate(nxt), info


def rope(path, up, out, turns, strands=2, off=0.08, closed=True, phase=0.0):
    """strands laid round each other along a line; up and out are the two directions across it"""
    n = len(path)
    a = 2 * np.pi * turns * np.arange(n) / (n if closed else n - 1) + phase
    r = []
    for k in range(strands):
        q = a + 2 * np.pi * k / strands
        r.append(path + out * (np.cos(q) * off)[:, None] + up * (np.sin(q) * off)[:, None])
    return r


class Yarns:
    def __init__(self):
        self.P, self.n, self.kind, self.off = [], [], [], 0

    def add(self, p, closed, kind):
        m = len(p)
        self.P.append(p)
        self.n.append(np.r_[np.arange(1, m), 0 if closed else -1 - self.off] + self.off)
        self.kind.append((self.off, m, closed, kind))
        self.off += m

    def arrays(self):
        return np.vstack(self.P), np.concatenate(self.n)


def knit(P, S, seed=1):
    """everything that is yarn in one mitten, settled: list of (points, closed, kind)"""
    X, N = hang(P, S)
    Q, nx, info = loops(P, X, N, seed)
    C = Cloth(P, X, N)
    Y = Yarns()
    for t, r, o, m in info:
        Y.add(Q[o:o + m], True, "knit")
    # cast-on edge: two strands wrapped round each other through the first round
    ws = P.rings[0][2]
    xs = (np.arange(10) + 0.5) / 10 - 0.5
    path, nor = [], []
    for w in ws:
        p, n = C(w, xs, np.full(10, -0.27))
        up = (-1.0 if P.purl(w, 0) else 1.0) * 0.05 * np.cos(np.pi * xs)
        path.append(p + n * up[:, None]); nor.append(n)
    path, nor = np.vstack(path), np.vstack(nor)
    tg = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    tg /= np.linalg.norm(tg, axis=1, keepdims=True)
    up = np.cross(nor, tg)
    for p in rope(path, up, nor, len(ws) / 2, off=0.078, phase=0.6):
        Y.add(p, True, "edge")
    # the tail that closes each tip, pulled tight through the last stitches
    for tube, end in (("B", P.last), ("C", P.thumb_last)):
        ws = [x for x in P.rings if x[0] == tube and x[1] == end][0][2]
        c = np.vstack([C(w, np.array([-0.25, 0.25]), np.full(2, end + 1.05))[0] for w in ws])
        Y.add(resample(c, 0.05, True)[0], True, "tail")
    P0, nxt = Y.arrays()
    ka = np.full(len(P0), 0.004)
    for o, m, cl, k in Y.kind:
        if k != "knit":
            ka[o:o + m] = 0.012
    Z = settle(P0, nxt, 0.074, steps=500, ka=ka, kb=0.12)
    out = [(Z[o:o + m], cl, k) for o, m, cl, k in Y.kind]
    # a short loop of doubled yarn, sewn inside the back edge
    rng = np.random.default_rng(seed + 7)
    n0, ix, k = P.v0[("A", 0)]
    ring = X[n0:n0 + k]
    j = int(np.argmin(np.abs(ring[:, 0]) + 10 * (ring[:, 2] > 0)))
    e = ring[j]
    j_ = rng.normal(0, 0.03, 8)
    K = np.array([[-0.20, -1.3, 0.34], [-0.21, -0.55, 0.33], [-0.23 + j_[0], 0.05, 0.27], [-0.27 + j_[1], 0.42, 0.20], [-0.17 + j_[2], 0.78, 0.14],
                  [0.0 + j_[3], 0.94, 0.12], [0.18 + j_[4], 0.76, 0.14], [0.26 + j_[5], 0.40, 0.20], [0.20 + j_[6], 0.02, 0.27], [0.17, -0.6, 0.33], [0.16, -1.3, 0.34]]) + e
    path = resample(K, 0.03)[0]
    T, U, V = frames(path)
    L = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
    for p in rope(path, U, V, L / 0.78, off=0.086, closed=False):
        out.append((p, False, "loop"))
    apex = path[np.argmax(path[:, 1])]
    # a dark lining just inside, so no daylight shows through the gaps between stitches
    row = np.zeros(P.nv)
    for t, r, w_ in P.rings:
        a, ix, k = P.v0[(t, r)]
        row[a:a + k] = r
    row[P.crotch] = P.RS
    n0, ix, k0 = P.v0[("A", 0)]
    n1, ix1, k1 = P.v0[("A", 1)]
    zm = X[P.tri][:, :, 2].mean(1)
    V = X - N * 0.17
    V[n0:n0 + k0] = V[n0:n0 + k0] * 0.55 + V[n1:n1 + k1] * 0.45
    tri = P.tri[(row[P.tri] >= 1.5).all(1) | (zm > -0.25)]
    # the far edge shows above the near one: back it from behind instead
    B = X + N * 0.15
    back = P.tri[(row[P.tri] <= 3).all(1) & (zm < -0.15)]
    return out, apex, (np.vstack([V, B]), np.vstack([tri, back + len(V)]))


def visible(yarns, pp=40, r=0.115, slack=0.16):
    """which points of each yarn the viewer can see (a little generous, so nothing changes at an edge)"""
    from scipy.ndimage import maximum_filter1d, minimum_filter
    from quick import _splat
    D = [resample(p, 0.04, c)[0] for p, c, k in yarns]
    A = np.vstack(D)
    x0, y1 = A[:, 0].min() - 0.5, A[:, 1].max() + 0.5
    W_, H_ = int((A[:, 0].max() - x0 + 0.5) * pp), int((y1 - A[:, 1].min() + 0.5) * pp)
    Z = np.full((H_, W_), -1e9)
    _splat(A, np.full(len(A), r), np.ones(len(A)), W_, H_, x0, y1, float(pp), Z, np.zeros((H_, W_, 3)), np.ones((H_, W_)))
    Z = minimum_filter(Z, size=2 * int(0.13 * pp) + 1)

    def f(q):
        u = np.clip(((q[:, 0] - x0) * pp).astype(int), 0, W_ - 1)
        v = np.clip(((y1 - q[:, 1]) * pp).astype(int), 0, H_ - 1)
        m = q[:, 2] + r + slack >= Z[v, u]
        return maximum_filter1d(m.astype(np.uint8), 9, mode="nearest") > 0
    return f


def fibres(yarns, f, seed=1, R=0.112, count=30, ds=0.04, fuzz=44, flip=False, pitch=1.9, ply_out=0.47):
    """wind real fibres along every yarn that can be seen; the hidden back is a plain strand"""
    rng = np.random.default_rng(seed + 50)
    S = Spin()
    if flip:
        yarns = [(p * [-1, 1, 1], c, k) for p, c, k in yarns]
    seen = visible(yarns)
    for p, closed, kind in yarns:
        r = {"knit": R, "edge": 0.100, "tail": 0.09, "loop": 0.098}[kind]
        q = resample(p, 0.06, closed)[0]
        m = seen(q)
        if m.any():
            spin(S, p, r, rng, closed=closed, ds=ds, fibres=count, pitch=0.8 if kind == "loop" else pitch, single=1.3, ply_out=ply_out,
                 fuzz=fuzz, fuzz_len=(0.10, 0.40), keep=None if m.all() else seen, tone=0.10)
        idx = np.nonzero(~m)[0]
        if len(idx) > 4:
            for run in np.split(idx, np.nonzero(np.diff(idx) > 1)[0] + 1):
                if len(run) > 4:
                    S.add(q[None, run], 0.10, 0.6)
    return S.save(f)


def shapes():
    return {"l": (Shape(seed=3, swing=-1.0, lean=0.8, tip=0.10), 11), "r": (Shape(seed=8, swing=1.2, lean=-0.6, tip=-0.05, depth=1.12), 23)}


def look(yarns, pp=60, flip=False, tail=True):
    from quick import draw
    a = []
    for p, closed, kind in yarns:
        q = resample(p, 0.03, closed)[0]
        r = {"knit": 0.115, "edge": 0.098, "tail": 0.09, "loop": 0.095}[kind]
        a.append(np.c_[q, np.full(len(q), r)])
    a = np.vstack(a)
    if flip:
        a[:, 0] *= -1
    box = (a[:, 0].min() - 0.4, a[:, 0].max() + 0.4, a[:, 1].min() - 0.4, a[:, 1].max() + 0.4)
    return draw(a[:, :3], a[:, 3], box, pp)


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    which = sys.argv[2] if len(sys.argv) > 2 else "lr"
    draft = "--draft" in sys.argv
    env = os.path.join(out, "room-wool.npy")
    import room
    np.save(env, room.room(fill=0.75, window=(-0.82, 0.60, 0.46)))
    from PIL import Image
    for side in which:
        t0 = time.time()
        S, seed = shapes()[side]
        P = Pattern()
        Y, apex, (LV, LF) = knit(P, S, seed)
        flip = side == "r"
        Image.fromarray(look(Y, 60, flip)).save(os.path.join(out, "mitten-%s-lines.png" % side))
        if "--lines" in sys.argv:
            print(side, "lines", round(time.time() - t0, 1), "s")
            continue
        n = fibres(Y, os.path.join(out, "mitten-%s.npz" % side), seed, flip=flip, count=20 if draft else 34, ds=0.05 if draft else 0.036)
        np.savez(os.path.join(out, "lining-%s.npz" % side), V=LV * ([-1, 1, 1] if flip else [1, 1, 1]), F=LF)
        A = np.vstack([p for p, c, k in Y])
        x0, x1, y0, y1 = A[:, 0].min(), A[:, 0].max(), A[:, 1].min(), A[:, 1].max()
        if flip:
            x0, x1 = -x1, -x0
            apex = apex * [-1, 1, 1]
        m = 0.45
        job = {"camera": {"x0": x0 - m, "x1": x1 + m, "y0": y0 - m, "y1": y1 + m, "ppcm": 420 / (y1 - y0 + 0.24) * (1 if draft else 3)},
               "env": "room-wool.npy", "spp": 24 if draft else 64, "bounces": {"max": 6, "diffuse": 5, "transmission": 5, "glossy": 1},
               "materials": {"wool": {"kind": "wool", "color": [0.62, 0.0120, 0.0085], "gloss": 0.015}, "lining": {"kind": "plain", "color": "#6E0F0C", "rough": 1.0, "spec": 0.0}},
               "objects": [{"type": "curves", "name": "yarn", "file": "mitten-%s.npz" % side, "material": "wool"},
                           {"type": "mesh", "name": "lining", "file": "lining-%s.npz" % side, "material": "lining"}],
               "out": "mitten-%s.exr" % side, "apex": [float(v) for v in apex]}
        json.dump(job, open(os.path.join(out, "mitten-%s.json" % side), "w"), indent=1)
        print(side, "built in", round(time.time() - t0, 1), "s:", n[0], "points,", n[1], "fibres; size cm", round(x1 - x0, 1), "x", round(y1 - y0, 1), flush=True)


if __name__ == "__main__":
    main()
