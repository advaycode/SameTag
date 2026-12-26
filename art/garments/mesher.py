"""Pattern panels -> triangle meshes, sewn along named edges.

A Panel is a flat 2D shape in centimetres (x = weft, y = warp/grain) whose outline is a
closed run of named edges. Edges that are sewn together get the same number of samples, so
a seam is a one-to-one list of vertex pairs. The pairs are then welded into one mesh, while
every triangle keeps its own flat (rest) coordinates from the panel it was cut from. That is
what lets the cloth solver know the true cut size of each piece.
"""
from __future__ import annotations

import numpy as np
from scipy.spatial import Delaunay, cKDTree
from matplotlib.path import Path


# ---------------------------------------------------------------- curves
def line(a, b, n=2):
    t = np.linspace(0, 1, n)[:, None]
    return np.asarray(a, float) * (1 - t) + np.asarray(b, float) * t


def bez(p0, p1, p2, p3, n=60):
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2, p3 = (np.asarray(p, float) for p in (p0, p1, p2, p3))
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3


def join(*parts):
    out = [np.asarray(parts[0], float)]
    for p in parts[1:]:
        p = np.asarray(p, float)
        out.append(p[1:] if np.allclose(out[-1][-1], p[0], atol=1e-6) else p)
    return np.vstack(out)


def arclen(c):
    d = np.linalg.norm(np.diff(c, axis=0), axis=1)
    return np.concatenate([[0], np.cumsum(d)])


def length(c):
    return float(arclen(np.asarray(c, float))[-1])


def resample(c, n):
    """n segments (n+1 points) equally spaced along the curve."""
    c = np.asarray(c, float)
    s = arclen(c)
    t = np.linspace(0, s[-1], n + 1)
    return np.stack([np.interp(t, s, c[:, k]) for k in range(c.shape[1])], 1)


def spline(pts, n=80):
    """Smooth curve through points (Catmull-Rom, centripetal enough for pattern work)."""
    from scipy.interpolate import CubicSpline

    pts = np.asarray(pts, float)
    s = arclen(pts)
    cs = CubicSpline(s, pts, axis=0, bc_type="natural")
    return cs(np.linspace(0, s[-1], n))


# ---------------------------------------------------------------- panels
class Panel:
    def __init__(self, name, edges, lines=None, h_scale=1.0):
        """edges: list of (edge_name, polyline) walking once around the outline.
        lines: {name: polyline} interior lines whose samples must be mesh vertices."""
        self.name = name
        self.edges = [(n, np.asarray(c, float)) for n, c in edges]
        self.lines = {k: np.asarray(v, float) for k, v in (lines or {}).items()}
        self.h_scale = h_scale

    def edge(self, name):
        return dict(self.edges)[name]

    def outline(self):
        return join(*[c for _, c in self.edges])

    def mesh(self, h, counts, rng, seed_pts=None, smooth=12):
        h = h * self.h_scale
        bpts, eidx = [], {}
        k = 0
        for name, c in self.edges:
            n = counts.get((self.name, name)) or max(1, int(round(length(c) / h)))
            r = resample(c, n)
            eidx[name] = list(range(k, k + n + 1))
            bpts.append(r[:-1])
            k += n
        nb = k
        for name in eidx:
            eidx[name] = [i % nb for i in eidx[name]]
        b = np.vstack(bpts)
        poly = Path(np.vstack([b, b[:1]]))

        lpts, lidx = [], {}
        kk = nb
        tree_b = cKDTree(b)
        for name, c in self.lines.items():
            n = max(1, int(round(length(c) / h)))
            r = resample(c, n)
            ids = []
            for p in r:
                d, j = tree_b.query(p)
                if d < 0.35 * h:
                    ids.append(int(j))
                else:
                    lpts.append(p)
                    ids.append(kk)
                    kk += 1
            lidx[name] = ids
        fixed = np.vstack([b, np.array(lpts)]) if lpts else b
        nf = len(fixed)

        lo, hi = b.min(0), b.max(0)
        dy = h * np.sqrt(3) / 2
        ys = np.arange(lo[1] + dy * 0.5, hi[1], dy)
        pts = []
        for i, y in enumerate(ys):
            xs = np.arange(lo[0] + (0.25 + 0.5 * (i % 2)) * h, hi[0], h)
            pts.append(np.stack([xs, np.full_like(xs, y)], 1))
        p = np.vstack(pts)
        p += rng.uniform(-0.12, 0.12, p.shape) * h
        dense = resample(np.vstack([b, b[:1]]), nb * 4)
        inside = poly.contains_points(p)
        db, _ = cKDTree(dense).query(p)
        keep = inside & (db > 0.62 * h)
        if len(lpts):
            dl, _ = cKDTree(np.array(lpts)).query(p)
            keep &= dl > 0.62 * h
        p = p[keep]
        allp = np.vstack([fixed, p])

        def tri(q):
            t = Delaunay(q).simplices
            c = q[t].mean(1)
            ok = poly.contains_points(c)
            a = q[t]
            ar = 0.5 * ((a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1])
                        - (a[:, 2, 0] - a[:, 0, 0]) * (a[:, 1, 1] - a[:, 0, 1]))
            ok &= np.abs(ar) > 1e-4 * h * h
            t = t[ok]
            ar = ar[ok]
            t[ar < 0] = t[ar < 0][:, ::-1]
            return t

        t = tri(allp)
        for it in range(smooth):
            nbr = np.zeros_like(allp)
            cnt = np.zeros(len(allp))
            for a_, b_ in ((0, 1), (1, 2), (2, 0)):
                np.add.at(nbr, t[:, a_], allp[t[:, b_]])
                np.add.at(nbr, t[:, b_], allp[t[:, a_]])
                np.add.at(cnt, t[:, a_], 1)
                np.add.at(cnt, t[:, b_], 1)
            new = nbr / np.maximum(cnt, 1)[:, None]
            allp[nf:] = 0.5 * allp[nf:] + 0.5 * new[nf:]
            if it % 4 == 3:
                t = tri(allp)
        t = tri(allp)
        used = np.zeros(len(allp), bool)
        used[t.ravel()] = True
        if not used.all():
            # drop orphan vertices (never boundary ones in practice)
            remap = np.cumsum(used) - 1
            allp = allp[used]
            t = remap[t]
            eidx = {k: [int(remap[i]) for i in v] for k, v in eidx.items()}
            lidx = {k: [int(remap[i]) for i in v if used[i]] for k, v in lidx.items()}
        return dict(uv=allp, tris=t, edges=eidx, lines=lidx, outline=b)


class Garment:
    """Panels + seams. seam = ((panel, edge), (panel, edge), flip)."""

    def __init__(self, name):
        self.name = name
        self.panels: dict[str, Panel] = {}
        self.seams = []

    def add(self, p: Panel):
        self.panels[p.name] = p
        return p

    def sew(self, a, b, flip=False):
        self.seams.append((a, b, flip))

    def build(self, h, seed=1, smooth=12):
        rng = np.random.default_rng(seed)
        # equal sample counts along sewn edges (transitively)
        parent = {}

        def find(k):
            parent.setdefault(k, k)
            while parent[k] != k:
                parent[k] = parent[parent[k]]
                k = parent[k]
            return k

        for a, b, _ in self.seams:
            parent[find(a)] = find(b)
        groups = {}
        for a, b, _ in self.seams:
            for k in (a, b):
                groups.setdefault(find(k), set()).add(k)
        counts = {}
        for ks in groups.values():
            L = max(length(self.panels[p].edge(e)) for p, e in ks)
            hs = min(self.panels[p].h_scale for p, e in ks)
            n = max(1, int(round(L / (h * hs))))
            for k in ks:
                counts[k] = n
        meshes, off, start = {}, 0, {}
        for name, p in self.panels.items():
            m = p.mesh(h, counts, rng, smooth=smooth)
            meshes[name] = m
            start[name] = off
            off += len(m["uv"])
        n_all = off
        weld = np.arange(n_all)

        def wf(i):
            while weld[i] != i:
                weld[i] = weld[weld[i]]
                i = weld[i]
            return i

        pairs = []
        for (pa, ea), (pb, eb), flip in self.seams:
            ia = [start[pa] + i for i in meshes[pa]["edges"][ea]]
            ib = [start[pb] + i for i in meshes[pb]["edges"][eb]]
            if flip:
                ib = ib[::-1]
            assert len(ia) == len(ib), (pa, ea, len(ia), pb, eb, len(ib))
            for i, j in zip(ia, ib):
                ri, rj = wf(i), wf(j)
                if ri != rj:
                    weld[max(ri, rj)] = min(ri, rj)
                pairs.append((i, j))
        root = np.array([wf(i) for i in range(n_all)])
        uniq, inv = np.unique(root, return_inverse=True)
        tris, uv3, pid, uvv, ptri = [], [], [], [], []
        for k, (name, m) in enumerate(meshes.items()):
            t = m["tris"]
            tris.append(inv[start[name] + t])
            ptri.append(start[name] + t)
            uv3.append(m["uv"][t])
            pid.append(np.full(len(t), k))
            uvv.append(m["uv"])
        res = dict(
            names=list(self.panels),
            n=len(uniq),
            tris=np.vstack(tris).astype(np.int32),        # welded
            ptris=np.vstack(ptri).astype(np.int32),       # per-panel (unwelded) corner ids
            rest=np.vstack(uv3),                          # T,3,2 flat coordinates, cm
            pid=np.concatenate(pid).astype(np.int32),
            puv=np.vstack(uvv),                           # unwelded verts, cm
            inv=inv.astype(np.int32),                     # unwelded -> welded
            start=start,
            meshes=meshes,
            pairs=np.array(pairs, np.int32).reshape(-1, 2),
        )
        return res


def vid(res, panel, i):
    """welded vertex ids of panel-local vertex ids"""
    return res["inv"][res["start"][panel] + np.asarray(i)]


def edge_ids(res, panel, edge):
    return vid(res, panel, res["meshes"][panel]["edges"][edge])


def panel_ids(res, panel):
    n = len(res["meshes"][panel]["uv"])
    return res["inv"][res["start"][panel]: res["start"][panel] + n]
