"""The small gathers a sewing machine leaves: short folds standing across every stitch line.

The cloth solver makes the folds longer than about a centimetre. These are the finer ones.
"""
from __future__ import annotations

import numpy as np
from scipy.spatial import cKDTree

from quilt import resample, length


def wave(s, key, lams, rng_seed=0):
    """sum of sines along s, phases fixed per key (int array). About -1..1"""
    r = np.random.default_rng(rng_seed)
    out = np.zeros_like(s)
    for lam in lams:
        ph = r.uniform(0, 2 * np.pi, 4096)
        fm = r.uniform(0.88, 1.12, 4096)
        k = np.asarray(key) % 4096
        out += np.sin(2 * np.pi * s / lam * fm[k] + ph[k] + 0.9 * np.sin(2 * np.pi * s / (lam * 3.7) + ph[(k * 7 + 3) % 4096]))
    return out / len(lams) ** 0.5


def height(d, s, line, side, seed=0, lam=1.0, reach=1.1):
    """fold height (about -1..1) at distance d from a stitch line, s along it"""
    a = 0.30 * wave(s, line * 2 + 1, (3.1 * lam, 5.3 * lam), seed + 5) + 0.10 * side
    q = s + a * d                                                     # folds fan out a little
    n1 = 0.75 * wave(q, line, (1.05 * lam, 1.63 * lam), seed) + 0.35 * wave(q, line * 2 + (side > 0), (0.74 * lam, 1.21 * lam), seed + 1)
    r = 1.25 * np.abs(n1) - 0.62                                      # round pads, narrow valleys
    amp = np.clip(0.85 + 0.55 * wave(s, line, (6.1 * lam, 9.7 * lam), seed + 2), 0.15, 1.7)
    rl = reach * np.clip(1 + 0.6 * wave(s, line * 2 + (side > 0), (1.9 * lam, 4.3 * lam), seed + 3), 0.35, 2.4)
    return r * amp * (1 - np.exp(-(d / 0.16) ** 1.3)) * np.exp(-(d / rl) ** 1.25)


def ripple(x, y, e, seed=0, amp=0.045, lam=1.25, reach=0.8):
    """the topstitching draws the cloth in: small waves across the seam, dying out towards the middle of the part"""
    dx, dy = np.minimum(x - x.min(1, keepdims=True), x.max(1, keepdims=True) - x), np.minimum(y - y.min(0, keepdims=True), y.max(0, keepdims=True) - y)
    s = np.where(dx < dy, y, x)
    k = np.where(dx < dy, np.where(x < x.mean(1, keepdims=True), 1, 2), np.where(y < y.mean(0, keepdims=True), 3, 4)) + 7 * seed
    return amp * wave(s, k, (1.05 * lam, 1.7 * lam, 0.72 * lam), seed) * np.exp(-(np.maximum(e - 0.5, 0) / reach) ** 1.3) * np.clip(e / 0.25, 0, 1)


def gather(m, V, T, UV, pid, N, amp=0.06, lam=1.0, reach=1.1, seed=0, weight=None, pieces=None):
    """moves V along N. UV: corner pattern coordinates (cm), pid: piece of every triangle"""
    H = np.zeros(len(V))
    W = weight or {}
    for p, n in enumerate(m.names):
        if pieces is not None and n not in pieces:
            continue
        t = pid == p
        if not t.any():
            continue
        ms = m.meshes[n]
        P, S, K, A = [], [], [], []
        for q, (k, ids) in enumerate(list(ms["lines"].items()) + list(ms["edges"].items())):
            c = ms["uv"][ids]
            if len(c) < 3:
                continue
            c = resample(c, max(8, int(length(c) / 0.08)))
            w = W.get(k, W.get(k[0], 1.0 if k in ms["lines"] else 0.7))
            P.append(c); S.append(np.linspace(0, length(c), len(c))); K.append(np.full(len(c), (p * 131 + q * 17 + 1))); A.append(np.full(len(c), w))
        P, S, K, A = np.vstack(P), np.concatenate(S), np.concatenate(K), np.concatenate(A)
        tg = np.gradient(P, axis=0)
        i = T[t].ravel()
        uv = np.zeros((len(V), 2)); uv[i] = UV[t].reshape(-1, 2)
        i = np.unique(i)
        d, j = cKDTree(P).query(uv[i])
        e = uv[i] - P[j]
        side = np.where(tg[j, 0] * e[:, 1] - tg[j, 1] * e[:, 0] > 0, 1, -1)
        H[i] = height(d, S[j], K[j], side, seed, lam, reach) * A[j]
    return V + N * (amp * H)[:, None]
