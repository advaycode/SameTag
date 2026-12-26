"""Quilted coats: the pattern, the start shape and how they are hung.

Centimetres. x = image right, y = away from the camera, z = up, z = 0 at the collar base, centre back.
"""
from __future__ import annotations

import os
import sys
import time

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(1, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "garments"))
from cloth import Sim  # noqa: E402
from forms import Torso, cap_curve, mirror, smooth, solve_bicep, tube_sleeve  # noqa: E402
from quilt import LINING, SHELL, SINGLE, Piece, Quilt, bez, join, length, line, resample, spline  # noqa: E402


# ------------------------------------------------------------------ small helpers
def noise2(uv, sx, sy, seed, n=28):
    """smooth random field, about -1..1, feature size sx by sy cm"""
    r = np.random.default_rng(seed)
    a = r.normal(0, 1.0, (n, 2)) * [2.0 / sx, 2.0 / sy]
    ph = r.uniform(0, 2 * np.pi, n)
    return np.sin(uv @ a.T + ph).sum(1) / np.sqrt(n / 2)


def trims_unit(v):
    return v / (np.linalg.norm(v) + 1e-12)


def shoulder_fn(nb, sn, sp):
    def f(x):
        x = np.abs(np.asarray(x, float))
        k = (sp[1] - sn) / (sp[0] - nb)
        return np.where(x < nb, sn, sn + (x - nb) * k)
    return f


def vnorm(V, T):
    f = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    n = np.stack([np.bincount(T.ravel(), np.repeat(f[:, a], 3), minlength=len(V)) for a in range(3)], 1)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-15)


def cut_line(outline_x, y, lo=None):
    return line([outline_x[0], y], [outline_x[1], y])


def x_on(curve, y):
    """x where a polyline crosses the height y (first crossing)"""
    c = np.asarray(curve)
    for a, b in zip(c[:-1], c[1:]):
        if (a[1] - y) * (b[1] - y) <= 0 and a[1] != b[1]:
            return float(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]))
    return None


def cut_out(name, c, poly):
    """the parts of a stitch line that lie outside a closed shape"""
    from matplotlib.path import Path
    r = resample(c, 600)
    out = ~Path(poly).contains_points(r)
    if out.all():
        return [(name, c)]
    e = np.flatnonzero(np.diff(np.concatenate([[0], out.astype(int), [0]])))
    segs = [r[a:b] for a, b in zip(e[::2], e[1::2])]
    return [(name + "abc"[i], g) for i, g in enumerate(g for g in segs if length(g) > 1.0)]


def form_sdf(rows, h=0.8, pad=4.0):
    """distance field of a soft form inside the coat. rows: z, half width, front depth, back depth, centre y (cm)"""
    S = np.array(sorted(rows), float)
    lo = np.array([-S[:, 1].max() - pad, -(S[:, 2] - S[:, 4]).max() - pad, S[0, 0] - pad])
    hi = np.array([S[:, 1].max() + pad, (S[:, 3] + S[:, 4]).max() + pad, S[-1, 0] + pad])
    n = np.ceil((hi - lo) / h).astype(int) + 1
    x, y, z = np.meshgrid(*[lo[k] + h * np.arange(n[k]) for k in range(3)], indexing="ij")
    zc = np.clip(z, S[0, 0], S[-1, 0])
    a, f, b, c = (np.interp(zc, S[:, 0], S[:, k]) for k in (1, 2, 3, 4))
    yy = y - c
    d = np.where(yy < 0, f, b)
    e = 2.4
    F = (np.abs(x / a) ** e + np.abs(yy / d) ** e) ** (1 / e)
    r = np.hypot(x, yy)
    side = r - r / np.maximum(F, 1e-6)                             # distance along the ray from the axis
    side = np.where(F < 1e-3, -np.minimum(a, d), side)
    over = np.maximum(z - S[-1, 0], S[0, 0] - z)
    phi = np.where(over > 0, np.hypot(np.maximum(side, 0), over), np.maximum(side, over))
    return phi, lo, h


def body_and_legs(rows, h=0.6):
    """the tailor's dummy, carried on downwards by a soft form so that a long coat keeps its round skirt"""
    from scipy.ndimage import map_coordinates
    import dummy
    a, la, ha = dummy.body_sdf()
    b, lb, hb = form_sdf(rows, h=0.8, pad=9.0)
    lo = np.array([-34.0, -21.0, min(r[0] for r in rows) - 5.0])
    n = np.ceil((np.array([34.0, 21.0, 14.0]) - lo) / h).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[k] + h * np.arange(n[k]) for k in range(3)], indexing="ij"))

    def at(f, l, q):
        u = np.stack([(g[k] - l[k]) / q for k in range(3)])
        c = np.stack([np.clip(u[k], 0, f.shape[k] - 1) for k in range(3)])
        return map_coordinates(f, c, order=1) + np.sqrt((((u - c) * q) ** 2).sum(0))          # outside its box: further away
    return np.minimum(at(a, la, ha), at(b, lb, hb)), lo, h


class Coat:
    """Pattern plus everything needed to hang it."""

    def __init__(self, name, **k):
        d = dict(W=49.0, L=62.0, S=60.0, nb=7.6, sn=1.8, shw=18.8, shdrop=2.6, arm_drop=19.5, cap=10.5, hem_w=11.8, flare=0.6,
                 fd=6.6, zx=1.45, band=0.9, front_drop=1.8, open_=9.0, TH=6.4, TH_s=6.2, vs=0.90, vf=0.94, ls=0.96, hem_s=0.92, eu=1.10, ev=1.08, eu_s=1.15, ev_s=1.08,
                 depth=8.6, hood=True, hood_h=26.0, hood_flare=1.5, hood_at=(((12.6, 3.0), 4.4, 6.0), ((16.4, 0.0), 3.8, 6.0)), hood_r=6.0, cuff=3.4, cuff_s=0.66, ribs=30, hook_stem=2.6, seed=1, collar_h=0.0, pockets=((10.8, -35.0), (15.4, -47.5), 1.7),
                 p0=32.0, t0=3.0, t0_s=2.5, bend=1.2e-6, arm_deg=25.0, pull=11.0, hanger=16.0, mass=0.105, top_line=3.2, lines=None, rise=2.4, stuff=0.5, stuff_s=4.0, compress=0.1, stiff0=10.0, slow=1.0, wave=None, on="hanger", worn_depth=14.2, lift=1.4, arm_final=((27.2, 1.2, -35.2), (30.0, -4.6, -57.0)), arm_rad=(5.0, 4.3, 3.6), legs=None, plain=False, collar_zip=True, collar_lines=1, collar_lean=-0.12, neck_form=(5.7, 5.6, 4.6), collar_in=0.4, collar_back=0.6, collar_s=0.95, body_fill=1.0, deep=7.0,
                 form=[(2.5, 4.6, 4.6, 3.6, 0), (-1.5, 6.4, 5.2, 4.0, 0), (-5.5, 14.0, 5.8, 4.4, 0), (-12, 17.4, 6.3, 4.8, 0),
                       (-23, 19.6, 6.6, 5.0, 0), (-45, 20.2, 6.6, 5.2, 0), (-64, 20.6, 6.2, 5.0, 0)])
        d.update(k)
        self.name = name
        self.__dict__.update(d)
        self.pattern()

    # -------------------------------------------------------------- the pattern
    def pattern(self):
        g = Quilt(self.name)
        hw = self.W / 2
        nb, sn, zx, L, fd = self.nb, self.sn, self.zx, self.L, self.fd
        sp = np.array([self.shw, -self.shdrop])
        ap = np.array([hw, sp[1] - self.arm_drop])
        arm = bez(ap, ap + [-3.6, 0.4], sp + [-1.2, -8.0], sp)
        up = lambda x: self.rise * (np.abs(x) / hw) ** 1.6
        self.up = up
        side = spline([[hw + self.flare, -L + up(hw)], [hw + 0.6 * self.flare, -L * 0.72], [hw + 0.1, ap[1] - 8], ap])
        neck = bez([nb, sn], [nb - 0.4, -2.6], [zx + 4.4, -fd], [zx, -fd])
        vs = self.vs
        body = dict(hem=self.hem_s, side=vs, sideR=vs, sideL=vs, arm=0.94, armR=0.94, armL=0.94, sh=0.98, shR=0.98, shL=0.98,
                    neck=0.95, front=self.vf)
        across = lambda a, b, y, n=24: np.stack([np.linspace(a, b, n), y + up(np.linspace(a, b, n))], 1)
        fd2 = self.front_drop
        fcross = lambda a, b, y, n=24: np.stack([np.linspace(a, b, n), y - fd2 + up(np.linspace(a, b, n)) * (self.rise + fd2) / self.rise], 1)
        he = fcross(zx, hw + self.flare, -L)
        he[-1] = side[0]
        fr = [("hem", he), ("side", side), ("arm", arm), ("sh", line(sp, [nb, sn])),
              ("neck", neck), ("front", line([zx, -fd], he[0]))]
        nbk = bez([nb, sn], [nb - 1.6, 0.35], [3.8, 0.0], [0, 0])
        # quilt lines, counted up from the hem
        wv = (lambda x, i: 0.0 * np.asarray(x)) if self.wave is None else \
            (lambda x, i: self.wave[0] * np.cos(2 * np.pi * np.asarray(x) / self.wave[1] + np.pi * (i % 2)))
        self.levels = [y for y in (self.lines if self.lines is not None else [] if self.plain else
                                   -L + self.TH * np.arange(1, 40)) if y < sp[1] - self.top_line]
        fl, bl = {}, {}
        for i, y in enumerate(self.levels):
            ys = y + self.rise
            xs = x_on(side, ys) if ys <= ap[1] else x_on(arm, ys)
            for _ in range(4):
                if self.wave is None or xs is None:
                    break
                yw = ys + float(wv(xs, i))
                xs = x_on(side, yw) if yw <= ap[1] else x_on(arm, yw)
            if xs is None or y - fd2 > -fd - 1.5:
                continue
            nw = 24 if self.wave is None else 90
            c = fcross(zx + self.band, xs, y, nw)
            c[-1, 1] = ys
            c[:, 1] += wv(c[:, 0], i)
            fl[f"q{i}"] = c
            c = across(-xs, xs, y, 2 * nw)
            c[[0, -1], 1] = ys
            c[:, 1] += wv(c[:, 0], i)
            bl[f"q{i}"] = c
        if self.band:
            x = zx + self.band
            yt = np.interp(x, neck[::-1, 0], neck[::-1, 1])
            yb = np.interp(x, he[:, 0], he[:, 1])
            fl = {"band": line([x, yb], [x, yt]), **fl}
        self.fr_lines = fl
        ex = dict(self.pocket_lines()) if self.pockets else {}
        if ex:                                                         # tubes stop at the pocket
            fl = {n: c for k, v in fl.items() for n, c in (cut_out(k, v, ex["pk"]) if k != "band" else [(k, v)])}
        body["band"] = self.vf
        body_k = dict(ease=(self.eu, self.ev), line_shrink=self.ls)
        g.add(Piece("frontR", fr, {**ex, **fl}, shrink={**body, **{k: 1.0 for k in ex}}, **body_k))
        g.add(Piece("frontL", [(k, mirror(c)) for k, c in fr[::-1]], {k: mirror(c) for k, c in {**ex, **fl}.items()},
                    shrink={**body, **{k: 1.0 for k in ex}}, **body_k))
        bh = across(-(hw + self.flare), hw + self.flare, -L, 48)
        bh[0], bh[-1] = side[0] * [-1, 1], side[0]
        g.add(Piece("back", [("hem", bh), ("sideR", side), ("armR", arm), ("shR", line(sp, [nb, sn])),
                             ("neck", join(nbk, mirror(nbk))), ("shL", line([-nb, sn], sp * [-1, 1])),
                             ("armL", mirror(arm)), ("sideL", mirror(side))], bl, shrink=body, **body_k))
        g.pieces["back"].flip = True              # drawn as seen through the front
        # ---- zip tape, one strip a side, joined below the slider
        yo = -fd - self.open_
        self.yo = yo
        vf = self.vf
        zk = dict(quilted=False, ease=(1.0, vf), k=(1.6, 2.0, 6.0), bend=60.0, mass=2.6, line_shrink=None)
        zr = [("hem", line([0, he[0, 1]], he[0])), ("out", line(he[0], [zx, -fd])), ("top", line([zx, -fd], [0, -fd])),
              ("cT", line([0, -fd], [0, yo])), ("cB", line([0, yo], [0, he[0, 1]]))]
        g.add(Piece("zipR", zr, shrink=dict(cT=vf, cB=vf), **zk))
        g.add(Piece("zipL", [(k, mirror(c)) for k, c in zr[::-1]], shrink=dict(cT=vf, cB=vf), **zk))
        for s in "RL":
            g.sew(("front" + s, "front"), ("zip" + s, "out"), True)
        g.sew(("zipR", "cB"), ("zipL", "cB"), True)
        # ---- sleeves
        A = length(arm)
        b = solve_bicep(A * 1.02, self.cap)
        reach = float(np.hypot(*sp))
        SL = self.S - reach
        self.SL, self.b = SL, b
        hm = self.hem_w
        capc = cap_curve(b, self.cap)
        und = bez([-b, -self.cap], [-b + 0.8, -self.cap - 10], [-hm - 1.4, -SL + 14], [-hm, -SL])
        sl = {}
        self.sl_levels = [] if self.plain else [y for y in -SL + self.TH_s * np.arange(1, 30) if y < -3.4]
        for i, y in enumerate(self.sl_levels):
            for _ in range(4):
                yw = y + (0.0 if self.wave is None else float(wv(x, i)) if _ else 0.0)
                x = x_on(und, yw) if yw <= -self.cap else x_on(capc, yw)
                if x is None or self.wave is None:
                    break
            if x is not None:
                xx = np.linspace(x, -x, 2 if self.wave is None else 120)
                sl[f"q{i}"] = np.stack([xx, y + wv(xx, i)], 1)
        ss = dict(underL=vs, underR=vs, capL=0.94, capR=0.94, hem=self.cuff_s)
        ck = dict(quilted=False, ease=(self.cuff_s, 1.0), k=(0.6, 1.5, 3.0), bend=26.0, mass=2.0, line_shrink=None)
        for s in "RL":
            g.add(Piece("sleeve" + s, [("capL", capc), ("underL", und), ("hem", line([-hm, -SL], [hm, -SL])),
                                       ("underR", mirror(und)), ("capR", mirror(capc))], sl,
                        ease=(self.eu_s, self.ev_s), line_shrink=self.ls, shrink=ss))
            g.sew(("sleeve" + s, "underL"), ("sleeve" + s, "underR"), True)
            if self.cuff:
                c = self.cuff
                g.add(Piece("cuff" + s, [("bot", line([-hm, -SL - c], [hm, -SL - c])), ("r", line([hm, -SL - c], [hm, -SL])),
                                         ("top", line([hm, -SL], [-hm, -SL])), ("l", line([-hm, -SL], [-hm, -SL - c]))],
                            shrink=dict(bot=self.cuff_s), **ck))
                g.sew(("sleeve" + s, "hem"), ("cuff" + s, "top"), True)
                g.sew(("cuff" + s, "r"), ("cuff" + s, "l"), True)
            g.sew(("front" + s, "side"), ("back", "side" + s))
            g.sew(("front" + s, "sh"), ("back", "sh" + s))
        g.sew(("frontR", "arm"), ("sleeveR", "capL"), True)
        g.sew(("back", "armR"), ("sleeveR", "capR"), False)
        g.sew(("frontL", "arm"), ("sleeveL", "capR"), True)
        g.sew(("back", "armL"), ("sleeveL", "capL"), False)
        # ---- hood or stand collar, in (round the neck, up) coordinates
        ln, lb = length(neck), length(nbk)
        TT = ln + lb
        self.TT, self.lb, self.ln = TT, lb, ln
        n_edges = [("nL", line([-TT, 0], [-lb, 0])), ("nB", line([-lb, 0], [lb, 0])), ("nR", line([lb, 0], [TT, 0]))]
        if self.hood:
            H, f = self.hood_h, self.hood_flare
            er = bez([TT, 0], [TT + 0.2, H * 0.3], [TT + f, H * 0.6], [TT + f, H])
            tR = bez([TT + f, H], [TT * 0.55, H + 1.0], [1.5, H - 1.0], [0, H - 9.0])
            ql = {}
            for i, v in enumerate(np.arange(1, 9) * self.TH):
                if v < H - 9.6:
                    x = np.interp(v, er[:, 1], er[:, 0])
                    ql[f"q{i}"] = line([-x, v], [x, v])
                elif v < H - 2.0:
                    x, xi = np.interp(v, er[:, 1], er[:, 0]), x_on(tR[::-1], v)
                    ql[f"q{i}"], ql[f"p{i}"] = line([xi, v], [x, v]), line([-xi, v], [-x, v])
            g.add(Piece("hood", n_edges + [("eR", er), ("tR", tR), ("tL", mirror(tR)), ("eL", mirror(er))], ql,
                        ease=(self.eu, self.ev), line_shrink=self.ls,
                        shrink=dict(nL=0.95, nB=0.95, nR=0.95, eR=0.93, eL=0.93, tR=0.95, tL=0.95)))
            g.sew(("hood", "tR"), ("hood", "tL"), True)
            top = "hood"
        else:
            H, tu = self.collar_h, self.collar_in
            er = line([TT, 0], [TT - tu, H])
            top_ = bez([TT - tu, H], [TT * 0.7, H + 0.2], [TT * 0.3, H + self.collar_back], [0, H + self.collar_back])
            nl = self.collar_lines
            g.add(Piece("collar", n_edges + [("eR", er), ("top", join(top_, mirror(top_))), ("eL", mirror(er))],
                        {f"q{i}": line([-TT + tu * v / H, v], [TT - tu * v / H, v]) for i, v in enumerate(H * np.arange(1, nl + 1) / (nl + 1))},
                        ease=(self.eu, self.ev), line_shrink=self.ls,
                        shrink=dict(nL=0.95, nB=0.95, nR=0.95, eR=0.94, eL=0.94, top=self.collar_s)))
            top = "collar"
            if self.collar_zip:
                h_ = length(er)
                zc = [("bot", line([0, 0], [zx, 0])), ("out", line([zx, 0], [zx, h_])), ("top", line([zx, h_], [0, h_])), ("cT", line([0, h_], [0, 0]))]
                g.add(Piece("zipcR", zc, shrink=dict(cT=0.94), **zk))
                g.add(Piece("zipcL", [(k, mirror(c)) for k, c in zc[::-1]], shrink=dict(cT=0.94), **zk))
                for s in "RL":
                    g.sew(("zip" + s, "top"), ("zipc" + s, "bot"), True)
                    g.sew(("collar", "e" + s), ("zipc" + s, "out"), False)
        g.pieces[top].flip = True
        self.topname = top
        g.sew((top, "nB"), ("back", "neck"), True)
        g.sew((top, "nR"), ("frontR", "neck"), False)
        g.sew((top, "nL"), ("frontL", "neck"), False)
        self.g, self.sp, self.ap, self.side, self.arm_c, self.neck_c, self.hw = g, sp, ap, side, arm, neck, hw

    def pocket_lines(self):
        """slanted welt: two long stitch lines close together, joined at the ends"""
        (x0, y0), (x1, y1), w = self.pockets
        a, b = np.array([x0, y0]), np.array([x1, y1])
        u = (b - a) / np.linalg.norm(b - a)
        n = np.array([-u[1], u[0]])
        p = [a + n * w / 2, b + n * w / 2, b - n * w / 2, a - n * w / 2]
        self.pk = dict(a=a, b=b, u=u, n=n, w=w)
        return {"pk": join(line(p[0], p[1]), line(p[1], p[2]), line(p[2], p[3]), line(p[3], p[0]))}

    # -------------------------------------------------------------- start shape
    def start(self, m):
        """positions of every piece roughly as it hangs; m is a Built mesh"""
        L, hw = self.L, self.hw
        D = self.depth
        dep = lambda z: np.interp(z, [-L, -L * 0.6, self.ap[1], -10, 5], [D * 0.95, D, D * 1.02, D * 0.95, D * 0.85])
        if self.on == "dummy":
            D = self.worn_depth
            dep = lambda z: np.interp(z, [-L, -L * 0.6, self.ap[1], -10, 5], [D, D, D * 1.02, D * 0.95, D * 0.7])
        hwf = lambda z: np.interp(z, [-L, -L * 0.72, self.ap[1] - 8, self.ap[1], 10],
                                  [hw + self.flare, hw + 0.6 * self.flare, hw + 0.1, hw, hw])
        tor = Torso(hwf, dep, shoulder_fn(self.nb, self.sn, self.sp), over=D * 0.95, zmin=-L - 6)
        self.tor = tor
        P = {}
        for n in ("frontR", "frontL", "zipR", "zipL", "back"):
            uv = m.meshes[n]["uv"]
            P[n] = tor(uv[:, 0], uv[:, 1], 1 if n == "back" else -1)
            if self.on == "dummy":
                P[n] = P[n] + [0, -0.8, self.lift]
        # draw the back of the neck into a round
        ri = m.meshes["back"]["edges"]["neck"]
        ruv = m.meshes["back"]["uv"][ri]
        s = ruv[:, 0] / self.nb
        ang = s * np.pi / 2 * 0.96
        ring = np.stack([self.nb * 0.9 * np.sin(ang), 0.4 + 4.6 * np.cos(ang), 0.0 + self.sn * 0.8 * np.abs(s) ** 2], 1)
        if self.on == "dummy":
            ring = np.stack([self.nb * 0.95 * np.sin(ang), -0.2 + 6.4 * np.cos(ang), self.lift + self.sn * 0.8 * np.abs(s) ** 2], 1)
        base, disp = P["back"][ri].copy(), ring - P["back"][ri]
        t = cKDTree(base)
        for n in ("back", "frontR", "frontL"):
            d, j = t.query(P[n], k=min(6, len(base)))
            w = 1 / (d + 1e-3) ** 2
            w /= w.sum(1)[:, None]
            P[n] = P[n] + (disp[j] * w[..., None]).sum(1) * np.exp(-(d[:, :1] / 8.0) ** 2)
        body, cnt = np.zeros((m.n, 3)), np.zeros(m.n)
        for n in ("frontR", "frontL", "back"):
            i = m.vid(n)
            np.add.at(body, i, P[n]); np.add.at(cnt, i, 1)
        body[cnt > 0] /= cnt[cnt > 0][:, None]
        self.ends = {}
        for s_, sg in (("R", 1), ("L", -1)):
            ms = m.meshes["sleeve" + s_]
            ap3 = {k: body[m.vid("sleeve" + s_, ms["edges"][k])] for k in ("capL", "capR")}
            top3, arm3 = ap3["capL"][0], ap3["capL"][-1]
            a = np.radians(self.arm_deg + (1.2 if sg > 0 else -0.8))
            ax = np.array([sg * np.sin(a), -0.03, -np.cos(a)]); ax /= np.linalg.norm(ax)
            P["sleeve" + s_] = tube_sleeve(ms["uv"], ms["edges"], s_, ap3, top3, arm3, ax, self.SL, self.hem_w * 0.55, 5.2, bend=2.0,
                                           depth_hem=3.8, head=2.0)
            if self.cuff:
                he = ms["edges"]["hem"]
                hu, hp = ms["uv"][he, 0], P["sleeve" + s_][he]
                cu = m.meshes["cuff" + s_]["uv"]
                q = np.stack([np.interp(cu[:, 0], hu, hp[:, k]) for k in range(3)], 1)
                c = hp.mean(0)
                P["cuff" + s_] = c + (q - c) * 0.9 + ax * (-self.SL - cu[:, 1])[:, None]
            self.ends[s_] = (top3, arm3, ax)
        P[self.topname] = self._top(m, body)
        if "zipcR" in m.meshes:
            for z, sg in (("R", 1), ("L", -1)):
                e = m.meshes["collar"]["edges"]["e" + z]
                q, v = P["collar"][e], m.meshes["collar"]["uv"][e, 1]
                o = np.argsort(v)
                uv = m.meshes["zipc" + z]["uv"]
                w = np.stack([np.interp(uv[:, 1] / uv[:, 1].max() * v.max(), v[o], q[o, k]) for k in range(3)], 1)
                P["zipc" + z] = w + np.stack([uv[:, 0] - sg * self.zx, 0 * uv[:, 0], 0 * uv[:, 0]], 1)
        self.P = P

        def fn(n, uv):
            t = m.meshes[n]["tris"]
            N = vnorm(P[n], t)
            return P[n], N * (-1 if self.g.pieces[n].flip else 1)
        return m.place(fn)

    def _top(self, m, body):
        """hood standing up round an imaginary head / stand collar"""
        ms = m.meshes[self.topname]
        uv = ms["uv"]
        ids = np.concatenate([ms["edges"]["nL"], ms["edges"]["nB"][1:], ms["edges"]["nR"][1:]])
        tau, N = uv[ids, 0], body[m.vid(self.topname, ids)]
        u, v = uv[:, 0], uv[:, 1]
        R0 = np.stack([np.interp(u * self.TT / np.maximum(self.TT, np.interp(v, [0, self.hood_h], [self.TT, self.TT + self.hood_flare])
                                                          if self.hood else self.TT), tau, N[:, k]) for k in range(3)], 1)
        if not self.hood:
            out = np.stack([np.sin(u / self.TT * np.pi * 0.95), -0.2 * np.ones_like(u), 0 * u], 1)
            return R0 + v[:, None] * np.array([0, 0, 0.98]) + out * (0.03 * v)[:, None] + np.array([0, self.collar_lean, 0]) * v[:, None]
        a, b = 9.6, 9.0
        th = np.linspace(0, np.pi / 2, 90)
        ex, ey = a * np.sin(th), b * np.cos(th)
        s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(ex), np.diff(ey)))])
        su = np.abs(u)
        hx = np.where(su < s[-1], np.interp(su, s, ex), a)
        hy = np.where(su < s[-1], np.interp(su, s, ey), -(su - s[-1]))
        H, v1 = self.hood_h, self.hood_h - 9.0
        c = np.clip((v - v1) / (H - v1), 0, 1)
        w = smooth(0, 9, v)[:, None]
        z = np.minimum(v, v1) + 8.0 * np.sin(c * np.pi / 2) - 1.0
        T = np.stack([np.sign(u) * hx * np.sqrt(np.clip(1 - c ** 2, 0, 1)), hy + 1.0, z], 1)
        S = R0 + np.array([0, 0, 1.0]) * v[:, None]
        return S * (1 - w) + T * w

    # -------------------------------------------------------------- filling
    def filling(self, m, seed=0):
        """firmness (Pa) and loft (m) at every vertex: uneven, and each tube a little different"""
        p0, t0 = np.zeros(m.n), np.full(m.n, self.t0 / 100)
        for q, n in enumerate(m.names):
            pc = self.g.pieces[n]
            if not pc.quilted:
                continue
            uv = m.meshes[n]["uv"]
            sd = self.seed * 100 + q * 7
            sl = n.startswith("sleeve")
            lof = self.t0_s if sl else self.t0
            lev = np.array(sorted(self.sl_levels if sl else (self.levels if not n.startswith(("hood", "collar")) else [])) or [0.0])
            tube = np.searchsorted(lev, uv[:, 1])
            r = np.random.default_rng(sd)
            per = r.normal(0, 0.07, len(lev) + 2)[tube]
            fp = np.clip(1 + 0.32 * noise2(uv, 7.0, 4.0, sd + 1) + 0.15 * noise2(uv, 2.6, 2.2, sd + 2), 0.35, 1.9)
            if n.startswith("front") and self.pockets:                 # the welt is only lightly padded
                from matplotlib.path import Path
                pk = self.pocket_lines()["pk"]
                lof = np.where(Path(pk if n.endswith("R") else pk * [-1, 1]).contains_points(uv), 1.1, lof)
            ft = np.clip(1 + per + 0.15 * noise2(uv, 6.0, 3.6, sd + 3) + 0.07 * noise2(uv, 2.4, 2.0, sd + 4), 0.55, 1.5)
            for l in (SHELL, LINING):
                i = m.vid(n, None, l)
                p0[i] = self.p0 * pc.fill * fp
                t0[i] = lof / 100 * ft
        return p0, t0

    def sim(self, m, X, threads, rad):
        nt = len(m.T)
        k = np.tile([2500.0, 3000.0, 200.0], (nt, 1)) * m.k
        s = Sim(m.T, m.rest / 100, X / 100, self.mass * m.mass, k, self.bend * m.bend, m.layer, m.stitched, m.mate, m.sep,
                rad / 100, compress=self.compress, threads=threads)
        s.threads_(m.thE, m.thL / 100, 1e-6)
        s.spans(m.spE, m.spL / 100)
        p0, t0 = self.filling(m)
        s.set_vertex("uv", m.vuv / 100)
        s.set_vertex("pc", m.vpc)
        s.set_vertex("ly", m.vly)
        s.set_vertex("p0", p0)
        s.set_vertex("t0", t0)
        cav = np.zeros(nt)
        for n in m.names:
            v = self.stuff_s if n.startswith(("sleeve", "cuff")) else (self.stuff if n.startswith(("front", "back", "zipR", "zipL")) else 0.0)
            cav[m.tri_of(n, LINING)] = -v
            cav[m.tri_of(n, SINGLE)] = v
        s.set_cavity(cav)
        if self.on == "dummy":
            import dummy
            skip = np.zeros(m.n, bool)
            for n in m.names:
                if n.startswith(("sleeve", "cuff")):
                    for l in ((SHELL, LINING) if self.g.pieces[n].quilted else (SINGLE,)):
                        skip[m.vid(n, None, l)] = True
            for n in ("frontR", "frontL", "back"):
                skip[m.vid(n)] = False
            phi, lo, h = body_and_legs(self.legs) if self.legs else dummy.body_sdf()
            s.add_sdf(phi / 100, lo / 100, h / 100, 0.35, skip=skip)
        elif self.form is not None:
            form = list(self.form) + ([] if self.hood else [(self.collar_h + 3.0, *self.neck_form, 0)])
            phi, lo, h = form_sdf(form)
            skip = np.zeros(m.n, bool)
            for n in m.names:
                if n.startswith(("sleeve", "cuff", "hood")):
                    for l in ((SHELL, LINING) if self.g.pieces[n].quilted else (SINGLE,)):
                        skip[m.vid(n, None, l)] = True
            for n in ("frontR", "frontL", "back"):                 # shared seams belong to the body
                skip[m.vid(n)] = False
            s.add_sdf(phi / 100, lo / 100, h / 100, 0.25, skip=skip)
        return s

    def hanger_caps(self):
        """two tapered arms under the shoulder seams"""
        k = (self.sp[1] - self.sn) / (self.sp[0] - self.nb)
        a, b = 2.0, self.hanger
        z = lambda x: self.sn + (x - self.nb) * k
        ra, rb = 0.9, 1.5
        gap = 1.0
        self.hang_z = (z(a) - gap - ra - 0.4, z(b) - gap - rb)
        return np.array([[sg * a, 0.2, self.hang_z[0], ra, sg * b, -0.3, self.hang_z[1], rb, 0.62 * 100, 0, 0] for sg in (1, -1)]) / 100

    def arms(self, t, grow=1.0):
        """invisible arms that fill the sleeves of a worn coat; t: 0 straight along the sleeves as they start, 1 at rest"""
        out = []
        for g, sg in ((2, 1), (3, -1)):
            a = np.radians(self.arm_deg)
            ax = np.array([np.sin(a), -0.03, -np.cos(a)])
            S = np.array([19.3, 0.2, -9.6 + self.lift])
            e1, w1 = (np.array(q, float) for q in self.arm_final)
            S1 = np.array([19.1, 0.4, -9.6])
            lu, lf = np.linalg.norm(e1 - S1), np.linalg.norm(w1 - e1)
            du, df = trims_unit(ax * (1 - t) + (e1 - S1) / lu * t), trims_unit(ax * (1 - t) + (w1 - e1) / lf * t)
            o = S * (1 - t) + S1 * t
            e = o + du * lu
            w = e + df * lf
            r = [q * grow for q in self.arm_rad]
            m_ = np.array([sg, 1, 1])
            out += [[*(o * m_), r[0], *(e * m_), r[1], 100.0, 0, 0], [*(e * m_), r[1], *(w * m_), r[2], 100.0, 0, 0]]
        return np.array(out) / 100

    def accel(self, m, fwd=0.5):
        acc = np.tile([0, 0, -9.81], (m.n, 1)).astype(float)
        for s_, sg in (("R", 1), ("L", -1)):
            for p in m.names:
                if p.startswith(("sleeve", "cuff")) and p.endswith(s_):
                    for l in ((SHELL, LINING) if self.g.pieces[p].quilted else (SINGLE,)):
                        i = m.vid(p, None, l)
                        acc[i, 0], acc[i, 1] = sg * 9.81 * np.tan(np.radians(self.pull)), -fwd
        return acc

    def steady(self, m, s, k=2500.0, c=70.0, arms=None):
        """a light hand on the zip, the centre back and the hood seam so the coat hangs square to the camera"""
        zn = ("zipR", "zipL")
        ids = [m.vid(n) for n in zn]
        tgt = [m.meshes[n]["uv"][:, 0] for n in zn]
        uvy = [m.meshes[n]["uv"][:, 1] for n in zn]
        kk = [np.full(len(t), k) for t in tgt]
        ty = [np.interp(v, [-self.L, -14, -self.fd], [-self.deep * 0.95, -self.deep, -self.deep * 0.9]) for v in uvy]
        buv = m.meshes["back"]["uv"]
        q = np.nonzero(np.abs(buv[:, 0]) < 1.2)[0]
        for l in (SHELL, LINING):
            ids.append(m.vid("back", q, l)); tgt.append(buv[q, 0]); uvy.append(buv[q, 1]); kk.append(np.full(len(q), k))
            ty.append(np.where(buv[q, 1] < -14, self.deep * 0.75, np.nan))
        groups = [(zn + ("frontR", "frontL"), np.concatenate([m.vid(n) for n in zn]), np.concatenate(tgt[:2]), np.concatenate(uvy[:2])),
                  (("back",), m.vid("back", q), buv[q, 0], buv[q, 1])]
        if self.hood:
            huv = m.meshes["hood"]["uv"]
            q = np.unique(np.concatenate([np.nonzero(np.abs(huv[:, 0]) < 1.5)[0], m.meshes["hood"]["edges"]["tR"]]))
            q = q[huv[q, 1] > 2]
            hx = np.where(np.abs(huv[q, 0]) < 1.5, huv[q, 0], 0)
            for l in (SHELL, LINING):
                ids.append(m.vid("hood", q, l)); tgt.append(hx); uvy.append(huv[q, 1]); kk.append(np.full(len(q), 2.4 * k)); ty.append(np.full(len(q), np.nan))
            groups.append((("hood",), m.vid("hood", q), hx, huv[q, 1]))
        for z in "RL":
            i = m.edge_ids("front" + z, "side")
            ids.append(i); tgt.append(np.full(len(i), np.nan)); uvy.append(np.zeros(len(i))); kk.append(np.full(len(i), k)); ty.append(np.full(len(i), 0.6))
        ids, tgt, uvy, kk, ty = (np.concatenate(v) for v in (ids, tgt, uvy, kk, ty))
        if self.on == "dummy":
            ty = np.full(len(ty), np.nan)                                # the body gives the shape
        wob = lambda v: 0.35 * np.sin(v / 15.0 + self.seed)              # a real zip is never dead straight
        tgt = (tgt + wob(uvy)) / 100
        u, i = np.unique(ids, return_index=True)
        ids, tgt, ty, kk = s.iperm[u], tgt[i], ty[i] / 100, kk[i]
        cc = c * np.sqrt(kk / k)
        hy, hx = np.nonzero(np.isfinite(ty))[0], np.nonzero(np.isfinite(tgt))[0]
        idy, ty = ids[hy], ty[hy]
        ids, tgt, kk, cc = ids[hx], tgt[hx], kk[hx], cc[hx]
        base = s.acc.copy()
        # the same hand, spread over the whole panel so it leaves no mark
        fld = []
        for names, i, t, v in groups:
            i, j = np.unique(i, return_index=True)
            t, v = (t[j] + wob(v[j])) / 100, v[j]
            nb = max(3, int(np.ptp(v) / 3.0))
            e = np.linspace(v.min(), v.max(), nb)
            b = np.clip(np.round((v - e[0]) / (e[1] - e[0])).astype(int), 0, nb - 1)
            cnt = np.maximum(np.bincount(b, minlength=nb), 1)
            al, av = [], []
            for n in names:
                for l in ((SHELL, LINING) if self.g.pieces[n].quilted else (SINGLE,)):
                    al.append(m.vid(n, None, l)); av.append(m.meshes[n]["uv"][:, 1])
            al, av = np.concatenate(al), np.concatenate(av)
            al, j = np.unique(al, return_index=True)
            f = np.clip((av[j] - e[0]) / (e[1] - e[0]), 0, nb - 1.001)
            fld.append((s.iperm[i], t, b, cnt, nb, s.iperm[al], f.astype(int), f % 1))
        sl = [(sg, s.iperm[np.unique(np.concatenate([m.vid(p, None, l) for p in m.names if p.startswith(("sleeve", "cuff")) and p.endswith(z)
                                                     for l in ((SHELL, LINING) if self.g.pieces[p].quilted else (SINGLE,))]))])
              for z, sg in (("R", 1), ("L", -1))]
        sv = []
        for (sg, i), yt in zip(sl, (-0.6, -1.3)):
            z = "R" if sg > 0 else "L"
            val = np.zeros(m.n)
            for p in ("sleeve" + z, "cuff" + z):
                if p in m.names:
                    for l in ((SHELL, LINING) if self.g.pieces[p].quilted else (SINGLE,)):
                        val[m.vid(p, None, l)] = m.meshes[p]["uv"][:, 1]
            v = val[s.perm[i]]
            nb = 14
            f = np.clip(-v / (self.SL + self.cuff) * nb, 0, nb - 1e-6).astype(int)
            if self.on != "dummy":
                sv.append((i, f, nb, np.maximum(np.bincount(f, minlength=nb), 1), yt / 100))
        step = [0]

        def f(sim, t):
            if step[0] % 6 == 0:
                for i, tg, b, cnt, nb, al, j, w in fld:
                    e = np.bincount(b, 110.0 * (sim.x[i, 0] - tg) + 14.0 * sim.v[i, 0], minlength=nb) / cnt
                    e = -np.clip(e, -6.0, 6.0)
                    sim.acc[al, 0] = base[al, 0] + e[j] * (1 - w) + e[np.minimum(j + 1, nb - 1)] * w
                for i, f_, nb, cnt, yt in sv:
                    e = np.bincount(f_, 60.0 * (sim.x[i, 1] - yt) + 10.0 * sim.v[i, 1], minlength=nb) / cnt
                    sim.acc[i, 1] = -np.clip(e, -4.0, 4.0)[f_]
            step[0] += 1
            sim.acc[ids, 0] = base[ids, 0] - kk * (sim.x[ids, 0] - tgt) - cc * sim.v[ids, 0]
            sim.acc[idy, 1] = base[idy, 1] - 0.3 * k * (sim.x[idy, 1] - ty) - c * sim.v[idy, 1]
            if arms is not None:                                         # sleeves come down slowly from where they started
                a = np.radians(arms(t))
                for sg, i in sl:
                    sim.acc[i, 0], sim.acc[i, 2] = sg * 9.81 * np.sin(a), -9.81 * np.cos(a)
        return f

    def head(self, t, r=7.4):
        """the round thing inside the hood: t = 0 an upright head, t = 1 tissue paper lying behind the neck"""
        a, piv = np.radians(88.0 * t), np.array([0, 3.0, 2.0])
        R = np.array([[1, 0, 0], [0, np.cos(a), np.sin(a)], [0, -np.sin(a), np.cos(a)]])
        w = float(smooth(0.25, 1.0, t))
        out = []
        for q, (yz, half, rr) in zip(((0, 0.5, 8.5), (0, 0.0, 14.0)), self.hood_at):
            p = (piv + R @ (np.array(q) - piv)) * (1 - w) + np.array([0, *yz]) * w
            x = 0.4 + (half - 0.4) * w
            rad = r * (1 - w) + min(rr, r) * w if r > 7.3 else rr * r / self.hood_r
            out.append([p[0] - x, p[1], p[2], rad, p[0] + x, p[1], p[2], rad, 100.0, 0, 0])
        return np.array(out) / 100

    def hang(self, threads=6, hs=(0.9, 0.5, 0.3), q=1.0, log=0, save=None, resume=None):
        """coarse to fine"""
        prev = None
        for lev, h in enumerate(hs):
            t = time.time()
            if resume is not None and lev < len(resume):               # carry on from an earlier run
                m, X, self._nk = resume[lev]
                prev = (m, X)
                continue
            m = self.g.build(h, seed=self.seed + lev)
            X = self.start(m) if prev is None else m.transfer(*prev)
            s = self.sim(m, X, threads, np.clip(0.52 * h, 0.13, 0.45))
            worn = self.on == "dummy"
            g = np.zeros(m.n, np.int64)
            for n in m.names:
                q_ = 1 if n == "hood" else 0 if not n.startswith(("sleeve", "cuff")) or not worn else 2 if n.endswith("R") else 3
                if q_:
                    for l in ((SHELL, LINING) if self.g.pieces[n].quilted else (SINGLE,)):
                        g[m.vid(n, None, l)] = q_
            s.set_vertex("grp", g)
            caps = np.zeros((0, 11)) if worn else self.hanger_caps()

            def support(sim, head=None, arm=1.0, grow=1.0):
                """hanger or arms, plus whatever fills the hood"""
                c, k = [caps], [0] * len(caps)
                if self.hood and head is not None:
                    c.append(self.head(*head)); k += [1] * 2
                if worn:
                    c.append(self.arms(arm, grow)); k += [2, 2, 3, 3]
                sim.cap, sim.capg = np.vstack(c), np.array(k, np.int64)
            support(s, (1.0, self.hood_r))
            nk = m.edge_ids("back", "neck")
            s.set_vertex("acc", self.accel(m))
            q_full = q
            if lev == 0:
                q = q * self.slow                                      # stiff cloth needs longer to come to rest
                self.neck_tgt = X[nk] / 100
                s.pin(nk, self.neck_tgt, 0.0)
                hb, full = s.hcomp.copy(), s.rad.copy()
                held = self.steady(m, s, arms=lambda t: self.arm_deg)
                keep = self.steady(m, s, arms=lambda t: self.arm_deg + (self.pull - self.arm_deg) * float(smooth(0, 0.45 * q, t)))
                stay = self.steady(m, s, arms=lambda t: self.pull)

                def grow(sim, t):
                    sim.rad[:] = full * min(1.0, 0.45 + 0.55 * t / (0.2 * q))
                    support(sim, (0.0, 7.4 * min(1.0, 0.5 + t / (0.25 * q))), 0.0, min(1.0, 0.3 + t / (0.3 * q)))
                    sim.sdf_off = 0.05 * max(0.0, 1 - t / (0.3 * q)) if worn else 0.0
                    held(sim, t)

                def tilt(sim, t):
                    support(sim, (float(smooth(0, 0.5 * q, t)), 7.4), float(smooth(0, 0.5 * q, t)))
                    keep(sim, t)

                def let_go(sim, t):
                    support(sim, (1.0, 7.4 + (self.hood_r - 7.4) * min(1.0, t / (0.3 * q))))
                    stay(sim, t)
                s.hcomp = hb / self.stiff0
                s.run(0.35 * q, dt=1 / 3000, damp=14, fill=0.6, log=log, hook=grow)
                s.rad[:] = full
                s.sdf_off = 0.0
                s.hcomp = hb / (1 + (self.stiff0 - 1) / 3)
                s.run(0.6 * q, dt=1 / 3000, damp=8, fill=1.0, log=log, hook=tilt)
                s.unpin()
                if not worn:
                    s.pin(nk, self.neck_tgt, 3e-3)
                s.hcomp = hb
                s.run(0.4 * q, dt=1 / 3000, damp=6, log=log, hook=let_go)
                s.run((0.6 if worn else 0.3) * q, dt=1 / 3000, damp=6, log=log, hook=self.steady(m, s, arms=lambda t: self.pull))
            elif lev < len(hs) - 1:
                if not worn:
                    s.pin(nk, self.neck_tgt_of(m), 3e-3)
                s.run(0.35 * q, dt=1 / 4000, damp=6, log=log, hook=self.steady(m, s, arms=lambda t: self.pull))
            else:
                if not worn:
                    s.pin(nk, self.neck_tgt_of(m), 3e-3)
                k = self.steady(m, s, arms=lambda t: self.pull)
                s.run(0.16 * q, dt=1 / 4000, damp=7, log=log, hook=k)
                s.run(0.05 * q, dt=1 / 4000, damp=30, log=log, hook=k)
            q = q_full
            X = s.pos() * 100
            if lev == 0:
                u0 = m.meshes["back"]["uv"][m.meshes["back"]["edges"]["neck"], 0]
                o = np.argsort(u0)
                self._nk = (u0[o], X[nk][o])
            prev = (m, X)
            su, sv = s.strain()
            print(f"h {h} n {m.n} tris {len(m.T)} wall {time.time() - t:.1f}s strain u {np.percentile(su, [1, 50, 99]).round(3)} "
                  f"v {np.percentile(sv, [1, 50, 99]).round(3)} box {X.min(0).round(1)} {X.max(0).round(1)}", flush=True)
            if save:
                save(lev, m, X)
        self.m, self.X = m, X
        return m, X

    def neck_tgt_of(self, m):
        u = m.meshes["back"]["uv"][m.meshes["back"]["edges"]["neck"], 0]
        return np.stack([np.interp(u, self._nk[0], self._nk[1][:, k]) for k in range(3)], 1) / 100
