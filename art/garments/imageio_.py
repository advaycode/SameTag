"""Linear EXR in, finished picture out."""
from __future__ import annotations

import os

os.environ.setdefault("OPENCV_IO_ENABLE_OPENEXR", "1")
import cv2
import numpy as np


def read_exr(p):
    a = cv2.imread(p, cv2.IMREAD_UNCHANGED)
    if a is None:
        raise IOError(p)
    a = a.astype(np.float64)
    return np.dstack([a[..., 2], a[..., 1], a[..., 0], a[..., 3]]) if a.shape[2] == 4 else a[..., ::-1]


def tone(x, exposure=1.0, shoulder=0.80):
    """straight up to `shoulder`, then rolls off so highlights never clip hard"""
    x = np.clip(x * exposure, 0, None)
    s = shoulder
    y = np.where(x > s, s + (1 - s) * (1 - np.exp(-(x - s) / (1 - s))), x)
    return y


def enc(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)


def dec(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def shrink(a, k):
    """area downsample of premultiplied linear RGBA by an integer factor, slightly sharper than a box"""
    if k == 1:
        return a
    h, w = a.shape[0] // k * k, a.shape[1] // k * k
    return cv2.resize(a[:h, :w].astype(np.float32), (w // k, h // k), interpolation=cv2.INTER_AREA).astype(np.float64)
