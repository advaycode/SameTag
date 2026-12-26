"""Instant look at a mesh: orthographic front view, soft shading. For iterating on drape only."""
from __future__ import annotations

import numpy as np
from numba import njit, prange


@njit(cache=True)
def _raster(px, py, dep, nrm, col, T, W, H):
    z = np.full((H, W), 1e9)
    N = np.zeros((H, W, 3))
    C = np.zeros((H, W, 3))
    for k in range(len(T)):
        a, b, c = T[k, 0], T[k, 1], T[k, 2]
        x0, y0, x1, y1, x2, y2 = px[a], py[a], px[b], py[b], px[c], py[c]
        d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-12:
            continue
        xa, xb = max(0, int(np.floor(min(x0, x1, x2)))), min(W - 1, int(np.ceil(max(x0, x1, x2))))
        ya, yb = max(0, int(np.floor(min(y0, y1, y2)))), min(H - 1, int(np.ceil(max(y0, y1, y2))))
        for yy in range(ya, yb + 1):
            for xx in range(xa, xb + 1):
                qx, qy = xx + 0.5, yy + 0.5
                u = ((qx - x0) * (y2 - y0) - (x2 - x0) * (qy - y0)) / d
                v = ((x1 - x0) * (qy - y0) - (qx - x0) * (y1 - y0)) / d
                if u < -1e-9 or v < -1e-9 or u + v > 1 + 1e-9:
                    continue
                w = 1 - u - v
                zz = w * dep[a] + u * dep[b] + v * dep[c]
                if zz < z[yy, xx]:
                    z[yy, xx] = zz
                    for i in range(3):
                        N[yy, xx, i] = w * nrm[a, i] + u * nrm[b, i] + v * nrm[c, i]
                        C[yy, xx, i] = w * col[a, i] + u * col[b, i] + v * col[c, i]
    return z, N, C


def normals(x, T):
    n = np.zeros_like(x)
    f = np.cross(x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]])
    for a in range(3):
        np.add.at(n, T[:, a], f)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-15)


def view(meshes, ppcm=8, pad=2.0, bg=0.92, bounds=None, back=False, side=False):
    """meshes: list of (x_cm (N,3), T, rgb or per-vertex rgb). returns uint8 image, (x0, ztop)"""
    if side:
        meshes = [(np.stack([-x[:, 1], x[:, 0], x[:, 2]], 1), t, c) for x, t, c in meshes]
    if back:
        meshes = [(x * [-1, -1, 1], t, c) for x, t, c in meshes]
    allx = np.vstack([m[0] for m in meshes])
    if bounds is None:
        lo, hi = allx.min(0) - pad, allx.max(0) + pad
    else:
        lo, hi = np.array([bounds[0], 0, bounds[1]]), np.array([bounds[2], 0, bounds[3]])
    W, H = int((hi[0] - lo[0]) * ppcm), int((hi[2] - lo[2]) * ppcm)
    X, N, C, T, off = [], [], [], [], 0
    for x, t, c in meshes:
        X.append(x); N.append(normals(x, t)); T.append(np.asarray(t, np.int64) + off)
        C.append(np.broadcast_to(np.asarray(c, float), x.shape)); off += len(x)
    X, N, C, T = np.vstack(X), np.vstack(N), np.vstack(C), np.vstack(T)
    z, n, c = _raster((X[:, 0] - lo[0]) * ppcm, (hi[2] - X[:, 2]) * ppcm, X[:, 1].copy(), N, C, T, W, H)
    n /= np.linalg.norm(n, axis=2)[..., None] + 1e-12
    inner = n[..., 1] > 0                       # facing away from camera: we see the inside
    n = np.where(inner[..., None], -n, n)
    key = np.array([-0.55, -0.62, 0.56]); key /= np.linalg.norm(key)
    fill = np.array([0.7, -0.7, 0.1]); fill /= np.linalg.norm(fill)
    s = 0.24 + 0.72 * np.clip(n @ key, 0, None) + 0.16 * np.clip(n @ fill, 0, None)
    img = c * s[..., None] * np.where(inner, 0.6, 1.0)[..., None]
    img = np.where((z < 1e8)[..., None], img, bg)
    img = np.clip(img, 0, 1) ** (1 / 2.0)
    return (img * 255).astype(np.uint8), (lo[0], hi[2])


def save(path, meshes, **k):
    from PIL import Image

    im, o = view(meshes, **k)
    Image.fromarray(im).save(path)
    return o


def sheet(path, meshes, ppcm=6, bounds=None):
    from PIL import Image

    a = view(meshes, ppcm, bounds=bounds)[0]
    b = view(meshes, ppcm, side=True)[0]
    c = view(meshes, ppcm, back=True)[0]
    h = max(i.shape[0] for i in (a, b, c))
    ims = [np.pad(i, ((0, h - i.shape[0]), (0, 6), (0, 0)), constant_values=255) for i in (a, b, c)]
    Image.fromarray(np.hstack(ims)).save(path)
