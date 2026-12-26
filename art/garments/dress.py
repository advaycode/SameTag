"""From a draped sheet to a finished garment: thickness, seams, stitching, buttons, flaps, welts.

Everything flat is painted in pattern centimetres, so a check runs straight through a pocket flap
and a stitch line keeps its distance from the edge however the cloth hangs."""
from __future__ import annotations

import cv2
import numpy as np
from scipy.spatial import cKDTree

import solid
from mesher import Garment, Panel, arclen, bez, join, length, line, resample

PP = 20.0                       # texture pixels per cm


# ------------------------------------------------------------------ flat painting
def offset(c, d):
    """polyline moved d cm to its left"""
    c = np.asarray(c, float)
    t = np.gradient(c, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None] + 1e-12
    return c + np.stack([-t[:, 1], t[:, 0]], 1) * d


def fbm(shape, pp, wl, seed, octaves=4, gain=0.5, stretch=(1, 1)):
    """smooth random field, zero mean, about unit spread. wl: longest wave in cm"""
    rng = np.random.default_rng(seed)
    out = np.zeros(shape, np.float32)
    a = 1.0
    for o in range(octaves):
        w = wl / 2 ** o * pp
        n = (max(3, int(np.ceil(shape[0] / (w * stretch[1]))) + 3), max(3, int(np.ceil(shape[1] / (w * stretch[0]))) + 3))
        g = rng.standard_normal(n).astype(np.float32)
        big = cv2.resize(g, (int(n[1] * w * stretch[0]) + 1, int(n[0] * w * stretch[1]) + 1), interpolation=cv2.INTER_CUBIC)
        out += a * big[:shape[0], :shape[1]]
        a *= gain
    return (out - out.mean()) / (out.std() + 1e-9)


class Paint:
    """Texture of one pattern piece: colour multiplier and height (cm). Row 0 is the lowest y."""

    def __init__(self, pts, pp=PP, pad=0.7):
        pts = np.asarray(pts, float)
        self.pp = pp
        self.lo = pts.min(0) - pad
        hi = pts.max(0) + pad
        self.w, self.h = (np.ceil((hi - self.lo) * pp)).astype(int)
        self.rgb = np.ones((self.h, self.w, 3), np.float32)
        self.ht = np.zeros((self.h, self.w), np.float32)
        self.X = (self.lo[0] + (np.arange(self.w, dtype=np.float32) + 0.5) / pp)[None]
        self.Y = (self.lo[1] + (np.arange(self.h, dtype=np.float32) + 0.5) / pp)[:, None]

    def px(self, c):
        return (np.asarray(c, float) - self.lo) * self.pp - 0.5

    def _mask(self, c, w=1, closed=False):
        m = np.zeros((self.h, self.w), np.uint8)
        q = np.round(self.px(c) * 16).astype(np.int32)
        cv2.polylines(m, [q.reshape(-1, 1, 2)], closed, 255, w, cv2.LINE_8, 4)
        return m

    def dist(self, c):
        return cv2.distanceTransform(255 - self._mask(c), cv2.DIST_L2, cv2.DIST_MASK_PRECISE) / self.pp

    def groove(self, c, depth=0.06, width=0.16, dark=0.10, shoulder=0.0, sw=0.75):
        """a pressed seam: a narrow valley, a hint of shade, and the seam allowance lifting the cloth beside it"""
        d = self.dist(c)
        self.ht -= (depth * np.exp(-(d / width) ** 2)).astype(np.float32)
        if shoulder:
            self.ht += (shoulder * np.exp(-((d - sw * 0.6) / (sw * 0.5)) ** 2)).astype(np.float32)
        if dark:
            self.rgb *= (1 - dark * np.exp(-(d / (width * 0.75)) ** 2))[..., None].astype(np.float32)

    def valley(self, c, depth, width):
        self.ht -= (depth * np.exp(-(self.dist(c) / width) ** 2)).astype(np.float32)

    def stitch(self, c, pitch=0.34, duty=0.70, width=0.075, tint=(0.80, 0.76, 0.70), depth=0.035, pull=0.03, pw=0.20, seed=0, jit=0.03):
        """a row of stitches: each one a short thread lying in a small dimple"""
        c = np.asarray(c, float)
        L = length(c)
        n = max(2, int(round(L / pitch)))
        s = arclen(c)
        rng = np.random.default_rng(seed)
        a = (np.arange(n) + 0.5 - duty / 2) * L / n + rng.normal(0, jit * pitch, n)
        b = a + duty * L / n
        P = lambda t: np.stack([np.interp(t, s, c[:, 0]), np.interp(t, s, c[:, 1])], 1)
        A, B = self.px(P(a)), self.px(P(b))
        k = 4                                                   # draw large, shrink: thin threads stay clean
        x0, y0 = np.floor(np.minimum(A, B).min(0) - 4).astype(int); x1, y1 = np.ceil(np.maximum(A, B).max(0) + 5).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, self.w), min(y1, self.h)
        if x1 <= x0 or y1 <= y0:
            return
        big = np.zeros(((y1 - y0) * k, (x1 - x0) * k), np.uint8)
        w = max(1, int(round(width * self.pp * k)))
        for p, q in zip(A, B):
            p_ = ((p - [x0, y0]) * k + (k - 1) / 2); q_ = ((q - [x0, y0]) * k + (k - 1) / 2)
            cv2.line(big, tuple(np.round(p_ * 16).astype(int).tolist()), tuple(np.round(q_ * 16).astype(int).tolist()), 255, w, cv2.LINE_AA, 4)
        m = cv2.resize(big, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        sl = np.s_[y0:y1, x0:x1]
        self.rgb[sl] *= 1 - m[..., None] * (1 - np.asarray(tint, np.float32))
        if pull:
            self.valley(c, pull, pw)
        self.ht[sl] += depth * m

    def hole(self, p, ang, L=3.0, keyhole=True, tint=(0.62, 0.56, 0.50)):
        """a worked buttonhole: a dark slit inside two raised rows of thread"""
        u = np.array([np.cos(np.radians(ang)), np.sin(np.radians(ang))]); v = np.array([-u[1], u[0]])
        q = np.stack(np.broadcast_arrays(self.X - p[0], self.Y - p[1]), -1)
        a, b = q @ u.astype(np.float32), q @ v.astype(np.float32)
        d = np.hypot(np.maximum(np.maximum(-a, a - L), 0), b)                       # distance to the slit
        if keyhole:
            d = np.minimum(d, np.maximum(np.hypot(a - 0.1, b) - 0.16, 0))
        purl = 0.82 + 0.18 * np.cos(2 * np.pi * (a * 11 + 3 * b))
        band = np.exp(-((d - 0.115) / 0.075) ** 4)
        self.ht += (band * 0.075 * purl).astype(np.float32)
        t = np.asarray(tint, np.float32)
        self.rgb *= 1 - band[..., None].astype(np.float32) * (1 - t * purl[..., None].astype(np.float32))
        slit = np.exp(-(d / 0.045) ** 2)
        self.ht -= (slit * 0.12).astype(np.float32)
        self.rgb *= (1 - 0.8 * slit[..., None]).astype(np.float32)

    def tex(self):
        return np.dstack([self.rgb, self.ht]).astype(np.float32)

    def uv(self, cm):
        return (np.asarray(cm) - self.lo) * self.pp / [self.w, self.h]


# ------------------------------------------------------------------ small solids
def lathe(prof, n=48):
    """profile [(radius, height)] turned round the z axis, outward faces"""
    p = np.asarray(prof, float)
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    V = np.stack([p[:, None, 0] * np.cos(a), p[:, None, 0] * np.sin(a), np.repeat(p[:, 1:2], n, 1)], -1).reshape(-1, 3)
    k = len(p); i = np.arange(k * n).reshape(k, n); j = np.roll(i, -1, 1)
    q = np.stack([i[:-1], j[:-1], j[1:], i[1:]], -1).reshape(-1, 4)
    return V, np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def rod(P, r, n=10, cap=True):
    """round tube along a polyline; r scalar or per point"""
    P = np.asarray(P, float); m = len(P)
    r = np.broadcast_to(np.asarray(r, float), m)
    t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1)[:, None] + 1e-12
    x = np.cross(t[0], [0, 0, 1.0])
    if np.linalg.norm(x) < 0.1:
        x = np.cross(t[0], [0, 1.0, 0])
    x /= np.linalg.norm(x)
    X = [x]
    for k in range(1, m):
        x = X[-1] - t[k] * (X[-1] @ t[k]); X.append(x / np.linalg.norm(x))
    X = np.array(X); Y = np.cross(t, X)
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    V = (P[:, None] + (X[:, None] * np.cos(a)[None, :, None] + Y[:, None] * np.sin(a)[None, :, None]) * r[:, None, None]).reshape(-1, 3)
    i = np.arange(m * n).reshape(m, n); j = np.roll(i, -1, 1)
    q = np.stack([i[:-1], j[:-1], j[1:], i[1:]], -1).reshape(-1, 4)
    T = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    if cap:
        V = np.vstack([V, P[0], P[-1]])
        a_, b_ = m * n, m * n + 1
        T = np.vstack([T, np.stack([np.full(n, a_), j[0], i[0]], 1), np.stack([np.full(n, b_), i[-1], j[-1]], 1)])
    return V, T


def join_meshes(parts):
    V, T, o = [], [], 0
    for v, t in parts:
        V.append(v); T.append(np.asarray(t) + o); o += len(v)
    return np.vstack(V), np.vstack(T)


def put(V, frame, off=0.0):
    """local (x right, y up, z out) -> world"""
    o, x, y, n = frame
    return o + V[:, :1] * x + V[:, 1:2] * y + (V[:, 2:3] + off) * n


def button(R=1.15, holes=4, rim=0.16, t=0.34):
    """(body, holes, thread) in local coordinates, lying at z = 0 upwards"""
    p = [(0.001, t * 0.62), (R * 0.45, t * 0.62), (R - rim * 1.9, t * 0.66), (R - rim * 1.35, t * 0.86), (R - rim * 0.8, t * 1.0),
         (R - rim * 0.3, t * 0.97), (R - 0.03, t * 0.80), (R, t * 0.55), (R - 0.05, t * 0.25), (R - 0.25, 0.0)]
    prof = resample(np.array(p), 40)
    body = lathe(prof, 56)
    d = R * 0.20
    at = [(d, d), (-d, d), (-d, -d), (d, -d)] if holes == 4 else [(d * 1.1, 0), (-d * 1.1, 0)]
    hs = [(lathe([(0.001, 0.004), (0.085, 0.004), (0.105, -0.02)], 16)[0] + [x, y, t * 0.62], lathe([(0.001, 0), (0.085, 0), (0.105, -0.02)], 16)[1]) for x, y in at]
    th = []
    pairs = [(0, 1), (3, 2)] if holes == 4 else [(0, 1)]
    for a, b in pairs:
        for k in (-0.035, 0.035):
            p0, p1 = np.array(at[a]), np.array(at[b])
            s = np.linspace(0, 1, 9)
            P = np.stack([p0[0] + (p1[0] - p0[0]) * s, p0[1] + (p1[1] - p0[1]) * s + k, t * 0.62 + 0.055 * np.sin(np.pi * s) + 0.005], 1)
            th.append(rod(P, 0.034, 8))
    return body, join_meshes(hs), join_meshes(th)


# ------------------------------------------------------------------ the garment itself
class Dressed:
    def __init__(self, m, X, k=2, thick=0.36, tidy=6, puff=None):
        self.m = m
        r = m.res
        uvc = r["puv"][m.C]
        X = solid.tidy_sheet(X, m.T, uvc, r["pid"], tidy)
        V, T, C, tag = solid.refine(X, m.T, uvc, r["pid"], k)
        self.names = m.names
        self.V, self.T, self.C, self.pid = V, T, C, r["pid"][tag]
        self.cen = C.mean(1)
        self.thick = thick
        self.puff = puff
        self.N = solid.vnormal(V, T)
        self.surf = solid.Surface(V + self.N * thick / 2, T, C, self.pid, m.names, self.N)
        self.back = solid.Surface(V - self.N * thick / 2, T, C, self.pid, m.names, -self.N)

    def lift(self, fn):
        """real displacement (cm along the normal) from a function of (panel name, flat points)"""
        d = np.zeros(len(self.V)); c = np.zeros(len(self.V))
        for k, n in enumerate(self.names):
            s = np.nonzero(self.pid == k)[0]
            h = fn(n, self.C[s].reshape(-1, 2))
            np.add.at(d, self.T[s].ravel(), h); np.add.at(c, self.T[s].ravel(), 1)
        self.V = self.V + self.N * (d / np.maximum(c, 1))[:, None]
        self.N = solid.vnormal(self.V, self.T)
        t = self.thick
        self.surf = solid.Surface(self.V + self.N * t / 2, self.T, self.C, self.pid, self.names, self.N)
        self.back = solid.Surface(self.V - self.N * t / 2, self.T, self.C, self.pid, self.names, -self.N)

    def build(self, scene, name, outer, inner, keep, facing):
        """outer / inner: {panel: (material, Paint)}. keep: mask of inner triangles to render at all.
        facing: mask of triangles whose inner side is the shell cloth (else lining)."""
        V, T, C, part, src = solid.solidify(self.V, self.T, self.C, self.thick, N=self.N, inner=keep)[:5]
        mats, mi, uv = [], np.zeros(len(T), int), np.zeros((len(T), 3, 2))
        p = self.pid[src]
        for k, n in enumerate(self.names):
            for table, sel in ((outer, (part == 0) | ((part == 2) & True)), (inner, part == 1)):
                s = (p == k) & sel
                if not s.any():
                    continue
                if table is inner:
                    f = facing[src]
                    for key, q in (("facing", s & f), ("lining", s & ~f)):
                        if q.any():
                            mat, pa = inner[(n, key)] if (n, key) in inner else inner[key]
                            if mat not in mats:
                                mats.append(mat)
                            mi[q] = mats.index(mat)
                            uv[q] = pa.uv(C[q]) if pa is not None else 0
                else:
                    mat, pa = outer[n]
                    if mat not in mats:
                        mats.append(mat)
                    mi[s] = mats.index(mat)
                    uv[s] = pa.uv(C[s]) if pa is not None else 0
        scene.mesh(name, V, T, mats, mi=mi, cm=C, tex=uv)


def flat_mesh(outline, h=0.45, seed=1, lines=None):
    """triangulated flat shape; returns uv, tris"""
    g = Garment("flat")
    g.add(Panel("p", [("e%d" % i, np.asarray(c, float)) for i, c in enumerate(outline)], lines=lines or {}))
    r = g.build(h, seed=seed)
    return r["meshes"]["p"]["uv"], r["meshes"]["p"]["tris"]


def rounded(x0, x1, y0, y1, r=1.2, slant=0.0, corners=(True, True)):
    """a flap: straight top, rounded lower corners; slant lowers the outer end (cm). counter-clockwise edges"""
    f = lambda c: np.asarray(c, float) + np.stack([np.zeros(len(c)), (np.asarray(c)[:, 0] - x0) / (x1 - x0) * slant], 1)
    a = 0.45 * r
    e = []
    r0, r1 = (r if corners[0] else 0.01), (r if corners[1] else 0.01)
    e.append(f(line([x0 + r0, y0], [x1 - r1, y0])))
    e.append(f(bez([x1 - r1, y0], [x1 - r1 * 0.45, y0], [x1, y0 + r1 * 0.45], [x1, y0 + r1])))
    e.append(f(line([x1, y0 + r1], [x1, y1])))
    e.append(f(line([x1, y1], [x0, y1])))
    e.append(f(line([x0, y1], [x0, y0 + r0])))
    e.append(f(bez([x0, y0 + r0], [x0, y0 + r0 * 0.45], [x0 + r0 * 0.45, y0], [x0 + r0, y0])))
    return e


def patch(d, scene, name, panel, outline, mat, paint, off=0.10, thick=0.30, stiff=14, h=0.45, curl=0.0, side=1, k=1, inner=None):
    """A piece of cloth lying on the garment. off: gap under it (number or function of flat points).
    stiff: smoothing steps, so it bridges small folds as a real flap does."""
    uv, T = flat_mesh(outline, h)
    o = off(uv) if callable(off) else np.full(len(uv), float(off))
    S = d.surf if side > 0 else d.back
    P, N = S(panel, uv, o + thick / 2)
    if stiff:
        A = solid._edges(T)[0]
        from scipy.sparse import coo_matrix
        n = len(uv)
        M = coo_matrix((np.ones(2 * len(A)), (np.r_[A[:, 0], A[:, 1]], np.r_[A[:, 1], A[:, 0]])), (n, n)).tocsr()
        g = np.asarray(M.sum(1)).ravel()[:, None]
        D = ((P - S(panel, uv, 0)[0]) * N).sum(1)
        Q = P.copy()
        for _ in range(stiff):
            # smooth the shape but keep it from sinking into the garment, and keep its edges in place across the cloth
            L = (M @ Q) / g - Q
            Q = Q + 0.5 * N * (L * N).sum(1)[:, None]
            h_ = ((Q - P) * N).sum(1)
            Q = Q + N * np.maximum(0, -h_)[:, None]
        P = Q
    V, T2, C, _, _ = solid.subdivide(P, T, uv[T], k=k)
    if solid.vnormal(V, T2)[0] @ N[0] < 0:
        T2 = T2[:, ::-1]; C = C[:, ::-1]
    VV, TT, CC, part, _, _ = solid.solidify(V, T2, C, thick)
    scene.mesh(name, VV, TT, [mat, inner or mat], mi=(part == 1).astype(int), cm=CC, tex=paint.uv(CC))
    return solid.Surface(V + solid.vnormal(V, T2) * thick / 2, T2, C, np.zeros(len(T2), int), ["p"])


def add_button(scene, name, frame, mats, R=1.15, holes=4, off=0.02, rot=0.0, face=0.5, rim=0.16, t=0.34):
    """mats: (body, hole, thread)"""
    o, x, y, n = frame
    n = n * (1 - face) + np.array([0, -1.0, 0]) * face; n /= np.linalg.norm(n)
    x = x - n * (x @ n); x /= np.linalg.norm(x); y = np.cross(n, x)
    c, s = np.cos(np.radians(rot)), np.sin(np.radians(rot))
    fr = (o, x * c + y * s, y * c - x * s, n)
    for (V, T), mt, k in zip(button(R, holes, rim, t), mats, ("b", "h", "t")):
        scene.mesh(f"{name}_{k}", put(V, fr, off), T, mt)
