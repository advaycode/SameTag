"""Turning flat panels into a starting 3D shape close to how the garment hangs.

Everything is in centimetres. x = image right, y = away from the camera, z = up.
z = 0 is the base of the collar at the centre back.
"""
from __future__ import annotations

import numpy as np

from mesher import bez, join, length, line, resample, spline, arclen


def smooth(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def mirror(c):
    return np.asarray(c, float)[::-1] * [-1, 1]


class Torso:
    """Wraps a front/back panel round a flattened tube. A pattern point keeps its distance from
    the centre line (measured round the body) and its distance below the shoulder seam."""

    def __init__(self, half_width, depth, sh_line, over=9.0, n=2.3, zmin=-120, x_scale=1.0, sh3=None, level=None):
        """half_width(z), depth(z) callables; sh_line(x) height of the shoulder seam at x in the flat pattern,
        sh3(x) its height on the body (same thing on a hanger).
        level=(chest y, front, back, side): below the chest line the grain hangs level, that many cm higher than in the flat."""
        self.zs = np.arange(zmin, 12, 0.5)
        self.sh = sh_line
        self.sh3 = sh3 or sh_line
        self.level = level
        self.over = over
        th = np.linspace(0, np.pi / 2, 181)
        self.nsamp = 161
        self.X = np.zeros((len(self.zs), self.nsamp))
        self.Y = np.zeros_like(self.X)
        self.q = np.zeros(len(self.zs))
        for i, z in enumerate(self.zs):
            q, b = float(half_width(z)), float(depth(z))
            lo, hi = 0.3 * q, q
            for _ in range(40):
                a = 0.5 * (lo + hi)
                px, py = a * np.sin(th) ** (2 / n), b * np.cos(th) ** (2 / n)
                p = np.hypot(np.diff(px), np.diff(py)).sum()
                lo, hi = (a, hi) if p < q else (lo, a)
            s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(px), np.diff(py)))])
            t = np.linspace(0, 1, self.nsamp) * s[-1]
            self.X[i], self.Y[i], self.q[i] = np.interp(t, s, px), np.interp(t, s, py), s[-1]

    def _tab(self, z, s):
        fi = np.clip((z - self.zs[0]) / 0.5, 0, len(self.zs) - 1.001)
        i = fi.astype(int); f = fi - i
        q = self.q[i] * (1 - f) + self.q[i + 1] * f
        u = np.clip(s / q, 0, 1) * (self.nsamp - 1)
        j = np.minimum(u.astype(int), self.nsamp - 2); g = u - j
        def g2(A):
            return ((A[i, j] * (1 - g) + A[i, j + 1] * g) * (1 - f) + (A[i + 1, j] * (1 - g) + A[i + 1, j + 1] * g) * f)
        return g2(self.X), g2(self.Y)

    def __call__(self, x, y, side):
        """side -1 front, +1 back"""
        P = self._raw(x, y, side)
        if self.level is None:
            return P
        yc, cf, cb, cs = self.level
        y = np.broadcast_to(np.asarray(y, float), np.shape(P[:, 0]))
        s = np.abs(np.asarray(x, float))
        q = np.interp(y, self.zs, self.q)
        b = smooth(0.40, 1.0, s / q)
        c = (cf if side < 0 else cb) * (1 - b) + cs * b
        z0 = self._raw(x, np.full(len(s), float(yc)), side)[:, 2]
        w = smooth(0, 1, (self.sh(s) - y) / np.maximum(self.sh(s) - yc, 1e-6))
        P[:, 2] = np.where(y <= yc, y + c, P[:, 2] + (yc + c - z0) * w)
        return P

    def _raw(self, x, y, side):
        x, y = np.asarray(x, float), np.asarray(y, float)
        s = np.abs(x)
        X, Y = self._tab(y, s)
        zs = self.sh(X)
        e = np.maximum(self.sh(s) - y, 0.0)          # distance below the shoulder seam
        # quarter ellipse over the shoulder, by arc length
        t = np.linspace(0, np.pi / 2, 60)
        yy = np.empty_like(X); zz = np.empty_like(X)
        D = self.over
        yq = np.sin(t)[None] * np.maximum(Y, 0.05)[:, None]
        zq = np.broadcast_to((1 - np.cos(t))[None] * D, yq.shape)
        seg = np.hypot(np.diff(yq, axis=1), np.diff(zq, axis=1))
        a = np.concatenate([np.zeros((len(X), 1)), np.cumsum(seg, 1)], 1)
        tot = a[:, -1]
        k = np.minimum((a < e[:, None]).sum(1), 59)
        k0 = np.maximum(k - 1, 0)
        r = np.arange(len(X))
        w = np.clip((e - a[r, k0]) / np.maximum(a[r, k] - a[r, k0], 1e-9), 0, 1)
        yy = yq[r, k0] * (1 - w) + yq[r, k] * w
        zz = zq[r, k0] * (1 - w) + zq[r, k] * w
        ext = np.maximum(e - tot, 0)
        zz = zz + ext
        k_ = np.clip(yy / np.maximum(Y, 0.05), 0, 1)      # at the shoulder seam the cloth lies straight across
        X = s * (1 - k_) + X * k_
        zs = self.sh3(X)
        return np.stack([np.sign(x) * X, side * yy, zs - zz], 1)

    def frame(self, x, y, side, d=0.05):
        """outward normal of the wrapped surface"""
        p = self(x, y, side)
        px = self(x + d, y, side) - self(x - d, y, side)
        py = self(x, y + d, side) - self(x, y - d, side)
        n = np.cross(px, py) * (1 if side < 0 else -1)
        n /= np.linalg.norm(n, axis=1)[:, None] + 1e-12
        return p, n


def fold_map(p, B, u, n, r):
    """Fold the plane about the line through B along u. n points to the body side.
    Returns (point on the body the material lies over, height above it, signed distance)."""
    d = (p - B) @ n
    along = (p - B) @ u
    q = np.pi * r / 2
    phi = np.clip(d / r, -np.pi / 2, np.pi / 2)
    lat = np.where(np.abs(d) <= q, -r * np.cos(phi), np.abs(d) - q)
    hgt = np.where(np.abs(d) <= q, r - r * np.sin(phi), np.where(d > 0, 0.0, 2 * r))
    return B + along[:, None] * u + lat[:, None] * n, hgt, d


def cap_curve(b, cap, k1=0.50, k2=0.52):
    """half sleeve head from the top (0,0) to the underarm (-b,-cap)"""
    return bez([0, 0], [-k1 * b, 0.0], [-k2 * b, -cap * 1.0], [-b, -cap])


def solve_bicep(target, cap, **k):
    lo, hi = 4.0, 40.0
    for _ in range(60):
        b = 0.5 * (lo + hi)
        lo, hi = (b, hi) if length(cap_curve(b, cap, **k)) < target else (lo, b)
    return b


def tube_sleeve(uv, edges, side, arm_pos, sp, armpit, axis, SL, half_hem, depth, bend=0.0, vcap=None, depth_hem=None, head=2.6):
    """Start shape of a sleeve. arm_pos: {'capL': (M,3), 'capR': (M,3)} positions of the armhole seam.
    axis: unit vector down the sleeve. bend: forward curve of the lower arm (cm)."""
    sg = 1 if side == "R" else -1
    out = np.zeros((len(uv), 3))
    vhem = uv[:, 1].min()
    vcap = vcap if vcap is not None else uv[edges["underL"][0], 1]
    axis = np.asarray(axis, float)
    nrm = np.array([-sg, 0, 0]) - axis * (-sg * axis[0]); nrm /= np.linalg.norm(nrm)
    depth_hem = depth if depth_hem is None else depth_hem
    for s_, cap, und in ((-1, "capL", "underL"), (1, "capR", "underR")):
        sel = uv[:, 0] * s_ >= -1e-9
        ids = np.array(edges[cap]); cu = uv[ids]; cp = arm_pos[cap]
        o = np.argsort(cu[:, 1]); cv = cu[o, 1]
        v = uv[sel, 1]
        iu = np.array(edges[und]); uu = uv[iu]; ou = np.argsort(uu[:, 1])
        w = np.where(v > vcap, np.interp(v, cv, np.abs(cu[o, 0])), np.interp(v, uu[ou, 1], np.abs(uu[ou, 0])))
        t = np.clip(np.abs(uv[sel, 0]) / np.maximum(w, 1e-6), 0, 1)
        Bc = np.stack([np.interp(v, cv, cp[o, k]) for k in range(3)], 1)
        f = np.clip((vcap - v) / (vcap - vhem), 0, 1)[:, None]
        end = sp + axis * (-vhem) + nrm * half_hem * 2
        Bu = armpit * (1 - f) + end * f
        B = np.where((v > vcap)[:, None], Bc, Bu)
        mid = sp + axis * (-v)[:, None] - nrm * (head * np.sin(np.pi * np.clip(-v / 34.0, 0, 1)) ** 0.8)[:, None]
        fr = -1 if ((s_ < 0) == (side == "R")) else 1
        dd = depth + (depth_hem - depth) * f[:, 0]
        bul = 2 * np.sqrt(np.clip(t * (1 - t), 0, None)) * dd * smooth(0, 7, -v)
        # even spacing round the tube rather than along the chord
        tt = 0.5 - 0.5 * np.cos(np.pi * t)
        tt = np.where(v > vcap, t, 0.5 * t + 0.5 * tt)
        P = mid * (1 - tt)[:, None] + B * tt[:, None]
        P[:, 1] += fr * bul
        P[:, 1] -= bend * smooth(0.35, 1.0, v / vhem) ** 1.5
        out[sel] = P
    return out


def tri_rest3d(X, T):
    """flat rest triangle from its 3D shape (for pieces moulded in 3D, like a collar)"""
    a, b, c = X[T[:, 0]], X[T[:, 1]], X[T[:, 2]]
    e = b - a
    l = np.linalg.norm(e, axis=1)
    u = e / l[:, None]
    f = c - a
    fx = (f * u).sum(1)
    fy = np.linalg.norm(f - fx[:, None] * u, axis=1)
    r = np.zeros((len(T), 3, 2))
    r[:, 1, 0] = l
    r[:, 2, 0], r[:, 2, 1] = fx, fy
    return r
