"""Faux fur trim: long soft hair standing off a cloth edge, in locks that lean and fall their own way."""
from __future__ import annotations

import numpy as np
from scipy.ndimage import gaussian_filter1d

from trims import unit


def fur(P, N, D, width=1.5, long=3.6, short=1.7, dens=190, lock=0.62, seed=3, points=9, fall=0.55, closed=False):
    """P (n,3): the edge line, N out of the cloth, D off the edge (all unit, even steps). dens: hairs per cm of edge.
    Returns hairs (n,points,3), tint (n,4)"""
    rng = np.random.default_rng(seed)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    L = s[-1]
    T = unit(np.gradient(P, axis=0))

    def at(q, A):
        return np.stack([np.interp(q, s, A[:, k]) for k in range(3)], 1)

    # slow changes along the edge: length and lean differ from hand to hand
    m = 240
    g = np.linspace(0, L, m)
    wob = lambda w, a: gaussian_filter1d(rng.standard_normal(m), w * m / L, mode="nearest") * np.sqrt(w * m / L) * 1.9 * a
    ln, lt, ld = 1 + wob(2.5, 0.10), wob(2.2, 0.30), wob(3.0, 0.22)
    # locks
    nl = int(L * (width + 0.6) / lock ** 2 * 1.6)
    ls, lw = rng.uniform(0, L, nl), rng.uniform(-0.25, 1.0, nl)
    llen, llt, lld = rng.normal(1, 0.13, nl), rng.normal(0, 0.26, nl), rng.normal(0, 0.24, nl)
    lshade = rng.normal(0, 0.10, nl)
    from scipy.spatial import cKDTree
    tree = cKDTree(np.stack([ls, lw * width], 1))
    out, col = [], []
    t = np.linspace(0, 1, points)
    for n, length, r, pull in ((int(L * dens), long, 1.0, 0.62), (int(L * dens * 0.8), short, 0.85, 0.35)):
        q, w = rng.uniform(0, L, n), rng.uniform(0, 1, n) ** 0.9
        p, nn, dd, tt = at(q, P), unit(at(q, N)), unit(at(q, D)), unit(at(q, T))
        root = p - dd * ((1 - w) * width)[:, None] + nn * (0.16 + 0.10 * np.sin(w * np.pi))[:, None]
        _, k = tree.query(np.stack([q, w * width], 1))
        a = np.interp(q, g, ld) + lld[k] + rng.normal(0, 0.16, n)
        b = np.interp(q, g, lt) + llt[k] + rng.normal(0, 0.16, n)
        # near the edge the hair points off it, further in it stands up from the cloth
        th = (0.52 + 0.55 * w) + a * 0.7
        d0 = nn * np.cos(th)[:, None] + dd * np.sin(th)[:, None] + tt * (b * 0.75)[:, None]
        d0 = unit(d0)
        le = length * np.interp(q, g, ln) * llen[k] * rng.uniform(0.62, 1.10, n)
        # towards the middle of the lock
        ax = (ls[k] - q)[:, None] * tt + ((lw[k] - w) * width)[:, None] * dd
        bend = unit(np.cross(d0, rng.standard_normal((n, 3)))) * rng.normal(0, 0.20, n)[:, None]
        hair = root[:, None] + d0[:, None] * (le[:, None] * t)[..., None] + ax[:, None] * (pull * t ** 1.3)[None, :, None] \
            + bend[:, None] * (le[:, None] * t ** 2)[..., None]
        hair[..., 2] -= fall * (le[:, None] / long) ** 2 * t[None] ** 2.2 * long * 0.45
        out.append(hair.astype(np.float32))
        v = np.clip(1 + lshade[k] + rng.normal(0, 0.10, n) - (0.16 if length == short else 0.0), 0.45, 1.35)
        col.append(np.hstack([np.repeat(v[:, None], 3, 1) * (1 + rng.normal(0, 0.02, (n, 3))), np.ones((n, 1))]).astype(np.float32))
    H, C = np.concatenate(out), np.concatenate(col)
    print("fur:", len(H), "hairs on", round(L, 1), "cm")
    return H, C
