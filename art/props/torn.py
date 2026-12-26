"""The same card, torn along a line of pinholes: card at the top, cotton fibres hanging off the bottom.

python torn.py <workdir> [--draft]     then render torn.json, then finish.py torn

The card's own grain is not rendered here. The render only says how light and shadow change towards the
tear; finish.py lays that over the sheet from card.py, so the strip and the card are one material.
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yarn import wobble

PX, PY = 1600, 60
PP = 120.0                                        # pixels per cm, the scale of card.webp
LINE = 33                                         # row of the line of holes, from the top
L = PX / PP
HOLES = 60
PITCH = L / HOLES
HR = 0.047                                        # hole radius


def edge(rng, nx):
    """for every x: where the printed skin stops, where the core stops (cm, down is negative), and a tooth mask"""
    x = (np.arange(nx) + 0.5) * L / nx
    step = lambda cm: cm * nx / L
    n1 = wobble(nx, step(0.10), rng, closed=True)
    n2 = wobble(nx, step(0.022), rng, closed=True)
    n3 = wobble(nx, step(0.006), rng, closed=True)
    slow = wobble(nx, step(1.3), rng, closed=True)
    k = np.floor(x / PITCH).astype(int)
    u = x / PITCH - k                             # 0 and 1 at the holes' centres, a tooth in between
    per = lambda a: a[k % HOLES]
    drop = per(0.012 + 0.066 * rng.random(HOLES) ** 1.4)       # some teeth tear long, most short
    lean = per(rng.normal(0, 0.022, HOLES))
    back = per(np.where(rng.random(HOLES) < 0.36, rng.uniform(0.045, 0.105, HOLES), rng.uniform(0.012, 0.040, HOLES)))
    side = per(rng.uniform(0.25, 0.75, HOLES))
    d = np.minimum(u, 1 - u) * PITCH              # distance to the nearest hole's centre
    hole = d < HR
    bite = np.sqrt(np.clip(HR ** 2 - d ** 2, 0, None))
    core = -drop - lean * (u - 0.5) * 2 - 0.0075 * n1 - 0.0045 * n2 - 0.0025 * n3 - 0.003 * slow
    peel = back * np.exp(-((u - side) / 0.30) ** 2) * (1 + 0.25 * n2 + 0.15 * n3)
    skin = core + np.clip(peel, 0.002, None)
    # next to a hole the tooth starts at the hole's rim
    m = np.clip((d - HR) / 0.012, 0, 1)
    core = np.where(hole, bite, core * m)
    skin = np.where(hole, bite + 0.0015, core + np.clip(peel, 0.002, None) * m)
    return x, skin, core, ~hole


def main():
    out = sys.argv[1]
    draft = "--draft" in sys.argv
    rng = np.random.default_rng(21)
    nx = 4000
    x, skin, core, tooth = edge(rng, nx)
    # wrap a little past both ends so the strip repeats
    pad = 60
    ix = np.arange(-pad, nx + pad)
    X = (ix + 0.5) * L / nx
    S, C, T = skin[ix % nx], core[ix % nx], tooth[ix % nx]
    # sheet: flat to the skin line, then the torn core sloping away under it
    va = np.linspace(0, 1, 14) ** 0.6
    vb = np.linspace(0, 1, 16)[1:]
    top = 0.60
    n = len(ix)
    r1 = top + (S[:, None] - top) * va
    z1 = np.zeros_like(r1)
    z1[:, -1] -= 0.0016
    r2 = S[:, None] + (C - S)[:, None] * vb
    from card import blur
    rough = rng.standard_normal((n, len(vb)))
    rough = blur(rough, 0.6, 1.2)
    rough /= rough.std()
    w = np.clip((S - C) / 0.03, 0, 1)[:, None]
    z2 = -0.0016 - 0.040 * vb ** 0.75 * np.clip(w + 0.35, 0, 1) + 0.0035 * rough * w
    Y, Z = np.hstack([r1, r2]), np.hstack([z1, z2])
    # the cut wall of the card behind the edge
    Y = np.hstack([Y, Y[:, -1:] + 0.001, Y[:, -1:] + 0.003]); Z = np.hstack([Z, Z[:, -1:] - 0.03, np.full((n, 1), -0.075)])
    m = Y.shape[1]
    V = np.stack([np.repeat(X[:, None], m, 1), Y, Z], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(n - 1), np.arange(m - 1), indexing="ij")
    F = np.stack([i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j], -1).reshape(-1, 4)
    np.savez(os.path.join(out, "torn-card.npz"), V=V, F=F)

    # fibres
    P, r, sh, cnt = [], [], [], []

    def strands(cx, cy, cz, ang, length, rad, k, curl, lift, shade):
        q = len(cx)
        s = np.linspace(0, 1, k)[None]
        a = ang[:, None] + curl[:, None] * s + rng.normal(0, 0.22, (q, k)).cumsum(1) * 0.45
        st = length[:, None] / (k - 1)
        px = cx[:, None] + np.cumsum(np.cos(a) * st, 1) - np.cos(a[:, :1]) * st
        py = cy[:, None] + np.cumsum(np.sin(a) * st, 1) - np.sin(a[:, :1]) * st
        pz = cz[:, None] + lift[:, None] * np.sin(np.pi * 0.5 * s) + rng.normal(0, 0.0012, (q, k)).cumsum(1)
        Q = np.stack([px, py, pz], -1)
        for d in (-L, 0, L):
            W = Q + [d, 0, 0]
            keep = (W[..., 0].max(1) > -0.15) & (W[..., 0].min(1) < L + 0.15)
            if keep.any():
                P.append(W[keep].reshape(-1, 3))
                r.append((rad[keep][:, None] * np.linspace(1, 0.6, k)[None]).ravel())
                sh.append(np.repeat(shade[keep], k)); cnt.append(np.full(keep.sum(), k))

    ti = np.nonzero(tooth)[0]
    f = 0.45 if draft else 1.0
    # tufts: neighbouring fibres pull out together, some teeth more than others
    per = rng.lognormal(0, 0.45, HOLES)
    w = per[(x[ti] / PITCH).astype(int) % HOLES]
    clump = np.exp(0.85 * wobble(nx, 0.016 * nx / L, rng, closed=True))[ti]
    w = w * clump
    w /= w.sum()
    long_ = np.exp(0.40 * wobble(nx, 0.03 * nx / L, rng, closed=True))
    N = int(30000 * f)
    q = rng.choice(ti, N, p=w)
    t = rng.random(N) ** 0.6
    cy = core[q] + (skin[q] - core[q]) * (1 - t) * 0.9 + 0.004
    cz = -0.004 - 0.036 * t * np.clip((skin[q] - core[q]) / 0.03, 0.3, 1) + rng.uniform(0, 0.004, N)
    ln = np.clip(np.exp(rng.normal(np.log(0.042), 0.55, N)) * long_[q], 0.010, 0.175)
    strands(x[q] + rng.uniform(-0.5, 0.5, N) * L / nx, cy, cz, -np.pi / 2 + rng.normal(0, 0.62, N), ln, rng.uniform(0.00080, 0.00150, N), 9,
            rng.normal(0, 1.1, N), rng.normal(0.002, 0.010, N), rng.uniform(0.93, 1.04, N))
    # the mat of short ends on the torn core
    N = int(26000 * f)
    q = rng.choice(ti, N, p=w)
    t = rng.random(N)
    cy = core[q] + (skin[q] - core[q]) * (1 - t)
    cz = -0.001 - 0.038 * t * np.clip((skin[q] - core[q]) / 0.03, 0.3, 1) + rng.uniform(0.0005, 0.005, N)
    strands(x[q], cy, cz, rng.uniform(0, 2 * np.pi, N), np.exp(rng.normal(np.log(0.018), 0.4, N)), rng.uniform(0.0007, 0.0013, N), 6,
            rng.normal(0, 1.4, N), rng.normal(0.001, 0.003, N), rng.uniform(0.92, 1.03, N))
    # a few ends at the skin line and round the holes
    N = int(1500 * f)
    q = rng.integers(0, nx, N)
    strands(x[q], skin[q] + 0.002, np.full(N, 0.0006), -np.pi / 2 + rng.normal(0, 0.9, N), np.exp(rng.normal(np.log(0.012), 0.4, N)),
            rng.uniform(0.0007, 0.0011, N), 5, rng.normal(0, 1.0, N), rng.uniform(0.0, 0.003, N), rng.uniform(0.96, 1.02, N))
    P, r, sh, cnt = map(np.concatenate, (P, r, sh, cnt))
    np.savez(os.path.join(out, "torn-fibres.npz"), P=P.astype(np.float32), r=r.astype(np.float32), shade=sh.astype(np.float32), count=cnt.astype(np.int32))
    import room
    np.save(os.path.join(out, "room-card.npy"), room.room(fill=3.2, key=0.8, window=(-0.76, 0.60, 0.52)))
    json.dump({"camera": {"x0": 0.0, "x1": L, "y0": -(PY - LINE) / PP, "y1": LINE / PP, "ppcm": PP * (2 if draft else 4), "dist": 20},
               "env": "room-card.npy", "spp": 32 if draft else 96, "bounces": {"max": 16, "diffuse": 14, "transmission": 14, "glossy": 1}, "clamp": 0,
               "materials": {"card": {"kind": "paper", "color": [0.90, 0.893, 0.868]}, "fibre": {"kind": "wool", "color": [0.955, 0.95, 0.935], "gloss": 0.0, "through": 0.45}},
               "objects": [{"type": "mesh", "name": "card", "file": "torn-card.npz", "material": "card"},
                           {"type": "curves", "name": "fibres", "file": "torn-fibres.npz", "material": "fibre"}],
               "out": "torn.exr"}, open(os.path.join(out, "torn.json"), "w"), indent=1)
    np.savez(os.path.join(out, "torn-line.npz"), skin=skin, core=core)
    print("holes", HOLES, "pitch px", round(PITCH * PP, 1), "fibre points", len(P))


if __name__ == "__main__":
    main()
