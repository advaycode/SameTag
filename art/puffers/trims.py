"""Hard and small parts: zip teeth and slider, knitted cuffs, stitches, hanger and hook. All cm."""
from __future__ import annotations

import numpy as np

from quilt import resample


def unit(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def superbox(half, e=0.35, nu=12, nv=8):
    """rounded box / pill: superellipsoid with half sizes `half`. Returns V, T"""
    u = np.linspace(-np.pi, np.pi, nu, endpoint=False)
    v = np.linspace(-np.pi / 2, np.pi / 2, nv + 1)
    f = lambda w, p: np.sign(w) * np.abs(w) ** p
    U, Vv = np.meshgrid(u, v)
    P = np.stack([f(np.cos(Vv), e) * f(np.cos(U), e) * half[0], f(np.cos(Vv), e) * f(np.sin(U), e) * half[1], f(np.sin(Vv), e) * half[2]], -1)
    V = P.reshape(-1, 3)
    i = np.arange((nv + 1) * nu).reshape(nv + 1, nu)
    a, b = i[:-1], i[1:]
    q = np.stack([a, np.roll(a, -1, 1), np.roll(b, -1, 1), b], -1).reshape(-1, 4)
    T = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    return V, T


def stamp(V, T, O, X, Y, Z):
    """copies of (V,T) at origins O with axes X,Y,Z (n,3)"""
    n, k = len(O), len(V)
    P = O[:, None] + V[None, :, :1] * X[:, None] + V[None, :, 1:2] * Y[:, None] + V[None, :, 2:] * Z[:, None]
    F = (T[None] + (np.arange(n) * k)[:, None, None]).reshape(-1, 3)
    return P.reshape(-1, 3), F


def tube(path, r, seg=16, caps=True):
    """round wire along a polyline; r scalar or per point"""
    p = np.asarray(path, float)
    n = len(p)
    r = np.broadcast_to(np.asarray(r, float), n)
    t = unit(np.gradient(p, axis=0))
    ref = np.array([0, 1.0, 0]) if abs(t[0] @ [0, 1, 0]) < 0.9 else np.array([1.0, 0, 0])
    a = np.zeros_like(p)
    a[0] = unit(np.cross(t[0], ref))
    for i in range(1, n):                                    # parallel transport
        v = a[i - 1] - t[i] * (a[i - 1] @ t[i])
        a[i] = unit(v)
    b = np.cross(t, a)
    th = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    V = (p[:, None] + r[:, None, None] * (np.cos(th)[None, :, None] * a[:, None] + np.sin(th)[None, :, None] * b[:, None])).reshape(-1, 3)
    i = np.arange(n * seg).reshape(n, seg)
    q = np.stack([i[:-1], np.roll(i[:-1], -1, 1), np.roll(i[1:], -1, 1), i[1:]], -1).reshape(-1, 4)
    T = [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    if caps:
        c0, c1 = len(V), len(V) + 1
        V = np.vstack([V, p[0] - t[0] * r[0] * 0.6, p[-1] + t[-1] * r[-1] * 0.6])
        k = np.arange(seg)
        T += [np.stack([np.full(seg, c0), np.roll(k, -1), k], 1), np.stack([np.full(seg, c1), i[-1][k], i[-1][np.roll(k, -1)]], 1)]
    return V, np.vstack(T)


def join_meshes(parts):
    V, T, o = [], [], 0
    for v, t in parts:
        V.append(v); T.append(np.asarray(t) + o); o += len(v)
    return np.vstack(V), np.vstack(T)


# ------------------------------------------------------------------ zip
def line_frame(P, N, step):
    """even samples along a 3D line with up / out / right axes"""
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    n = max(2, int(round(s[-1] / step)))
    q = np.linspace(0, s[-1], n + 1)
    p = np.stack([np.interp(q, s, P[:, k]) for k in range(3)], 1)
    o = unit(np.stack([np.interp(q, s, N[:, k]) for k in range(3)], 1))
    ker = np.ones(5) / 5
    pp = np.stack([np.convolve(np.pad(p[:, k], 2, "edge"), ker, "valid") for k in range(3)], 1)
    up = unit(np.gradient(pp, axis=0))
    o = unit(o - up * (o * up).sum(1, keepdims=True))
    return p, up, o, np.cross(up, o)


def zip_teeth(P, N, side, pitch=0.30, size=(0.21, 0.085, 0.12), open_=False):
    """moulded teeth along the edge line P (bottom to top) with outward normals N. side +1: image right half"""
    p, up, out, right = line_frame(P, N, pitch)
    p = p[:-1] + up[:-1] * pitch * (0.25 if side > 0 else 0.75)
    up, out, right = up[:-1], out[:-1], right[:-1]
    # `right` must point to the image right
    sg = np.sign(right[:, 0].mean()) or 1.0
    right = right * sg
    off = size[0] * (0.62 if not open_ else 0.75)
    V, T = superbox(size, 0.45, 12, 6)
    return stamp(V, T, p + right * (side * off) + out * 0.10, right, up, out)


def slider(o, up, out, right, w=0.52, metal=True):
    """slider body, bridge and pull tab hanging down"""
    parts = []
    V, T = superbox((w, 0.62, 0.20), 0.5, 20, 10)
    V = V * [1, 1, 1]
    V[:, 0] *= 1 - 0.22 * np.clip(-V[:, 1] / 0.62, 0, 1)              # narrower below, like the letter Y
    parts.append(stamp(V, T, (o + out * 0.18)[None], right[None], up[None], out[None]))
    th = np.linspace(0, np.pi, 14)
    br = o + up * 0.02 + out * 0.34 + np.outer(np.cos(th) * 0.42, up) + np.outer(np.sin(th) * 0.20, out)
    parts.append(tube(br, 0.075, 10))
    return join_meshes(parts)


def pull_tab(o, up, out, right, L=2.5, w=0.36, swing=0.12, over=None, gap=0.34):
    """flat tab with a hole, hanging from the slider bridge; `swing` leans it sideways.
    over=(P, N): the zip's own line and outward normals; the tab leans out just far enough to lie on top of the teeth"""
    g = np.array([0, 0, -1.0])
    d = unit(g + right * swing + out * 0.10)
    if over is not None:
        P, N = over
        s = np.linspace(0.7, 0.55 + L, 14)[:, None]
        for k in np.arange(0.10, 1.4, 0.02):
            d = unit(g + right * swing + out * k)
            q = o + out * 0.50 + up * 0.10 + d * s
            j = np.abs(q[:, None, 2] - P[None, :, 2]).argmin(1)
            if ((q - P[j]) * N[j]).sum(1).min() >= gap:
                break
    x = unit(np.cross(d, out)); n = np.cross(x, d)
    top = o + out * 0.50 + up * 0.10
    parts = []
    th = np.linspace(0, 2 * np.pi, 20)
    ring = top + d * 0.34 + np.outer(np.cos(th) * 0.34, d) + np.outer(np.sin(th) * 0.20, x)
    parts.append(tube(ring, 0.055, 10, caps=False))
    V, T = superbox((w, L / 2, 0.085), 0.42, 20, 8)
    V[:, 0] *= 0.82 + 0.18 * np.clip(-V[:, 1] / (L / 2), -1, 1)
    parts.append(stamp(V, T, (top + d * (0.55 + L / 2))[None], x[None], (-d)[None], n[None]))
    return join_meshes(parts)


# ------------------------------------------------------------------ cuffs
def knit_cuff(P, U, rows, thick=0.24, ribs=30, amp=0.055, axis=None):
    """P (rows, cols, 3): a tube of points, top row first; closed round. Returns a rounded, ribbed, double cuff
    (V, T, uv in cm)"""
    R, C = P.shape[:2]
    c = P.mean(1, keepdims=True)
    # outward normal
    t = np.roll(P, -1, 1) - np.roll(P, 1, 1)
    dn = np.gradient(P, axis=0)
    N = unit(np.cross(t, dn))
    if ((P - c) * N).sum(-1).mean() < 0:
        N = -N
    seg = np.linalg.norm(np.diff(P[R // 2], axis=0, append=P[R // 2][:1]), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])[:-1]
    per = seg.sum()
    ph = s / per * ribs * 2 * np.pi
    rib = np.cos(ph)
    rib = np.sign(rib) * np.abs(rib) ** 0.7
    v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1))])
    # the outside goes down, rolls round the bottom edge and up the inside
    k = 9
    a = np.linspace(0, np.pi, k)
    rowsV, rowsU = [], []
    pucker = 1 + 0.0 * v
    for i in range(R):
        rowsV.append(P[i] + N[i] * (thick / 2 + amp * rib * pucker[i])[:, None])
        rowsU.append(v[i])
    dend = unit(P[-1] - P[-2])
    for j in range(1, k - 1):
        r = thick / 2 + amp * rib * np.cos(a[j]) ** 2
        rowsV.append(P[-1] + N[-1] * (np.cos(a[j]) * r)[:, None] + dend * (np.sin(a[j]) * r)[:, None])
        rowsU.append(v[-1] + a[j] / np.pi * thick)
    for i in range(R - 1, -1, -1):
        rowsV.append(P[i] - N[i] * (thick / 2 + amp * rib * 0.6)[:, None])
        rowsU.append(v[-1] + thick + (v[-1] - v[i]))
    G = np.stack(rowsV)
    n = len(G)
    idx = np.arange(n * C).reshape(n, C)
    j = np.arange(C)
    j2 = (j + 1) % C
    q = np.stack([idx[:-1][:, j], idx[1:][:, j], idx[1:][:, j2], idx[:-1][:, j2]], -1).reshape(-1, 4)
    uu = np.concatenate([s, [per]])
    UV = np.zeros((n - 1, C, 4, 2))
    ru = np.array(rowsU)
    UV[..., 0, 0] = uu[j]; UV[..., 1, 0] = uu[j]; UV[..., 2, 0] = uu[j + 1]; UV[..., 3, 0] = uu[j + 1]
    UV[..., 0, 1] = -ru[:-1, None]; UV[..., 1, 1] = -ru[1:, None]; UV[..., 2, 1] = -ru[1:, None]; UV[..., 3, 1] = -ru[:-1, None]
    return G.reshape(-1, 3), q, UV.reshape(-1, 4, 2), per / ribs


# ------------------------------------------------------------------ stitches
def stitches(P, N, step=0.32, gap=0.22, lift=0.02, k=5):
    """running stitch along a 3D line: short arcs (n,k,3)"""
    p, up, out, right = line_frame(P, N, step)
    a, b = p[:-1] + (p[1:] - p[:-1]) * gap / 2, p[1:] - (p[1:] - p[:-1]) * gap / 2
    t = np.linspace(0, 1, k)
    h = (np.sin(np.pi * t) ** 0.6) * lift
    return a[:, None] * (1 - t)[None, :, None] + b[:, None] * t[None, :, None] + out[:-1][:, None] * h[None, :, None]


# ------------------------------------------------------------------ hanger
def hanger(half, z0, z1, y=0.0, neck_h=1.6, thick=1.15, seg=26, n=120, dip=0.5):
    """flat wooden hanger: top edge from height z0 at the middle to z1 at the ends (+-half)"""
    x = np.linspace(-half, half, n)
    a = np.abs(x) / half
    top = z0 + (z1 - z0) * a ** 1.12 + neck_h * np.exp(-(x / 2.1) ** 2) * 0.55
    hgt = np.interp(a, [0, 0.12, 0.5, 0.9, 1.0], [3.0, 2.9, 2.6, 2.3, 1.7])
    endr = np.clip((1 - a) / 0.05, 0, 1) ** 0.5
    hgt = hgt * (0.35 + 0.65 * endr)
    th = np.interp(a, [0, 0.5, 1.0], [1.0, 1.0, 1.25]) * thick / 2 * (0.4 + 0.6 * endr)
    mid = top - hgt / 2
    yy = y - 0.9 * a ** 2                                       # the ends come forward a little, like shoulders do
    u = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    f = lambda w, p: np.sign(w) * np.abs(w) ** p
    V = np.stack([np.repeat(x[:, None], seg, 1), yy[:, None] + th[:, None] * f(np.cos(u), 0.7)[None],
                  mid[:, None] + hgt[:, None] / 2 * f(np.sin(u), 0.62)[None]], -1).reshape(-1, 3)
    i = np.arange(n * seg).reshape(n, seg)
    q = np.stack([i[:-1], np.roll(i[:-1], -1, 1), np.roll(i[1:], -1, 1), i[1:]], -1).reshape(-1, 4)
    T = [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    c0, c1 = len(V), len(V) + 1
    V = np.vstack([V, [[x[0], yy[0], mid[0]], [x[-1], yy[-1], mid[-1]]]])
    k = np.arange(seg)
    T += [np.stack([np.full(seg, c0), k, np.roll(k, -1)], 1), np.stack([np.full(seg, c1), i[-1][np.roll(k, -1)], i[-1][k]], 1)]
    return V, np.vstack(T), float(top[n // 2])


def hook(z, stem=2.6, R=2.25, r=0.165, y=0.0, open_=205.0):
    """steel hook on the hanger. Returns wire mesh, tip cap mesh and the point where the rail sits"""
    zc = z + stem + R + 0.55
    # stem, an easy S out to the right side, then round the top and down the left
    a0 = -52.0
    a = np.radians(np.linspace(a0, open_, 90))
    arc = np.stack([R * np.cos(a), np.full_like(a, y), zc + R * np.sin(a)], 1)
    p0, d0 = np.array([0, y, z - 0.8]), np.array([0, 0, 1.0])
    p1 = np.array([0, y, z + stem * 0.55])
    t1 = np.array([-np.sin(a[0]), 0, np.cos(a[0])])
    t = np.linspace(0, 1, 40)[:, None]
    L = np.linalg.norm(arc[0] - p1) * 0.62
    b = (1 - t) ** 3 * p1 + 3 * (1 - t) ** 2 * t * (p1 + d0 * L) + 3 * (1 - t) * t * t * (arc[0] - t1 * L) + t ** 3 * arc[0]
    path = np.vstack([np.linspace(p0, p1, 12)[:-1], b, arc[1:]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    path = resample(path, 220)
    V, T = tube(path, r, 18)
    # small ferrule where the wire enters the wood
    Vf, Tf = tube(np.array([[0, y, z - 0.25], [0, y, z + 0.02], [0, y, z + 0.10]]), [0.42, 0.42, 0.30], 24)
    end = path[-1]; d = unit(path[-1] - path[-4])
    Vc, Tc = tube(np.array([end - d * 0.55, end - d * 0.2, end + d * 0.12, end + d * 0.26]), [0.235, 0.25, 0.235, 0.12], 18)
    top = np.array([0, y, zc + R - r])
    return (V, T), (Vf, Tf), (Vc, Tc), top, zc + R + r
