"""A brushed stainless steel clothes rail, seen straight on, that repeats end to end; and its wall flange.

python rail.py <workdir> [--draft]     then render rail.json and rail-end.json

The tube is 2.8 cm across. Everything on its surface (brushing, the scuffs hangers leave along the top,
dull patches where it is handled) is drawn on a strip that wraps round, and the flange picture shows the
same strip just before it starts again, so the two meet without a step.
"""
from __future__ import annotations

import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from card import blur

PX, PY, PAD = 2400, 72, 4
R = 1.4
PP = (PY - 2 * PAD) / (2 * R)                      # pixels per cm
L = PX / PP


def lines(h, w, n, rng, l0, l1, sag=0.6, lo=0, hi=None, amp=(0.2, 1.0)):
    """fine scratches along the tube, wrapping round its length"""
    hi = h if hi is None else hi
    a = np.zeros((h, 3 * w), np.float32)
    for _ in range(n):
        l = np.exp(rng.uniform(np.log(l0), np.log(l1)))
        x, y = rng.uniform(0, w), rng.uniform(lo, hi)
        t = np.linspace(0, 1, 8)
        px, py = x + l * t, y + rng.normal(0, sag) * t + rng.normal(0, sag) * 4 * t * (1 - t)
        v = float(rng.uniform(*amp))
        for d in (0, w):
            cv2.polylines(a, [np.int32(np.c_[px + d, py] * 16)], False, v, 1, cv2.LINE_AA, 4)
    return a[:, w:2 * w]


def surface(seed=2, w=6144, h=640):
    """strip over the front half of the tube: row 0 = underneath, last row = top. colour, roughness, height"""
    rng = np.random.default_rng(seed)
    pc = w / L                                      # texels per cm along
    pr = h / (np.pi * R)                            # texels per cm round

    def band(sx, sy):
        z = blur(rng.standard_normal((h * 2, w)), sx * pc, sy * pr)[:h]
        return z / z.std()

    brush = 0.45 * band(4.0, 0.010) + 0.40 * band(1.2, 0.007) + 0.35 * band(9.0, 0.022) + 0.30 * band(0.35, 0.006)
    patch = 0.6 * band(5.0, 0.7) + 0.5 * band(1.6, 0.45)
    ang = (np.arange(h) + 0.5) / h * 180 - 90
    top = np.clip((ang - 28) / 40, 0, 1)[:, None] * np.clip((100 - ang) / 25, 0, 1)[:, None]
    sc = lines(h, w, 520, rng, 0.6 * pc, 9 * pc, amp=(0.15, 0.8))
    hs = lines(h, w, 760, rng, 0.25 * pc, 3.0 * pc, sag=2.4, lo=0.62 * h, amp=(0.3, 1.0))
    hs = hs * (0.3 + 0.7 * top)
    sc = cv2.GaussianBlur(sc, (0, 0), 0.6)
    hs = cv2.GaussianBlur(hs, (0, 0), 0.6)
    col = 1 + 0.050 * brush + 0.018 * patch + 0.10 * sc + 0.10 * hs - 0.05 * top * (1 + 0.5 * band(2.0, 0.2))
    rough = 0.42 + 0.030 * brush + 0.030 * patch + 0.05 * hs + 0.06 * top * np.clip(1 + 0.6 * band(1.4, 0.15), 0, 2)
    height = 0.00050 * brush - 0.0011 * sc - 0.0013 * hs + 0.0045 * band(9.0, 3.0) + 0.0016 * band(3.0, 1.5)
    base = np.array([0.585, 0.572, 0.552])
    rgb = np.clip(base * col[..., None], 0.05, 0.98)
    return np.dstack([rgb, np.clip(rough, 0.12, 0.8)]).astype(np.float32), height.astype(np.float32)


def tube_mesh(x0, x1, nx=400, na=181):
    """front half of the tube; uv runs along it in repeats, and round it from underneath to the top"""
    x = np.linspace(x0, x1, nx)
    a = np.radians(np.linspace(-94, 94, na))
    X, A = np.meshgrid(x, a, indexing="ij")
    V = np.stack([X, R * np.sin(A), R * np.cos(A)], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(nx - 1), np.arange(na - 1), indexing="ij")
    F = np.stack([i * na + j, (i + 1) * na + j, (i + 1) * na + j + 1, i * na + j + 1], -1).reshape(-1, 4)
    uv = np.stack([X / L, (np.degrees(A) + 90) / 180], -1).reshape(-1, 2)
    return V, F, uv[F.ravel()]


def lathe_x(prof, nv=256):
    """profile (x, radius) turned about the tube"""
    prof = np.asarray(prof, float)
    a = 2 * np.pi * np.arange(nv) / nv
    V = np.stack([np.repeat(prof[:, 0][:, None], nv, 1), prof[:, 1][:, None] * np.sin(a), prof[:, 1][:, None] * np.cos(a)], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(len(prof) - 1), np.arange(nv), indexing="ij")
    j2 = (j + 1) % nv
    F = np.stack([i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j2, i * nv + j2], -1).reshape(-1, 4)
    return V, F


def rounded(p, r=0.06, k=6):
    """round the corners of a profile"""
    p = np.asarray(p, float)
    out = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        e = min(r, 0.45 * lu, 0.45 * lv)
        s, t = b + u / lu * e, b + v / lv * e
        for q in np.linspace(0, 1, k):
            out.append((1 - q) ** 2 * s + 2 * q * (1 - q) * b + q * q * t)
    out.append(p[-1])
    # more rings on the flats keep the reflections even
    P = [out[0]]
    for a, b in zip(out[:-1], out[1:]):
        n = max(1, int(np.linalg.norm(np.asarray(b) - a) / 0.12))
        for q in range(1, n + 1):
            P.append(np.asarray(a) + (np.asarray(b) - a) * q / n)
    return np.array(P)


END = 3.75                                       # cm of picture for the flange
FL = 2.85                                        # flange radius


def main():
    out = sys.argv[1]
    draft = "--draft" in sys.argv
    import room
    np.save(os.path.join(out, "room-rail.npy"), room.room(fill=1.35, key=0.42, window=(-0.34, 0.62, 0.70), half=(1.05, 0.50)))
    A, h = surface()
    np.savez(os.path.join(out, "rail-skin.npz"), color=A, height=h)
    V, F, uv = tube_mesh(-8, L + 8)
    np.savez(os.path.join(out, "rail-tube.npz"), V=V, F=F, uv=uv)
    V, F, uv = tube_mesh(-END + 0.6, 1.0, nx=60)
    np.savez(os.path.join(out, "rail-stub.npz"), V=V, F=F, uv=uv)
    hh = PY / PP / 2
    common = {"env": "room-rail.npy", "bounces": {"max": 5, "diffuse": 2, "glossy": 5, "transmission": 1},
              "materials": {"steel": {"kind": "brushed", "tex": "rail-skin.npz"},
                            "turned": {"kind": "turned", "rough": 0.40}, "dark": {"kind": "plain", "color": "#1c1b1a", "rough": 0.7}}}
    k = 2 if draft else 3
    json.dump({**common, "camera": {"x0": 0.0, "x1": L, "y0": -hh, "y1": hh, "ppcm": PP * k}, "spp": 32 if draft else 96,
               "objects": [{"type": "mesh", "name": "tube", "file": "rail-tube.npz", "material": "steel"}], "out": "rail.exr"},
              open(os.path.join(out, "rail.json"), "w"), indent=1)
    # flange: a turned plate with a short neck, held to the tube by one small screw
    x = -END + PAD / PP
    prof = rounded([(x, 0.0), (x, FL), (x + 0.42, FL), (x + 0.62, FL - 0.30), (x + 0.70, 1.98), (x + 0.82, 1.80), (x + 1.95, 1.76), (x + 2.02, R - 0.02)], 0.10)
    V, F = lathe_x(prof)
    np.savez(os.path.join(out, "rail-flange.npz"), V=V, F=F)
    # grub screw: a small socket in the neck, facing the viewer and a little down
    a = np.radians(-24)
    c = np.array([x + 1.40, 1.775 * np.sin(a), 1.775 * np.cos(a)])
    n = np.array([0, np.sin(a), np.cos(a)])
    u = np.array([1.0, 0, 0]); w = np.cross(n, u)
    t = 2 * np.pi * np.arange(48) / 48
    rings = [(0.225, -0.030), (0.215, 0.022), (0.185, 0.026), (0.170, 0.008)]
    Vs = np.vstack([c + n * z + rr * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * w) for rr, z in rings] + [c[None] - n * 0.03])
    Fs = [[i * 48 + j, (i + 1) * 48 + j, (i + 1) * 48 + (j + 1) % 48, i * 48 + (j + 1) % 48] for i in range(3) for j in range(48)]
    np.savez(os.path.join(out, "rail-screw.npz"), V=Vs, F=np.array(Fs))
    hexa = [c + n * 0.010 + 0.172 * (np.cos(q) * u + np.sin(q) * w) for q in t]
    hx = [c + n * 0.013 + 0.095 * (np.cos(q) * u + np.sin(q) * w) for q in np.arange(6) * np.pi / 3 + 0.3]
    np.savez(os.path.join(out, "rail-screwface.npz"), V=np.vstack([hexa, c + n * 0.010]), F=np.array([[j, (j + 1) % 48, 48] for j in range(48)]))
    np.savez(os.path.join(out, "rail-hex.npz"), V=np.vstack([hx, c + n * 0.013]), F=np.array([[j, (j + 1) % 6, 6] for j in range(6)]))
    hf = FL + PAD / PP
    json.dump({**common, "camera": {"x0": -END, "x1": 0.0, "y0": -hf, "y1": hf, "ppcm": PP * k}, "spp": 64 if draft else 200,
               "objects": [{"type": "mesh", "name": "tube", "file": "rail-stub.npz", "material": "steel"},
                           {"type": "mesh", "name": "flange", "file": "rail-flange.npz", "material": "turned"},
                           {"type": "mesh", "name": "screw", "file": "rail-screw.npz", "material": "turned"},
                           {"type": "mesh", "name": "face", "file": "rail-screwface.npz", "material": "turned"},
                           {"type": "mesh", "name": "hex", "file": "rail-hex.npz", "material": "dark", "smooth": False}], "out": "rail-end.exr"},
              open(os.path.join(out, "rail-end.json"), "w"), indent=1)
    print("rail", round(L, 1), "cm;", round(PP, 2), "px per cm; end", round(END * PP), "x", round(2 * hf * PP))


if __name__ == "__main__":
    main()
