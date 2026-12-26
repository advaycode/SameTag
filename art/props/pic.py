"""Linear EXR in, finished picture out: tone, shrink, crop, WebP. Shared by every prop."""
from __future__ import annotations

import os

os.environ.setdefault("OPENCV_IO_ENABLE_OPENEXR", "1")
import cv2
import numpy as np
from PIL import Image

BLUE = "#8FC0DC"


def read_exr(p):
    """H,W,4 linear, premultiplied RGBA"""
    a = cv2.imread(p, cv2.IMREAD_UNCHANGED)
    if a is None:
        raise IOError(p)
    a = a.astype(np.float64)
    return np.dstack([a[..., 2], a[..., 1], a[..., 0], a[..., 3] if a.shape[2] == 4 else np.ones(a.shape[:2])])


def enc(x):
    x = np.clip(x, 0, None)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)


def dec(x):
    x = np.asarray(x, float)
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def tone(x, exposure=1.0, shoulder=0.72, toe=0.0):
    """straight up to `shoulder`, then rolls off like film so nothing clips hard"""
    x = np.clip(np.asarray(x) * exposure, 0, None)
    s = shoulder
    y = np.where(x > s, s + (1 - s) * (1 - np.exp(-(x - s) / (1 - s))), x)
    if toe:
        y = y * (1 - toe * np.exp(-y / 0.05))
    return y


def shrink(a, k):
    """area average by a whole factor (premultiplied linear)"""
    if k == 1:
        return a
    h, w = a.shape[0] // k * k, a.shape[1] // k * k
    return a[:h, :w].reshape(h // k, k, w // k, k, -1).mean((1, 3))


def resize(a, w, h):
    """premultiplied linear resize: average down, then a light Lanczos for the last bit"""
    H, W = a.shape[:2]
    if (W, H) == (w, h):
        return a
    r = cv2.resize(a.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA if w < W else cv2.INTER_CUBIC)
    return r.astype(np.float64)


def crop_box(alpha, pad=4, thr=1 / 255):
    y = np.nonzero((alpha > thr).any(1))[0]
    x = np.nonzero((alpha > thr).any(0))[0]
    return x[0] - pad, y[0] - pad, x[-1] + 1 + pad, y[-1] + 1 + pad


def crop(a, box):
    x0, y0, x1, y1 = box
    H, W = a.shape[:2]
    out = np.zeros((y1 - y0, x1 - x0) + a.shape[2:], a.dtype)
    sx0, sy0, sx1, sy1 = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
    out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
    return out


def straight(a, bleed=6):
    """premultiplied linear RGBA to straight sRGB 0..1, with colour carried out under the clear pixels
    so that lossy compression has no dark fringe to smear into the edge"""
    al = np.clip(a[..., 3], 0, 1)
    rgb = np.where(al[..., None] > 1e-4, a[..., :3] / np.maximum(al, 1e-4)[..., None], 0)
    known = (al > 0.12).astype(np.float64)
    fill, w = rgb * known[..., None], known.copy()
    for _ in range(bleed):
        fw = cv2.blur(w, (5, 5))
        ff = cv2.blur(fill, (5, 5))
        new = (w <= 0) & (fw > 1e-6)
        fill[new] = (ff / np.maximum(fw, 1e-9)[..., None])[new]
        w[new] = 1
    mean = (rgb * known[..., None]).sum((0, 1)) / max(known.sum(), 1)
    fill[w <= 0] = mean
    # soft edge pixels: trust their own colour in proportion to how solid they are
    t = np.clip(al / 0.35, 0, 1)[..., None]
    near = cv2.blur(rgb * known[..., None], (7, 7)) / np.maximum(cv2.blur(known, (7, 7)), 1e-6)[..., None]
    have = cv2.blur(known, (7, 7)) > 1e-6
    out = np.where((al > 0.02)[..., None] & have[..., None], rgb * t + near * (1 - t), fill)
    return np.dstack([enc(out), al])


def to8(s, dither=None):
    x = np.clip(s, 0, 1) * 255
    if dither is not None:
        x[..., :3] += dither
    return np.clip(np.round(x), 0, 255).astype(np.uint8)


def save_webp(rgba8, path, q=90):
    im = Image.fromarray(rgba8, "RGBA" if rgba8.shape[2] == 4 else "RGB")
    im.save(path, "WEBP", quality=q, method=6, alpha_quality=100, exact=True)
    return os.path.getsize(path)


def over(rgba8, bg=BLUE):
    """composite the way a browser does, in sRGB"""
    a = rgba8.astype(np.float64) / 255
    b = hexrgb(bg) if isinstance(bg, str) else bg
    if a.shape[2] == 3:
        return rgba8
    return to8(a[..., :3] * a[..., 3:] + b * (1 - a[..., 3:]))


def png(path, a8):
    Image.fromarray(a8).save(path)
