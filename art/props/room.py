"""The room every prop is lit by: one big soft window, upper left, in an off-white room.

A picture of light, not of a place. Directions are x right, y up, z towards the viewer.
Saved as H,W,3 float with row 0 at the bottom, laid out the way Blender's environment node reads it.
"""
from __future__ import annotations

import sys

import numpy as np


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def panel(D, centre, up, half, soft, bars=None, bar=0.03):
    """a rectangular light seen from the prop: centre direction, half size in tangent units, soft edges"""
    c = unit(centre)
    r = unit(np.cross(up, c))
    u = np.cross(c, r)
    d = D @ c
    f = d > 1e-3
    a = np.where(f, (D @ r) / np.where(f, d, 1), 1e3)
    b = np.where(f, (D @ u) / np.where(f, d, 1), 1e3)
    m = smooth(half[0] - np.abs(a), -soft, soft) * smooth(half[1] - np.abs(b), -soft, soft) * f
    if bars:
        for x in bars[0]:
            m = m * (1 - 0.92 * smooth(bar - np.abs(a - x * half[0]), -soft * 0.6, soft * 0.6))
        for y in bars[1]:
            m = m * (1 - 0.92 * smooth(bar - np.abs(b - y * half[1]), -soft * 0.6, soft * 0.6))
    return m, a / half[0], b / half[1]


def room(W=1536, H=768, key=1.0, fill=1.0, contrast=1.0, window=(-0.72, 0.56, 0.62), half=(0.62, 0.74)):
    u = (np.arange(W) + 0.5) / W
    v = (np.arange(H) + 0.5) / H
    ph = (0.5 - u) * 2 * np.pi
    th = (v - 0.5) * np.pi
    T, P = np.meshgrid(th, ph, indexing="ij")
    bx, by, bz = np.cos(T) * np.cos(P), np.cos(T) * np.sin(P), np.sin(T)      # Blender axes
    D = np.stack([bx, bz, -by], -1)                                            # x right, y up, z to viewer
    x, y, z = D[..., 0], D[..., 1], D[..., 2]
    # walls, ceiling and floor: warm white, brighter near the window, darker towards the floor and the right
    base = 0.30 + 0.16 * smooth(y, -0.25, 0.9) - 0.17 * smooth(-y, 0.05, 0.75)
    base = base * (1 + 0.45 * smooth(-x, -0.2, 0.95) - 0.28 * smooth(x, 0.1, 0.95))
    base = base * (1 - 0.18 * smooth(z, 0.55, 1.0) * smooth(-np.abs(y - 0.02), -0.35, -0.05))   # the dim far end, behind the viewer
    base = np.clip(base, 0.05, None) * fill
    warm = np.stack([np.full_like(base, 1.03), np.full_like(base, 1.0), np.full_like(base, 0.95)], -1)
    floor = smooth(-y, 0.15, 0.6)[..., None]
    col = warm * (1 - floor) + np.array([1.08, 0.99, 0.86]) * floor
    E = base[..., None] * col
    # the window: four panes, sky above, paler and greener below
    m, a, b = panel(D, window, (0, 1, 0), half, 0.06, bars=((0.0,), (0.12,)), bar=0.028)
    sky = np.stack([0.95 + 0.03 * -b, 0.99 + 0 * b, 1.05 + 0.03 * b], -1)
    lum = 11.5 * (0.86 + 0.20 * b) * key
    E = E * (1 - m[..., None]) + (lum[..., None] * sky) * m[..., None]
    # a second window further along the same wall, small and weaker: gives metal a second thin highlight
    m, a, b = panel(D, (-0.95, 0.22, -0.42), (0, 1, 0), (0.20, 0.55), 0.05)
    E = E * (1 - m[..., None]) + (4.0 * key) * m[..., None]
    if contrast != 1.0:
        g = E.mean()
        E = g * (E / g) ** contrast
    return E.astype(np.float32)


def sh_irradiance(E, n):
    """diffuse light arriving at a surface facing n (for checking the balance of the room)"""
    H, W = E.shape[:2]
    u = (np.arange(W) + 0.5) / W
    v = (np.arange(H) + 0.5) / H
    T, P = np.meshgrid((v - 0.5) * np.pi, (0.5 - u) * 2 * np.pi, indexing="ij")
    D = np.stack([np.cos(T) * np.cos(P), np.sin(T), -np.cos(T) * np.sin(P)], -1)
    w = np.cos(T) * (np.pi / H) * (2 * np.pi / W)
    c = np.clip(D @ unit(n), 0, None) * w
    return (E * c[..., None]).sum((0, 1)) / np.pi


if __name__ == "__main__":
    E = room()
    np.save(sys.argv[1], E)
    for name, n in (("front", (0, 0, 1)), ("up-left", (-1, 1, 1)), ("left", (-1, 0, 0.3)), ("right", (1, 0, 0.3)), ("up", (0, 1, 0.3)),
                    ("down", (0, -1, 0.3))):
        print(name, sh_irradiance(E, n).round(3))
