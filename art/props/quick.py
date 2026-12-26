"""A picture of yarn centre lines in a fraction of a second, for judging shape before any real render."""
from __future__ import annotations

import numba as nb
import numpy as np


@nb.njit(cache=True)
def _splat(P, R, shade, W, H, x0, y1, pp, Z, N, S):
    for i in range(len(P)):
        cx, cy, r = (P[i, 0] - x0) * pp, (y1 - P[i, 1]) * pp, R[i] * pp
        for v in range(max(int(cy - r), 0), min(int(cy + r) + 2, H)):
            for u in range(max(int(cx - r), 0), min(int(cx + r) + 2, W)):
                dx, dy = (u + 0.5 - cx) / r, (v + 0.5 - cy) / r
                q = 1 - dx * dx - dy * dy
                if q > 0:
                    z = P[i, 2] + np.sqrt(q) * R[i]
                    if z > Z[v, u]:
                        Z[v, u] = z
                        N[v, u, 0], N[v, u, 1], N[v, u, 2] = dx, -dy, np.sqrt(q)
                        S[v, u] = shade[i]


def draw(P, R, box, pp=60, shade=None, light=(-0.75, 0.55, 0.36), color=(0.80, 0.16, 0.13), ao=0.18):
    """box = x0, x1, y0, y1 in cm; returns H,W,3 uint8 on the house blue"""
    import cv2
    x0, x1, y0, y1 = box
    W, H = int(round((x1 - x0) * pp)), int(round((y1 - y0) * pp))
    Z = np.full((H, W), -1e9)
    N = np.zeros((H, W, 3))
    S = np.ones((H, W))
    R = np.broadcast_to(np.asarray(R, float), len(P)).copy()
    _splat(np.ascontiguousarray(P, np.float64), R, np.ones(len(P)) if shade is None else np.asarray(shade, float), W, H, x0, y1, float(pp), Z, N, S)
    m = Z > -1e8
    l = np.asarray(light, float)
    l /= np.linalg.norm(l)
    d = np.clip(N @ l, 0, None) * 0.75 + 0.30 + 0.12 * N[..., 1]
    # darker where the surface lies below its surroundings
    zf = np.where(m, Z, np.nan)
    b = cv2.blur(np.where(m, Z, 0), (int(ao * pp * 2) | 1,) * 2) / np.maximum(cv2.blur(m.astype(float), (int(ao * pp * 2) | 1,) * 2), 1e-6)
    occ = np.clip(1 + (np.where(m, zf, 0) - b) / ao * 0.9, 0.18, 1.15)
    c = np.asarray(color)[None, None] * (d * occ * S)[..., None] * 1.25
    c = np.clip(c, 0, 1) ** (1 / 1.25)
    bg = np.array([0x8F, 0xC0, 0xDC]) / 255
    return (np.where(m[..., None], c, bg) * 255).astype(np.uint8)
