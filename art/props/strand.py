"""A straight strand of red wool that repeats: its right end runs on into its left end.

python strand.py <workdir> [--draft]     then render strand.json, then finish.py strand
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yarn import Spin, spin, wobble

PX, PY = 1024, 24
PP = 38.0                      # pixels per cm in the finished strip
BODY = 0.185                   # cm, half the thickness of the strand


def tile(S, L, margin=0.6):
    """repeat everything one length to the left and right, joined up, cut a little outside the frame"""
    out = Spin()
    for P, r, s, c in zip(S.P, S.r, S.s, S.c):
        m, k = len(c), int(c[0])
        P, r, s = P.reshape(m, k, 3), r.reshape(m, k), s.reshape(m, k)
        if k > 20:                                       # runs the whole length
            Q = np.concatenate([P + [d * L, 0, 0] for d in (-1, 0, 1)], 1)
            keep = (Q[0, :, 0] > -margin) & (Q[0, :, 0] < L + margin)
            out.add(Q[:, keep], np.tile(r, (1, 3))[:, keep], np.tile(s, (1, 3))[:, keep])
        else:                                            # loose ends
            for d in (-1, 0, 1):
                Q = P + [d * L, 0, 0]
                keep = (Q[..., 0].max(1) > -margin) & (Q[..., 0].min(1) < L + margin)
                if keep.any():
                    out.add(Q[keep], r[keep], s[keep])
    return out


def main():
    out = sys.argv[1]
    draft = "--draft" in sys.argv
    rng = np.random.default_rng(5)
    L = PX / PP
    n = int(L / 0.022)
    s = np.arange(n) * L / n
    C = np.zeros((n, 3))
    C[:, 0] = s
    C[:, 1] = 0.010 * wobble(n, 1.6 / 0.022, rng, closed=True)
    T, U, W = np.tile([1.0, 0, 0], (n, 1)), np.tile([0, 1.0, 0], (n, 1)), np.tile([0, 0, 1.0], (n, 1))
    S = Spin()
    spin(S, C, BODY, rng, closed=True, ds=0.022, plies=3, fibres=60, pitch=L / round(L / 1.22), single=1.5, fr=0.0062,
         fuzz=70, fuzz_len=(0.07, 0.32), fuzz_r=0.0021, uneven=0.030, tone=0.10, ply_out=0.50, loose=0.55, line=(C, T, U, W, s, L))
    S = tile(S, L)
    print(S.save(os.path.join(out, "strand.npz")))
    h = PY / PP / 2
    import room
    np.save(os.path.join(out, "room-wool.npy"), room.room(fill=0.75, window=(-0.82, 0.60, 0.46)))
    json.dump({"camera": {"x0": 0.0, "x1": L, "y0": -h, "y1": h, "ppcm": PP * (2 if draft else 4)}, "env": "room-wool.npy", "spp": 24 if draft else 96,
               "bounces": {"max": 6, "diffuse": 5, "transmission": 5, "glossy": 1},
               "materials": {"wool": {"kind": "wool", "color": [0.62, 0.0120, 0.0085], "gloss": 0.015}},
               "objects": [{"type": "curves", "name": "strand", "file": "strand.npz", "material": "wool"}], "out": "strand.exr"},
              open(os.path.join(out, "strand.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
