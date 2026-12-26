"""Yarn: settle centre lines against each other, then spin plies and fibres along them.

Lengths are centimetres. A set of yarns is one long array of points plus `nxt` (index of the
following point, -1 at a loose end), so rounds that close on themselves need nothing special.
"""
from __future__ import annotations

import numba as nb
import numpy as np


# ------------------------------------------------------------------ settling
@nb.njit(cache=True)
def _cells(P, h):
    n = len(P)
    lo = np.array([P[:, 0].min(), P[:, 1].min(), P[:, 2].min()]) - h
    dim = np.empty(3, np.int64)
    for a in range(3):
        dim[a] = int((P[:, a].max() - lo[a]) / h) + 3
    nc = dim[0] * dim[1] * dim[2]
    cid = np.empty(n, np.int64)
    cnt = np.zeros(nc + 1, np.int64)
    for i in range(n):
        c = (int((P[i, 0] - lo[0]) / h) * dim[1] + int((P[i, 1] - lo[1]) / h)) * dim[2] + int((P[i, 2] - lo[2]) / h)
        cid[i] = c
        cnt[c + 1] += 1
    for c in range(nc):
        cnt[c + 1] += cnt[c]
    order = np.empty(n, np.int64)
    fill = cnt[:-1].copy()
    for i in range(n):
        order[fill[cid[i]]] = i
        fill[cid[i]] += 1
    return lo, dim, cnt, order


@nb.njit(cache=True)
def _pairs(P, prv, nxt, d, skip, cap):
    """every pair of points nearer than d that are not close neighbours along one yarn"""
    lo, dim, cnt, order = _cells(P, d)
    I = np.empty(cap, np.int64)
    J = np.empty(cap, np.int64)
    m = 0
    n = len(P)
    near = np.full(n, -1, np.int64)
    for i in range(n):
        near[i] = i
        a = i
        b = i
        for _ in range(skip):
            if a >= 0:
                a = prv[a]
                if a >= 0:
                    near[a] = i
            if b >= 0:
                b = nxt[b]
                if b >= 0:
                    near[b] = i
        cx, cy, cz = int((P[i, 0] - lo[0]) / d), int((P[i, 1] - lo[1]) / d), int((P[i, 2] - lo[2]) / d)
        for x in range(max(cx - 1, 0), min(cx + 2, dim[0])):
            for y in range(max(cy - 1, 0), min(cy + 2, dim[1])):
                for z in range(max(cz - 1, 0), min(cz + 2, dim[2])):
                    c = (x * dim[1] + y) * dim[2] + z
                    for q in range(cnt[c], cnt[c + 1]):
                        j = order[q]
                        if j <= i or near[j] == i:
                            continue
                        dx, dy, dz = P[i, 0] - P[j, 0], P[i, 1] - P[j, 1], P[i, 2] - P[j, 2]
                        if dx * dx + dy * dy + dz * dz < d * d and m < cap:
                            I[m] = i
                            J[m] = j
                            m += 1
    return I[:m], J[:m]


@nb.njit(cache=True)
def _forces(X, X0, prv, nxt, L, I, J, d, ks, kb, kc, ka, F):
    n = len(X)
    F[:] = 0
    for i in range(n):
        j = nxt[i]
        if j >= 0:
            e0, e1, e2 = X[j, 0] - X[i, 0], X[j, 1] - X[i, 1], X[j, 2] - X[i, 2]
            l = np.sqrt(e0 * e0 + e1 * e1 + e2 * e2) + 1e-12
            f = ks * (l - L[i]) / l
            F[i, 0] += f * e0; F[i, 1] += f * e1; F[i, 2] += f * e2
            F[j, 0] -= f * e0; F[j, 1] -= f * e1; F[j, 2] -= f * e2
            k = nxt[j]
            if k >= 0:
                for a in range(3):
                    g = kb * (X[i, a] - 2 * X[j, a] + X[k, a])
                    F[i, a] -= g
                    F[j, a] += 2 * g
                    F[k, a] -= g
        for a in range(3):
            F[i, a] += ka[i] * (X0[i, a] - X[i, a])
    for q in range(len(I)):
        i, j = I[q], J[q]
        e0, e1, e2 = X[i, 0] - X[j, 0], X[i, 1] - X[j, 1], X[i, 2] - X[j, 2]
        l2 = e0 * e0 + e1 * e1 + e2 * e2
        dd = d[i] + d[j]
        if l2 < dd * dd:
            l = np.sqrt(l2) + 1e-9
            f = kc * (dd - l) / l
            F[i, 0] += f * e0; F[i, 1] += f * e1; F[i, 2] += f * e2
            F[j, 0] -= f * e0; F[j, 1] -= f * e1; F[j, 2] -= f * e2


@nb.njit(cache=True)
def _run(X, X0, prv, nxt, L, rad, ks, kb, kc, ka, steps, damp, cap_step, skip, every):
    V = np.zeros_like(X)
    F = np.zeros_like(X)
    dmax = 2 * rad.max() + 2.5 * cap_step
    I = np.empty(0, np.int64)
    J = np.empty(0, np.int64)
    for s in range(steps):
        if s % every == 0:
            I, J = _pairs(X, prv, nxt, dmax, skip, 60 * len(X))
        _forces(X, X0, prv, nxt, L, I, J, rad, ks, kb, kc, ka, F)
        for i in range(len(X)):
            m = 0.0
            for a in range(3):
                V[i, a] = damp * V[i, a] + F[i, a]
                m += V[i, a] * V[i, a]
            m = np.sqrt(m)
            k = cap_step / m if m > cap_step else 1.0
            for a in range(3):
                V[i, a] *= k
                X[i, a] += V[i, a]
    return X


def previous(nxt):
    p = np.full(len(nxt), -1, np.int64)
    i = np.nonzero(nxt >= 0)[0]
    p[nxt[i]] = i
    return p


def settle(X, nxt, radius, length=1.0, steps=400, ks=0.25, kb=0.06, kc=0.16, ka=0.004, damp=0.86, cap=0.006, skip=None, every=4, L=None):
    """let yarns push each other apart, keep their length, straighten a little, and stay near where they began"""
    X = np.ascontiguousarray(X, np.float64).copy()
    nxt = np.asarray(nxt, np.int64)
    prv = previous(nxt)
    if L is None:
        L = np.where(nxt >= 0, np.linalg.norm(X[nxt] - X, axis=1), 0.0) * length
    rad = np.broadcast_to(np.asarray(radius, float), len(X)).copy()
    ka = np.broadcast_to(np.asarray(ka, float), len(X)).copy()
    if skip is None:
        skip = int(np.ceil(2.6 * rad.max() / np.median(L[nxt >= 0])))
    return _run(X, X.copy(), prv, nxt, L, rad, ks, kb, kc, ka, steps, damp, cap, skip, every)


# ------------------------------------------------------------------ smooth random functions
def wobble(n, step, rng, dim=1, closed=False):
    """smooth noise of about unit spread along n samples, a new value about every `step` samples"""
    from scipy.ndimage import gaussian_filter1d
    sig = max(step, 0.6) * 0.6
    if closed:
        sig = min(sig, n / 9)                             # a short round still has to come back to itself
        a = rng.standard_normal((dim, n))
        a = gaussian_filter1d(a, sig, axis=1, mode="wrap")
        a -= a.mean(1, keepdims=True) * min(1.0, 9 * sig / n)
    else:
        m = int(4 * sig) + 2
        a = rng.standard_normal((dim, n + 2 * m))
        a = gaussian_filter1d(a, sig, axis=1, mode="wrap")[:, m:m + n]
    a = a * np.sqrt(2 * np.sqrt(np.pi) * max(sig, 0.3))    # what smoothing took away
    a = np.clip(a, -2.6, 2.6)
    return a if dim > 1 else a[0]


def frames(C, closed=False):
    """tangent and two normals carried along a line without extra twist"""
    n = len(C)
    if closed:
        T = np.roll(C, -1, 0) - np.roll(C, 1, 0)
    else:
        T = np.gradient(C, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-12
    U = np.empty_like(T)
    a = np.array([0.0, 0, 1]) if abs(T[0, 2]) < 0.9 else np.array([1.0, 0, 0])
    u = a - T[0] * (a @ T[0])
    U[0] = u / np.linalg.norm(u)
    for i in range(1, n):
        # double reflection
        v1 = C[i] - C[i - 1]
        c1 = v1 @ v1 + 1e-18
        ul = U[i - 1] - (2 / c1) * (v1 @ U[i - 1]) * v1
        tl = T[i - 1] - (2 / c1) * (v1 @ T[i - 1]) * v1
        v2 = T[i] - tl
        c2 = v2 @ v2 + 1e-18
        U[i] = ul - (2 / c2) * (v2 @ ul) * v2
    U -= T * (U * T).sum(1, keepdims=True)
    U /= np.linalg.norm(U, axis=1, keepdims=True) + 1e-12
    W = np.cross(T, U)
    if closed:                                          # spread the closing angle over the round
        v1 = C[0] - C[-1]
        c1 = v1 @ v1 + 1e-18
        ul = U[-1] - (2 / c1) * (v1 @ U[-1]) * v1
        tl = T[-1] - (2 / c1) * (v1 @ T[-1]) * v1
        v2 = T[0] - tl
        c2 = v2 @ v2 + 1e-18
        e = ul - (2 / c2) * (v2 @ ul) * v2
        ang = np.arctan2(e @ W[0], e @ U[0])
        a = -ang * np.arange(n) / n
        U, W = U * np.cos(a)[:, None] + W * np.sin(a)[:, None], W * np.cos(a)[:, None] - U * np.sin(a)[:, None]
    return T, U, W


def resample(C, ds, closed=False):
    from scipy.interpolate import CubicSpline
    D = np.vstack([C, C[:1]]) if closed else C
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(D, axis=0), axis=1))]
    n = max(4, int(round(s[-1] / ds)))
    f = CubicSpline(s, D, bc_type="periodic" if closed else "not-a-knot")
    q = np.linspace(0, s[-1], n, endpoint=False) if closed else np.linspace(0, s[-1], n)
    return f(q), q, s[-1]


# ------------------------------------------------------------------ spinning
class Spin:
    """collects fibres as (points, radius, shade) and writes them for Blender"""

    def __init__(self):
        self.P, self.r, self.s, self.c = [], [], [], []

    def add(self, P, r, shade):
        """P (m,k,3) m fibres of k points; r and shade broadcast to (m,k)"""
        m, k = P.shape[:2]
        self.P.append(P.reshape(-1, 3).astype(np.float32))
        self.r.append(np.broadcast_to(r, (m, k)).ravel().astype(np.float32))
        self.s.append(np.broadcast_to(shade, (m, k)).ravel().astype(np.float32))
        self.c.append(np.full(m, k, np.int32))

    def save(self, f):
        P, r, s, c = map(np.concatenate, (self.P, self.r, self.s, self.c))
        np.savez(f, P=P, r=r, shade=s, count=c)
        return len(P), len(c)


def spin(out, C, R, rng, closed=False, ds=0.04, plies=3, fibres=30, pitch=1.15, single=0.8, fr=0.006, hand=1, keep=None,
         fuzz=30, fuzz_len=(0.12, 0.42), fuzz_r=0.0022, uneven=0.06, tone=0.10, ply_out=0.52, loose=1.0, phase=None, core=True, line=None):
    """One yarn along centre line C (n,3) with outer radius R cm.

    plies are wound with `pitch` cm per turn; inside each ply the fibres are wound the other way.
    keep: function(points) -> bool, which parts are worth building (the far side of a mitten is not).
    line: ready-made (C, T, U, W, s, total) for a strand that repeats without being a ring (see strand.py).
    """
    if line is None:
        C, s, total = resample(C, ds, closed)
        T, U, W = frames(C, closed)
    else:
        C, T, U, W, s, total = line
    n = len(C)
    turns = total / pitch
    if closed:
        turns = max(1, round(turns))
    th0 = rng.uniform(0, 2 * np.pi) if phase is None else phase
    th = hand * 2 * np.pi * turns * s / total + th0
    th = th + 0.35 * wobble(n, 0.9 / ds, rng, closed=closed) * loose
    Rs = R * (1 + uneven * wobble(n, 0.8 / ds, rng, closed=closed) + 0.5 * uneven * wobble(n, 0.25 / ds, rng, closed=closed))
    mask = np.ones(n, bool) if keep is None else keep(C)
    # runs of kept points
    if mask.all():
        runs = [np.arange(n)]
    else:
        m = mask.astype(int)
        if closed:
            k0 = int(np.nonzero(m == 0)[0][0]) if (m == 0).any() else 0
            idx = np.roll(np.arange(n), -k0)
        else:
            idx = np.arange(n)
        mm = m[idx]
        d = np.diff(np.r_[0, mm, 0])
        runs = [idx[a:b] for a, b in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]) if b - a > 5]
    pr = ply_out                                                   # how far out the plies sit, share of R
    for p in range(plies):
        a = th + 2 * np.pi * p / plies + 0.12 * wobble(n, 0.6 / ds, rng, closed=closed) * loose
        ca, sa = np.cos(a)[:, None], np.sin(a)[:, None]
        E1, E2 = U * ca + W * sa, W * ca - U * sa                  # out from the yarn, and round it
        rc = Rs * pr * (1 + 0.05 * wobble(n, 0.4 / ds, rng, closed=closed) * loose)
        Pc = C + E1 * rc[:, None]
        rp = Rs * (1 - pr) * 1.10 * (1 + 0.07 * wobble(n, 0.5 / ds, rng, closed=closed) * loose)
        r0 = np.sqrt(rng.uniform(0.30, 1.0, fibres))[:, None]
        f0 = rng.uniform(0, 2 * np.pi, fibres)[:, None]
        rad = r0 * (1 + 0.20 * wobble(n, 0.35 / ds, rng, fibres, closed) * loose)
        rad = np.minimum(rad, 1.25)
        st = 2 * np.pi * s / total * (max(1, round(total / single)) if closed else total / single)
        ang = f0 - hand * st[None] + 0.5 * wobble(n, 0.45 / ds, rng, fibres, closed) * loose
        x, y = rad * np.cos(ang) * rp, rad * np.sin(ang) * rp
        P = Pc[None] + E1[None] * x[..., None] + E2[None] * y[..., None]
        sh = (1 + tone * rng.standard_normal(fibres))[:, None] * (1 + 0.5 * tone * wobble(n, 0.5 / ds, rng, fibres, closed))
        for q in runs:
            out.add(P[:, q], fr * (0.8 + 0.4 * rng.random((fibres, 1))), np.clip(sh[:, q], 0.4, 1.7))
        if core:
            for q in runs:
                out.add(Pc[None, q], 0.62 * rp[None, q], 0.55)
    if fuzz:
        m = int(fuzz * total)
        i = rng.integers(0, n, m)
        i = i[mask[i]]
        flyaways(out, C, T, U, W, Rs, i, rng, ds, closed, fuzz_len, fuzz_r)
    return C


def flyaways(out, C, T, U, W, Rs, i, rng, ds, closed, length, r, shade=1.12):
    """loose fibre ends: they leave the yarn almost along it, then curl away"""
    m = len(i)
    if not m:
        return
    k = 7
    a = rng.uniform(0, 2 * np.pi, m)
    out_ = U[i] * np.cos(a)[:, None] + W[i] * np.sin(a)[:, None]
    side = np.cross(T[i], out_)
    sg = rng.choice([-1.0, 1.0], m)
    L = length[0] + (length[1] - length[0]) * rng.random(m) ** 2.2
    d0 = T[i] * (sg * rng.uniform(0.25, 1.0, m))[:, None] + out_ * rng.uniform(0.35, 1.0, m)[:, None] + side * rng.normal(0, 0.45, m)[:, None]
    d0 /= np.linalg.norm(d0, axis=1, keepdims=True)
    # curl: turn the direction a little at every step about a random axis
    ax = rng.standard_normal((m, 3))
    ax -= d0 * (ax * d0).sum(1, keepdims=True)
    ax /= np.linalg.norm(ax, axis=1, keepdims=True)
    curl = rng.normal(0, 1.0, m) * 2.4 / (k - 1)
    P = np.empty((m, k, 3))
    p = C[i] + out_ * (Rs[i] * rng.uniform(0.55, 0.98, m))[:, None]
    d = d0
    for j in range(k):
        P[:, j] = p
        p = p + d * (L / (k - 1))[:, None]
        c, s_ = np.cos(curl)[:, None], np.sin(curl)[:, None]
        d = d * c + np.cross(ax, d) * s_
        d = d + rng.normal(0, 0.10, (m, 3))
        d /= np.linalg.norm(d, axis=1, keepdims=True)
    tp = np.linspace(1, 0.45, k)[None]
    out.add(P, r * tp * rng.uniform(0.7, 1.3, (m, 1)), shade * rng.uniform(0.75, 1.25, (m, 1)))
