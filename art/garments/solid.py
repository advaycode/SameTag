"""From the draped sheet to something with thickness: Loop subdivision, rounded cloth edges,
and helpers for laying details (buttons, flaps, zips, stitches) on the draped surface."""
from __future__ import annotations

import numpy as np
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree


def _edges(T):
    e = np.vstack([T[:, [1, 2]], T[:, [2, 0]], T[:, [0, 1]]])
    key = np.sort(e, 1)
    u, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    return u, inv.reshape(3, -1).T, cnt, np.concatenate([T[:, 0], T[:, 1], T[:, 2]])


def boundary_edges(T):
    u, inv, cnt, _ = _edges(T)
    return u[cnt == 1]


def subdivide(V, T, C, attrs=None, k=1, crease=140):
    """Loop subdivision. V verts, T tris, C (T,3,m) per-corner data (linear), attrs {name: per vertex}."""
    attrs = dict(attrs or {})
    tag = np.arange(len(T))
    for _ in range(k):
        n = len(V)
        u, te, cnt, opp = _edges(T)
        m = len(u)
        inner = cnt == 2
        S = np.zeros((m, V.shape[1]))
        np.add.at(S, te.T.ravel(), V[opp])
        E = 0.5 * (V[u[:, 0]] + V[u[:, 1]])
        E[inner] = 0.375 * (V[u[inner, 0]] + V[u[inner, 1]]) + 0.125 * S[inner]
        # old vertices
        A = coo_matrix((np.ones(2 * m), (np.r_[u[:, 0], u[:, 1]], np.r_[u[:, 1], u[:, 0]])), (n, n)).tocsr()
        deg = np.asarray(A.sum(1)).ravel()
        bnd = np.zeros(n, bool)
        be = u[~inner & (cnt == 1)]
        bnd[be.ravel()] = True
        beta = np.where(deg == 3, 3 / 16, 3 / (8 * np.maximum(deg, 1)))
        Vn = V * (1 - deg * beta)[:, None] + (A @ V) * beta[:, None]
        Bm = coo_matrix((np.ones(2 * len(be)), (np.r_[be[:, 0], be[:, 1]], np.r_[be[:, 1], be[:, 0]])), (n, n)).tocsr()
        bs = Bm @ V
        bd = np.asarray(Bm.sum(1)).ravel()
        Vb = 0.75 * V + 0.125 * bs
        # keep real corners sharp
        two = bnd & (bd == 2)
        d = np.zeros(n)
        idx = np.nonzero(two)[0]
        nb = Bm[idx].indices.reshape(-1, 2)
        a, b = V[nb[:, 0]] - V[idx], V[nb[:, 1]] - V[idx]
        cs = (a * b).sum(1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-12)
        sharp = np.zeros(n, bool)
        sharp[idx] = np.degrees(np.arccos(np.clip(cs, -1, 1))) < crease
        Vn[bnd] = Vb[bnd]
        keep = sharp | (bnd & (bd != 2))
        Vn[keep] = V[keep]
        V = np.vstack([Vn, E])
        for name, q in attrs.items():
            attrs[name] = np.concatenate([q, 0.5 * (q[u[:, 0]] + q[u[:, 1]])])
        a, b, c = T.T
        bc, ca, ab = (te + n).T
        ca_, cb_, cc_ = C[:, 0], C[:, 1], C[:, 2]
        mbc, mca, mab = 0.5 * (cb_ + cc_), 0.5 * (cc_ + ca_), 0.5 * (ca_ + cb_)
        T = np.vstack([np.stack([a, ab, ca], 1), np.stack([b, bc, ab], 1), np.stack([c, ca, bc], 1), np.stack([ab, bc, ca], 1)])
        C = np.concatenate([np.stack([ca_, mab, mca], 1), np.stack([cb_, mbc, mab], 1), np.stack([cc_, mca, mbc], 1),
                            np.stack([mab, mbc, mca], 1)])
        tag = np.tile(tag, 4)
    return V, T, C, attrs, tag


def wedges(T, C, pid=None):
    """the flat side of the sheet as its own mesh: one point per (vertex, pattern position, panel)"""
    q = np.round(C.reshape(-1, C.shape[-1]) * 1e4).astype(np.int64)
    p = np.zeros(len(q), np.int64) if pid is None else np.repeat(pid, 3)
    key = np.column_stack([T.ravel(), p, q])
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return C.reshape(-1, C.shape[-1])[first].copy(), inv.reshape(-1, 3), T.ravel()[first]


def _loop(V, T, seam=None, crease=140, hold=None):
    """one Loop step. seam: mask of edges that are sewn. There the surface stays smooth, but along the surface
    the points follow the seam line itself, so a seam does not wander sideways."""
    n = len(V)
    u, te, cnt, opp = _edges(T)
    m = len(u)
    inner = cnt == 2
    S = np.zeros((m, V.shape[1]))
    np.add.at(S, te.T.ravel(), V[opp])
    mid = 0.5 * (V[u[:, 0]] + V[u[:, 1]])
    E = mid.copy()
    E[inner] = 0.375 * (V[u[inner, 0]] + V[u[inner, 1]]) + 0.125 * S[inner]
    A = coo_matrix((np.ones(2 * m), (np.r_[u[:, 0], u[:, 1]], np.r_[u[:, 1], u[:, 0]])), (n, n)).tocsr()
    deg = np.asarray(A.sum(1)).ravel()
    beta = np.where(deg == 3, 3 / 16, 3 / (8 * np.maximum(deg, 1)))
    Vn = V * (1 - deg * beta)[:, None] + (A @ V) * beta[:, None]

    def along(e):
        """curve rule on a set of edges, and which vertices are plain curve points / corners"""
        B = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
        c = np.asarray(B.sum(1)).ravel()
        out = 0.75 * V + 0.125 * (B @ V)
        two = np.nonzero(c == 2)[0]
        nb = B[two].indices.reshape(-1, 2)
        a, b = V[nb[:, 0]] - V[two], V[nb[:, 1]] - V[two]
        cs = (a * b).sum(1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-12)
        keep = (c > 0) & (c != 2)
        keep[two[np.degrees(np.arccos(np.clip(cs, -1, 1))) < crease]] = True
        out[keep] = V[keep]
        return out, c > 0, keep
    bnd = ~inner & (cnt == 1)
    Vb, on, sharp = along(u[bnd])
    if hold is not None:                                    # corners are decided on the pattern, not on the draped cloth
        c = np.bincount(u[bnd].ravel(), minlength=n)
        B = coo_matrix((np.ones(2 * int(bnd.sum())), (np.r_[u[bnd, 0], u[bnd, 1]], np.r_[u[bnd, 1], u[bnd, 0]])), (n, n)).tocsr()
        q = on & (c == 2)
        Vb[q] = (0.75 * V + 0.125 * (B @ V))[q]
        Vb[hold & on] = V[hold & on]
    if seam is not None and seam.any():
        N = vnormal(V, T)
        Vs, ons, _ = along(u[seam])
        if hold is not None:
            Vs[hold] = V[hold]
        s = ons & ~on
        d = Vs[s] - Vn[s]
        Vn[s] += d - N[s] * (d * N[s]).sum(1)[:, None]
        ne = N[u[seam, 0]] + N[u[seam, 1]]; ne /= np.linalg.norm(ne, axis=1)[:, None] + 1e-12
        d = mid[seam] - E[seam]
        E[seam] += d - ne * (d * ne).sum(1)[:, None]
    Vn[on] = Vb[on]
    a, b, c = T.T
    bc, ca, ab = (te + n).T
    T2 = np.vstack([np.stack([a, ab, ca], 1), np.stack([b, bc, ab], 1), np.stack([c, ca, bc], 1), np.stack([ab, bc, ca], 1)])
    return np.vstack([Vn, E]), T2, sharp


def refine(V, T, C, pid, k=2):
    """Loop subdivision of a sewn garment. The pattern coordinates go through the very same rules as the cloth,
    so a check stays straight and a seam stays where the pattern has it."""
    tag = np.arange(len(T))
    W, Tw, own = wedges(T, C, pid)
    for _ in range(k):
        u, te, cnt, _ = _edges(T)
        # sewn edge: the two sides are different wedges
        uw, tw, cw, _ = _edges(Tw)
        open_w = cw[tw] == 1                                   # per triangle side: open in the flat mesh
        seam = np.zeros(len(u), bool)
        seam[te[open_w]] = True
        seam &= cnt == 2
        W2, Tw2, sharp = _loop(W, Tw)
        hold = np.zeros(len(V), bool); hold[own[sharp]] = True      # pattern corners stay put in the flat and on the coat
        V, T = _loop(V, T, seam, hold=hold)[:2]
        W, Tw = W2, Tw2
        own = np.zeros(len(W), int); own[Tw.ravel()] = T.ravel()
        tag = np.tile(tag, 4)
    return V, T, W[Tw], tag


def tidy_sheet(V, T, C, pid, it=6, lam=0.5, only=None, rim=0.5):
    """take the jitter out of a simulated sheet (Taubin) without sliding the cloth along itself:
    weights from the flat pattern, and seam points only move along their seam or straight out.
    only: mask of points that may move; many rounds iron out every wave shorter than about 4 mesh steps"""
    n = len(V)
    e1, e2, e3 = C[:, 2] - C[:, 1], C[:, 0] - C[:, 2], C[:, 1] - C[:, 0]
    cr = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) + 1e-9
    ct = np.stack([-(e2 * e3).sum(1), -(e3 * e1).sum(1), -(e1 * e2).sum(1)], 1) / cr[:, None]
    ct = np.clip(ct, 0.03, 8.0)
    e = np.vstack([T[:, [1, 2]], T[:, [2, 0]], T[:, [0, 1]]]); w = ct.T.ravel()
    A = coo_matrix((np.r_[w, w], (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
    g = np.asarray(A.sum(1)).ravel()[:, None]
    W, Tw, own = wedges(T, C, pid)
    u, te, cnt, _ = _edges(T)
    uw, tw, cw, _ = _edges(Tw)
    seam = np.zeros(len(u), bool); seam[te[cw[tw] == 1]] = True; seam &= cnt == 2
    es = u[seam]
    l = 1 / (np.linalg.norm(V[es[:, 0]] - V[es[:, 1]], axis=1) + 1e-9)
    B = coo_matrix((np.r_[l, l], (np.r_[es[:, 0], es[:, 1]], np.r_[es[:, 1], es[:, 0]])), (n, n)).tocsr()
    c = np.asarray((B > 0).sum(1)).ravel()
    gb = np.maximum(np.asarray(B.sum(1)).ravel(), 1e-12)[:, None]
    bnd = np.zeros(n, bool); bnd[u[cnt == 1].ravel()] = True
    eb = u[cnt == 1]
    D = coo_matrix((np.ones(2 * len(eb)), (np.r_[eb[:, 0], eb[:, 1]], np.r_[eb[:, 1], eb[:, 0]])), (n, n)).tocsr()
    db = np.asarray(D.sum(1)).ravel()
    # corners of the outline do not move
    two = np.nonzero(bnd & (db == 2))[0]
    nb = D[two].indices.reshape(-1, 2)
    a, b = V[nb[:, 0]] - V[two], V[nb[:, 1]] - V[two]
    cs = (a * b).sum(1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-12)
    fix = bnd & (db != 2); fix[two[cs > np.cos(np.radians(140))]] = True
    V = V.copy()
    sv = (c > 0) & ~bnd
    for _ in range(it):
        for s in (lam, -1.02 * lam):
            L = (A @ V) / g - V
            N = vnormal(V, T)
            S = np.where((c == 2)[:, None], (B @ V) / gb - V, 0.0)
            nn = N[sv]
            L[sv] = nn * (L[sv] * nn).sum(1)[:, None] + S[sv] - nn * (S[sv] * nn).sum(1)[:, None]
            L[bnd] = rim * ((D @ V)[bnd] / np.maximum(db[bnd], 1)[:, None] - V[bnd])     # an open edge is smoothed along itself
            L[fix] = 0
            if only is not None:
                L[~only] = 0
            V = V + s * L
    return V


def vnormal(V, T):
    f = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    n = np.zeros_like(V)
    for a in range(3):
        np.add.at(n, T[:, a], f)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-15)


def edge_distance(V, T):
    """distance of every vertex to the nearest open edge of the sheet"""
    be = boundary_edges(T)
    if not len(be):
        return np.full(len(V), 1e9)
    p = np.vstack([V[be[:, 0]] * (1 - t) + V[be[:, 1]] * t for t in (0, 0.25, 0.5, 0.75)])
    return cKDTree(p).query(V)[0]


def boundary_loops(T):
    """open edges as directed vertex loops (direction as in the triangles)"""
    e = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    n = int(T.max()) + 1
    k = e[:, 0].astype(np.int64) * n + e[:, 1]
    kr = e[:, 1].astype(np.int64) * n + e[:, 0]
    b = e[~np.isin(k, kr)]
    nxt = {}
    for a, c in b:
        nxt.setdefault(int(a), []).append(int(c))
    loops = []
    while nxt:
        a = next(iter(nxt))
        loop = [a]
        while True:
            c = nxt[loop[-1]].pop()
            if not nxt[loop[-1]]:
                del nxt[loop[-1]]
            if c == loop[0] or c not in nxt:
                break
            loop.append(c)
        loops.append(np.array(loop))
    return loops


def shell(V, T, C, thick, seg=6, N=None, soft=None):
    """cloth `thick` cm thick (scalar or per vertex): outer face, inner face and a half-round edge.
    Returns outer V, inner V, rim (V, quads, per-corner cm coords, owner triangle) and normals."""
    N = vnormal(V, T) if N is None else N
    half = np.broadcast_to(np.asarray(thick, float) / 2, len(V))
    O, I = V + N * half[:, None], V - N * half[:, None]
    # per-corner coordinate of a boundary edge, looked up from its triangle
    e = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    ca = np.concatenate([C[:, 0], C[:, 1], C[:, 2]]); cb = np.concatenate([C[:, 1], C[:, 2], C[:, 0]])
    own = np.tile(np.arange(len(T)), 3)
    n = len(V)
    key = {int(k): i for i, k in enumerate(e[:, 0].astype(np.int64) * n + e[:, 1])}
    RV, RF, RC, RO, off = [], [], [], [], 0
    ph = np.linspace(0, np.pi, seg + 1)
    for lp in boundary_loops(T):
        p = V[lp]
        q, r = np.roll(p, -1, 0), np.roll(p, 1, 0)
        tg = q - r
        tg /= np.linalg.norm(tg, axis=1)[:, None] + 1e-12
        nn = N[lp]
        out = np.cross(tg, nn)                     # away from the cloth, in its plane
        out /= np.linalg.norm(out, axis=1)[:, None] + 1e-12
        for _ in range(2):
            out = 0.5 * out + 0.25 * (np.roll(out, 1, 0) + np.roll(out, -1, 0))
        out /= np.linalg.norm(out, axis=1)[:, None] + 1e-12
        h = half[lp][:, None]
        m = len(lp)
        ring = np.stack([p + nn * h * np.cos(f) + out * h * np.sin(f) for f in ph], 1)     # m,seg+1,3
        RV.append(ring.reshape(-1, 3))
        a = np.arange(m); b = (a + 1) % m
        ei = np.array([key[int(x) * n + int(y)] for x, y in zip(lp, lp[b])])
        for j in range(seg):
            RF.append(off + np.stack([a * (seg + 1) + j, a * (seg + 1) + j + 1, b * (seg + 1) + j + 1, b * (seg + 1) + j], 1))
            RC.append(np.stack([ca[ei], ca[ei], cb[ei], cb[ei]], 1))
            RO.append(own[ei])
        off += m * (seg + 1)
    rim = (np.vstack(RV), np.vstack(RF), np.concatenate(RC), np.concatenate(RO)) if RV else None
    return O, I, rim, N


def smooth_verts(V, T, it=5, lam=0.5, fixed=None, w=None):
    n = len(V)
    e = np.vstack([T[:, [1, 2]], T[:, [2, 0]], T[:, [0, 1]]])
    A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
    A.data[:] = 1
    deg = np.asarray(A.sum(1)).ravel()
    bnd = np.unique(boundary_edges(T))
    V = V.copy()
    lam = np.full(n, lam) if w is None else lam * w
    lam[bnd] = 0
    if fixed is not None:
        lam[fixed] = 0
    for _ in range(it):
        for l in (lam, -1.02 * lam):          # Taubin: takes out jitter, keeps volume
            V = V + l[:, None] * ((A @ V) / deg[:, None] - V)
    return V


class Surface:
    """Look up the draped 3D position of a flat pattern point."""

    def __init__(self, V, T, uvc, pid, names, N=None):
        self.V, self.T, self.names = V, T, names
        self.N = vnormal(V, T) if N is None else N
        self.idx, self.tree, self.uv = {}, {}, {}
        for k, n in enumerate(names):
            s = np.nonzero(pid == k)[0]
            if len(s):
                self.idx[n] = s
                self.uv[n] = uvc[s]
                self.tree[n] = cKDTree(uvc[s].mean(1))

    def __call__(self, panel, pts, off=0.0, clamp=True):
        pts = np.atleast_2d(np.asarray(pts, float))
        s, uv, tr = self.idx[panel], self.uv[panel], self.tree[panel]
        _, j = tr.query(pts, k=min(12, len(s)))
        a, b, c = uv[j][:, :, 0], uv[j][:, :, 1], uv[j][:, :, 2]
        d = (b[..., 0] - a[..., 0]) * (c[..., 1] - a[..., 1]) - (c[..., 0] - a[..., 0]) * (b[..., 1] - a[..., 1])
        px, py = pts[:, None, 0], pts[:, None, 1]
        u = ((px - a[..., 0]) * (c[..., 1] - a[..., 1]) - (c[..., 0] - a[..., 0]) * (py - a[..., 1])) / d
        v = ((b[..., 0] - a[..., 0]) * (py - a[..., 1]) - (px - a[..., 0]) * (b[..., 1] - a[..., 1])) / d
        w = 1 - u - v
        bad = np.maximum(0, -np.minimum(np.minimum(u, v), w))
        k = bad.argmin(1)
        r = np.arange(len(pts))
        W = np.stack([w[r, k], u[r, k], v[r, k]], 1)
        if clamp:
            W = np.clip(W, 0, None); W /= W.sum(1)[:, None]
        t = self.T[s[j[r, k]]]
        P = (self.V[t] * W[..., None]).sum(1)
        N = (self.N[t] * W[..., None]).sum(1)
        N /= np.linalg.norm(N, axis=1)[:, None] + 1e-12
        return P + N * np.reshape(off, (-1, 1)), N

    def frame(self, panel, pt, d=0.4):
        """origin, right, up, outward at a pattern point"""
        P, N = self(panel, [pt, [pt[0] + d, pt[1]], [pt[0] - d, pt[1]], [pt[0], pt[1] + d], [pt[0], pt[1] - d]])
        x = P[1] - P[2]; n = N.mean(0); n /= np.linalg.norm(n)
        x -= n * (x @ n); x /= np.linalg.norm(x)
        return P[0], x, np.cross(n, x), n


def solidify(V, T, C, thick, seg=6, N=None, inner=None):
    """One welded solid: outer face, inner face (optionally only the triangles in the mask `inner`)
    and a half-round edge. Returns verts, tris, per-corner cm, part (0 outer, 1 inner, 2 edge) and
    the source triangle of every face."""
    O, I, rim, N = shell(V, T, C, thick, seg, N)
    n = len(V)
    parts = [T], [C], [np.zeros(len(T), int)], [np.arange(len(T))]
    s = np.arange(len(T)) if inner is None else np.nonzero(inner)[0]
    parts[0].append(T[s][:, ::-1] + n); parts[1].append(C[s][:, ::-1]); parts[2].append(np.ones(len(s), int)); parts[3].append(s)
    VV = [O, I]
    if rim is not None:
        RV, RF, RC, RO = rim
        _, a = cKDTree(O).query(RV[::seg + 1])
        _, b = cKDTree(I).query(RV[seg::seg + 1])
        idx = 2 * n + np.arange(len(RV))
        idx[::seg + 1] = a
        idx[seg::seg + 1] = b + n
        q = idx[RF]
        parts[0].append(np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]))
        parts[1].append(np.concatenate([RC[:, [0, 1, 2]], RC[:, [0, 2, 3]]]))
        parts[2].append(np.full(2 * len(q), 2)); parts[3].append(np.tile(RO, 2))
        VV.append(RV)
    return np.vstack(VV), np.vstack(parts[0]), np.concatenate(parts[1]), np.concatenate(parts[2]), np.concatenate(parts[3]), N
