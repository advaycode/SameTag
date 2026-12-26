"""Teddy fleece: short fibres rolled into thousands of little curls, standing on a cloth surface."""
from __future__ import annotations

import numpy as np
from scipy.spatial import cKDTree


def scatter(V, T, N, n, rng, area):
    k = rng.choice(len(T), n, p=area / area.sum())
    w = rng.dirichlet([1, 1, 1], n)
    p = (V[T[k]] * w[..., None]).sum(1)
    q = (N[T[k]] * w[..., None]).sum(1)
    return p, q / (np.linalg.norm(q, axis=1)[:, None] + 1e-12), k


def curls(V, T, N, clump=0.46, per=40, height=0.55, seed=1, points=9, view=(0, -1, 0), back=0.35, fall=0.16, keep=None, turns=(0.8, 1.7), stray=4):
    """V,T,N surface (cm). Triangles that face away from the camera by more than `back` get none.
    keep(p) -> 0..1 lets curls thin out and shorten near edges. Returns fibres (n,points,3), tint (n,4)"""
    rng = np.random.default_rng(seed)
    a = np.linalg.norm(np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]), axis=1) / 2
    face = (N[T].mean(1) @ np.asarray(view, float))
    a = np.where(face > -back, a, 0)
    A = a.sum()
    c, cn, _ = scatter(V, T, N, int(A / clump ** 2 * 6), rng, a)
    tree = cKDTree(c)
    dead = np.zeros(len(c), bool)
    pick = []
    nb = tree.query_ball_point(c, clump * 0.80)
    for i in range(len(c)):
        if not dead[i]:
            pick.append(i)
            dead[nb[i]] = True
    c, cn = c[pick], cn[pick]
    size = np.clip(rng.normal(1.0, 0.18, len(c)), 0.55, 1.5)
    if keep is not None:
        w = np.clip(keep(c), 0, 1)
        ok = w > 0.05
        c, cn, size = c[ok], cn[ok], size[ok] * (0.35 + 0.65 * w[ok])
    m = len(c)
    t1 = np.cross(cn, rng.standard_normal((m, 3)))
    t1 /= np.linalg.norm(t1, axis=1)[:, None]
    t2 = np.cross(cn, t1)
    down = np.array([0, 0, -1.0]) - cn * (cn @ np.array([0, 0, -1.0]))[:, None]
    s = np.linspace(0, 1, points)
    lean = rng.normal(0, 0.30, (m, 2))
    sgn, ph = rng.choice([-1, 1], m), rng.uniform(0, 2 * np.pi, m)
    # brushed one way here and another way there: slow changes of shade and lean over the cloth
    k_ = rng.normal(0, 1, (12, 3)) * 0.22
    ph_ = rng.uniform(0, 2 * np.pi, 12)
    slow = np.sin(c @ k_.T + ph_).sum(1) / np.sqrt(6)
    shade = np.clip(rng.normal(1.0, 0.075, m) + 0.05 * slow, 0.75, 1.25)
    lean = lean + 0.16 * np.stack([slow, np.roll(slow, 1)], 1)
    out, col = [], []
    for _ in range(per):
        r0, a0 = clump * 0.55 * np.sqrt(rng.random(m)), rng.uniform(0, 2 * np.pi, m)
        x0, y0 = r0 * np.cos(a0), r0 * np.sin(a0)
        tn = rng.uniform(*turns, m)
        rr = clump * rng.uniform(0.16, 0.40, m) * size
        p0 = ph + rng.normal(0, 0.8, m)
        hh = height * size * rng.uniform(0.60, 1.15, m)
        an = p0[:, None] + sgn[:, None] * 2 * np.pi * tn[:, None] * s
        g = np.sqrt(s)[None]
        x = x0[:, None] * (1 - 0.40 * s) + rr[:, None] * g * (np.cos(an) - np.cos(p0)[:, None] * (1 - s)) + lean[:, :1] * height * s ** 1.5
        y = y0[:, None] * (1 - 0.40 * s) + rr[:, None] * g * (np.sin(an) - np.sin(p0)[:, None] * (1 - s)) + lean[:, 1:] * height * s ** 1.5
        z = hh[:, None] * np.sin(np.minimum(s * 1.8, 1.0) * np.pi / 2) - 0.16 * s ** 2 * height
        P = c[:, None] + x[..., None] * t1[:, None] + y[..., None] * t2[:, None] + z[..., None] * cn[:, None] + down[:, None] * (fall * s ** 2)[None, :, None]
        out.append(P.astype(np.float32))
        v = (shade * rng.uniform(0.86, 1.10, m))[:, None] * (1 + rng.normal(0, 0.012, (m, 3)))
        col.append(np.hstack([v, np.ones((m, 1))]).astype(np.float32))
    # loose single hairs that stand out of the curls and blur the outline
    for _ in range(stray):
        a0, r0 = rng.uniform(0, 2 * np.pi, m), clump * 0.7 * np.sqrt(rng.random(m))
        d1, d2 = rng.normal(0, 0.55, m), rng.normal(0, 0.55, m)
        hh = height * size * rng.uniform(0.95, 1.35, m)
        w_, p_ = rng.uniform(0.02, 0.06, m), rng.uniform(0, 2 * np.pi, m)
        x = (r0 * np.cos(a0))[:, None] + hh[:, None] * d1[:, None] * s ** 1.6 + w_[:, None] * np.sin(9 * s + p_[:, None]) * s
        y = (r0 * np.sin(a0))[:, None] + hh[:, None] * d2[:, None] * s ** 1.6 + w_[:, None] * np.cos(8 * s + p_[:, None]) * s
        z = hh[:, None] * s * (1 - 0.22 * s)
        P = c[:, None] + x[..., None] * t1[:, None] + y[..., None] * t2[:, None] + z[..., None] * cn[:, None] + down[:, None] * (fall * s ** 2)[None, :, None]
        out.append(P.astype(np.float32))
        v = (shade * rng.uniform(0.95, 1.18, m))[:, None] * np.ones((1, 3))
        col.append(np.hstack([v, np.ones((m, 1))]).astype(np.float32))
    print("fleece:", m, "curls,", m * per, "fibres on", round(A), "cm2")
    return np.concatenate(out), np.concatenate(col)


def binding(P, N, D, half=0.55, thick=0.20, seg=14, closed=True):
    """elastic tape folded over a cloth edge. P (n,3) along the edge, N out of the cloth, D pointing off the edge.
    Returns V, quads, uv (cm)"""
    n = len(P)
    a = np.linspace(-np.pi * 0.72, np.pi * 0.72, seg)              # round the edge from the outside to the inside
    f = lambda w, p: np.sign(w) * np.abs(w) ** p
    y = f(np.cos(a), 0.8) * half * 0.62 - half * 0.38
    x = f(np.sin(a), 0.75) * thick
    V = P[:, None] + D[:, None] * y[None, :, None] - N[:, None] * x[None, :, None]
    i = np.arange(n * seg).reshape(n, seg)
    j = np.roll(i, -1, 0) if closed else i[1:]
    i0 = i if closed else i[:-1]
    q = np.stack([i0[:, :-1], j[:, :-1], j[:, 1:], i0[:, 1:]], -1)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0, append=P[:1]), axis=1))])
    t = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))])
    k = np.arange(len(i0))
    U = np.zeros((*q.shape, 2))
    U[..., 0, 0] = s[k][:, None]; U[..., 1, 0] = s[k + 1][:, None]; U[..., 2, 0] = s[k + 1][:, None]; U[..., 3, 0] = s[k][:, None]
    U[..., 0, 1] = t[:-1]; U[..., 1, 1] = t[:-1]; U[..., 2, 1] = t[1:]; U[..., 3, 1] = t[1:]
    return V.reshape(-1, 3), q.reshape(-1, 4), U.reshape(-1, 4, 2)
