"""Finishing for the closed-front coats: denim jacket, parka, duffle coat, raincoat."""
from __future__ import annotations

import numpy as np
from scipy.spatial import cKDTree

import hoods as laid
import solid
from dress import Dressed, Paint, add_button, fbm, join_meshes, lathe, offset, patch, put, rod, rounded
from forms import mirror, smooth
from mesher import bez, join, length, line, resample, spline
from wardrobe import (Folds, LOOKS, SLEEVE_DROP, _inset, check, clear_body, lin, melange, near_armhole, plain, press_collar, tuck, uneven, worn_folds)


def tone_of(target, base):
    """multiplier that turns the base colour into the target colour"""
    return tuple(np.clip(lin(target) / np.maximum(lin(base), 1e-3), 0.02, 12))


def rows(pa, c, gaps, st, seed=0):
    """parallel rows of stitching beside a line; gap > 0 is to its left"""
    c = resample(np.asarray(c, float), max(30, int(length(np.asarray(c, float)) / 0.25)))
    for i, g in enumerate(gaps):
        pa.stitch(offset(c, g)[1:-1], seed=seed + i, **st)


def rope(pa, c, amount=0.55, width=0.55, seed=0, wl=0.9):
    """the pale, puckered look of a washed seam"""
    d = pa.dist(np.asarray(c, float))
    n = fbm((pa.h, pa.w), pa.pp, wl, seed, 3)
    k = np.exp(-(d / width) ** 2)
    pa.rgb *= (1 + amount * k * np.clip(0.35 + 0.9 * n, -0.5, 1.6))[..., None].astype(np.float32)
    pa.ht += (0.035 * k * n).astype(np.float32)


def fade(pa, cx, cy, rx, ry, amount):
    q = np.exp(-(((pa.X - cx) / rx) ** 2 + ((pa.Y - cy) / ry) ** 2))
    pa.rgb *= (1 + amount * q)[..., None].astype(np.float32)


def bar(c0, c1, w):
    """rectangle of width w round a straight line, as an outline for patch()"""
    c0, c1 = np.array(c0, float), np.array(c1, float)
    t = (c1 - c0) / np.linalg.norm(c1 - c0); n = np.array([-t[1], t[0]]) * w / 2
    P = [c0 - n, c1 - n, c1 + n, c0 + n]
    return [line(P[i], P[(i + 1) % 4], max(4, int(np.linalg.norm(P[(i + 1) % 4] - P[i]) / 0.5))) for i in range(4)]


def ring_of(e):
    return np.vstack([np.asarray(c, float)[:-1] for c in e] + [np.asarray(e[0], float)[:1]])


def snap(sc, name, frame, mat, R=0.75, h=0.26, off=0.05):
    p = [(0.001, h), (R * 0.42, h * 0.98), (R * 0.70, h * 0.80), (R * 0.80, h * 0.62), (R * 0.90, h * 0.66), (R * 0.98, h * 0.5), (R, h * 0.22), (R * 0.96, 0)]
    V, T = lathe(resample(np.array(p), 40), 48)
    sc.mesh(name, put(V, frame, off), T, mat)


def zipper(d, sc, panel, x, y0, y1, metal, tape, pull=True, pitch=0.27):
    """tape, two rows of teeth and a slider; y0 top, y1 bottom"""
    n = int((y0 - y1) / pitch)
    y = y0 - (np.arange(n) + 0.5) * pitch
    P, N = d.surf(panel, np.stack([np.full(n, x), y], 1), 0.13)
    t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]
    s = np.cross(N, -t); s /= np.linalg.norm(s, axis=1)[:, None]
    box = np.array([[a, b, c] for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)], float)
    F = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    V, T = [], []
    for k in range(n):
        sg = 1 if k % 2 else -1
        c = P[k] + s[k] * sg * 0.10
        V.append(c + box[:, :1] * s[k] * 0.17 + box[:, 1:2] * t[k] * 0.085 + box[:, 2:] * N[k] * 0.085); T.append(F + 8 * k)
    sc.mesh(f"teeth_{panel}_{abs(x):.0f}", np.vstack(V), np.vstack(T), metal, smooth=False)
    if pull:
        fr = d.surf.frame(panel, [x, y0 - 0.6])
        V, T = lathe(resample(np.array([(0.01, 0.34), (0.32, 0.34), (0.42, 0.28), (0.44, 0.02)]), 16), 32)
        V = V * [1.0, 1.35, 1.0]
        sc.mesh("slider", put(V, fr, 0.10), T, metal)
        o, r_, u_, n_ = fr
        a = np.linspace(0, 2 * np.pi, 60)
        tab = np.stack([0.30 * np.sin(a) * (1 + 0.15 * np.cos(a)), -1.55 + 1.35 * np.cos(a), 0.42 - 0.16 * (1 - np.cos(a)) * 0.9], 1)
        V, T = rod(np.vstack([tab, tab[1:3]]), 0.10, 12, cap=False)
        sc.mesh("pulltab", put(V, fr, 0.02), T, metal)


def fleece(d, sc, faces, colour, clump=0.44, per=62, seed=3, height=0.50, name="sherpa", side=-1, spread=0.78, r=0.026, through=0.55):
    """sherpa: thousands of small curled tufts standing on the given triangles (side -1 = inner face of the sheet)"""
    rng = np.random.default_rng(seed)
    V, T, N = d.V, d.T[faces], d.N * side
    a = np.linalg.norm(np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]), axis=1) / 2
    A = a.sum()

    def scatter(n):
        k = rng.choice(len(T), n, p=a / A)
        w = rng.dirichlet([1, 1, 1], n)
        p = (V[T[k]] * w[..., None]).sum(1); nn = (N[T[k]] * w[..., None]).sum(1)
        nn /= np.linalg.norm(nn, axis=1)[:, None]
        return p + nn * d.thick / 2, nn
    # tuft centres, roughly evenly spread
    c, cn = scatter(int(A / clump ** 2 * 6))
    keep = []
    tr = cKDTree(c); dead = np.zeros(len(c), bool)
    for i in range(len(c)):
        if dead[i]:
            continue
        keep.append(i)
        dead[tr.query_ball_point(c[i], clump * 0.80)] = True
    c, cn = c[keep], cn[keep]
    m = len(c)
    t1 = np.cross(cn, rng.standard_normal((m, 3))); t1 /= np.linalg.norm(t1, axis=1)[:, None]
    t2 = np.cross(cn, t1)
    K = 11
    s = np.linspace(0, 1, K)
    out, col = [], []
    size = rng.uniform(0.75, 1.25, m); lean = rng.normal(0, 0.28, (m, 2)); sgn = rng.choice([-1, 1], m); ph = rng.uniform(0, 6.28, m)
    for _ in range(per):
        r0 = clump * spread * np.sqrt(rng.random(m)) ** 1.15; a0 = rng.uniform(0, 6.28, m)
        x0, y0 = r0 * np.cos(a0), r0 * np.sin(a0)
        turns = rng.uniform(0.9, 1.9, m); rr = clump * rng.uniform(0.20, 0.42, m) * size; p0 = ph + rng.normal(0, 0.7, m)
        hh = height * size * rng.uniform(0.62, 1.12, m)
        ang = p0[:, None] + sgn[:, None] * 2 * np.pi * turns[:, None] * s
        grow = np.sqrt(s)[None]
        x = x0[:, None] * (1 - 0.30 * s) + rr[:, None] * grow * (np.cos(ang) - np.cos(p0)[:, None] * (1 - s)) + lean[:, :1] * height * s ** 1.5
        y = y0[:, None] * (1 - 0.30 * s) + rr[:, None] * grow * (np.sin(ang) - np.sin(p0)[:, None] * (1 - s)) + lean[:, 1:] * height * s ** 1.5
        z = hh[:, None] * np.sin(np.minimum(s * 1.9, 1.0) * np.pi / 2) - 0.10 * s ** 2 * height
        out.append(c[:, None] + x[..., None] * t1[:, None] + y[..., None] * t2[:, None] + z[..., None] * cn[:, None])
        v = rng.uniform(0.90, 1.06, (m, 1)) * np.array([1, 1, 1.0])
        col.append(np.hstack([v * (1 + rng.normal(0, 0.015, (m, 3))), np.ones((m, 1))]))
    P, Q = np.concatenate(out), np.concatenate(col)
    sc.mat(name, "fibre", colour, tinted=True, through=through)
    sc.curves(name, P, r, name, tip=0.6, col=Q)
    print("fleece", len(P), "fibres on", round(A), "cm2")


def fuzz(d, sc, colour, n=60000, L=0.28, r=0.0045, seed=5, mask=None, name="fuzz"):
    """loose fibres standing off brushed wool: they soften the outline"""
    rng = np.random.default_rng(seed)
    T = d.T if mask is None else d.T[mask]
    a = np.linalg.norm(np.cross(d.V[T[:, 1]] - d.V[T[:, 0]], d.V[T[:, 2]] - d.V[T[:, 0]]), axis=1)
    k = rng.choice(len(T), n, p=a / a.sum())
    w = rng.dirichlet([1, 1, 1], n)
    p = (d.V[T[k]] * w[..., None]).sum(1); nn = (d.N[T[k]] * w[..., None]).sum(1)
    p = p + nn * d.thick / 2
    u = rng.standard_normal((n, 3)); u -= nn * (u * nn).sum(1)[:, None]; u /= np.linalg.norm(u, axis=1)[:, None]
    u[:, 2] -= 0.5
    l = L * rng.uniform(0.4, 1.3, n)
    s = np.linspace(0, 1, 5)
    b = rng.normal(0, 0.25, (n, 3))
    P = p[:, None] + (nn * 0.55)[:, None] * (l[:, None] * np.sin(s * 1.9))[..., None] + u[:, None] * (l[:, None] * s)[..., None] + b[:, None] * (l[:, None] * s ** 2)[..., None]
    sc.mat(name, "fibre", colour, through=0.5)
    sc.curves(name, P, r, name, tip=0.4)


# ------------------------------------------------------------------ one builder for all of them
def casual(sc, m, X, look):
    M = m.meta
    if M["top"] == "collar":
        X = press_collar(m, X, gap=look.get("collar_gap", 0.5))
    else:
        from mesher import panel_ids
        q = np.zeros(m.res["n"], bool); w = q.copy()
        for n in m.names:
            (q if n.startswith("hood") else w)[panel_ids(m.res, n)] = True
        X = solid.tidy_sheet(X, m.T, m.res["puv"][m.C], m.res["pid"], look.get("hood_iron", 8), only=q & ~w, rim=0.9)
    d = Dressed(m, X, k=2, thick=look.get("thick", 0.30), tidy=look.get("tidy", 5))
    L, SL = M["L"], M["SL"]
    arm, side = M["arm"], M["side"]
    tarm = cKDTree(resample(arm, 300)); capc = resample(M["capc"], 300); tcap = cKDTree(np.vstack([capc, mirror(capc)]))

    def bump(panel, p):
        if panel.startswith("sleeve"):
            e = tcap.query(p)[0]
            return look.get("head", 0.16) * np.exp(-((e - 0.9) / 0.75) ** 2) - 0.05 * np.exp(-(e / 0.3) ** 2)
        if panel.startswith(("front", "back")):
            e = tarm.query(np.abs(p[:, :1]) * [1, 0] + p[:, 1:] * [0, 1])[0]
            return -0.05 * np.exp(-(e / 0.5) ** 2) + 0.04 * np.exp(-((e - 1.0) / 0.5) ** 2)
        return np.zeros(len(p))
    d.lift(look.get("folds", worn_folds)(M, look.get("seed", 1), look.get("worn", 1.0), look.get("worn_body", 1.0)))
    d.lift(uneven(look.get("seed", 1), look.get("uneven", 0.2), *look.get("uneven_wl", (8.0, 22.0))))
    if "shape" in look:
        d.lift(look["shape"](M))
    if M["top"] != "collar":
        d.lift(laid.waves(M, look.get("seed", 1), look.get("hood_waves", 0.22)))
    d.lift(bump)
    if m.on == "dummy" and look.get("clear", True):
        print("cleared", round(clear_body(d, over=["frontR"], extra=look.get("thick", 0.30) + 0.08, zone=M["ext"] + 1.5), 2))
    print("tucked", tuck(d, ["frontL"], ["frontR"], lambda P: (np.abs(P[:, 0]) < 5.5), gap=look.get("thick", 0.30) + 0.06))
    kind, colour, opt = look["cloth"]
    pattern = look.get("pattern", plain)
    count = [0]

    def mat(name, pa, k_=None, c_=None, **o):
        count[0] += 1
        q = {**(opt if k_ is None else {}), **o}
        return sc.mat(name, k_ or kind, c_ or colour, tex=pa.tex(), seed=count[0], **q)

    st = dict(tint=look.get("thread", (0.8, 0.8, 0.8)), pitch=look.get("pitch", 0.36), width=look.get("thread_w", 0.075))
    seam = dict(depth=0.075, width=0.14, dark=0.16, shoulder=0.025, sw=0.8)
    outer, inner = {}, {}
    ctx = dict(d=d, sc=sc, M=M, mat=mat, st=st, seam=seam, look=look, pattern=pattern, thick=look.get("thick", 0.30))
    for s, sg in (("R", 1), ("L", -1)):
        F = "front" + s
        fl = (lambda c: np.asarray(c, float)) if sg > 0 else (lambda c: np.asarray(c, float) * [-1, 1])
        pa = Paint(m.res["meshes"][F]["uv"]); pattern(pa, F, (0, 0))
        for c in (arm, side, line(M["sp"], [M["nb"], M["sn"]]), M["neck"]):
            pa.groove(fl(c), **seam)
        look["front"](pa, fl, sg, ctx)
        outer[F] = (mat("o_" + F, pa), pa)
    pa = Paint(m.res["meshes"]["back"]["uv"]); pattern(pa, "back", (0, 0))
    for c in (arm, mirror(arm), side, mirror(side)):
        pa.groove(c, **seam)
    if "back" in look:
        look["back"](pa, ctx)
    outer["back"] = (mat("o_back", pa), pa)
    for s, fs in (("R", -1), ("L", 1)):
        F = "sleeve" + s
        pa = Paint(m.res["meshes"][F]["uv"]); pattern(pa, F, (0, SLEEVE_DROP))
        for c in (M["capc"], mirror(M["capc"]), M["und"], mirror(M["und"])):
            pa.groove(c, **seam)
        look["sleeve"](pa, fs, ctx)
        outer[F] = (mat("o_" + F, pa), pa)
    fac_kind = look.get("facing", (kind, colour, opt))
    if "facing" not in look:
        for F in ("back", "sleeveR", "sleeveL"):
            inner[(F, "facing")] = outer[F]
    inner["facing"] = (sc.mat("f_plain", fac_kind[0], fac_kind[1], seed=41, **fac_kind[2]), None)
    li = look.get("lining", ("satin", "#444444"))
    inner["lining"] = (sc.mat("lining", li[0], li[1], seed=42, **(li[2] if len(li) > 2 else {})), None)
    if "lining_pattern" in look:
        for F in ("back", "frontR", "frontL"):
            pl = Paint(m.res["meshes"][F]["uv"]); look["lining_pattern"](pl)
            inner[(F, "lining")] = (sc.mat("ln_" + F, li[0], "#FFFFFF", tex=pl.tex(), seed=43, **(li[2] if len(li) > 2 else {})), pl)
    c = d.cen
    fac = np.zeros(len(d.T), bool)
    ed = solid.edge_distance(d.V, d.T)[d.T].min(1)
    if M["top"] == "collar":
        uvc = m.res["meshes"]["collar"]["uv"]
        pa = Paint(uvc); pattern(pa, "collar", (0, 0)); outer["collar"] = (mat("o_collar", pa), pa)
        look["collar"](outer, inner, uvc, ctx)
        fac |= d.pid == d.names.index("collar")
    else:
        for s, sg in (("R", 1), ("L", -1)):
            F = "hood" + s
            fl = (lambda c_: np.asarray(c_, float)) if sg > 0 else (lambda c_: np.asarray(c_, float) * [-1, 1])
            pa = Paint(m.res["meshes"][F]["uv"]); pattern(pa, F, (0, 0))
            pb = Paint(m.res["meshes"][F]["uv"])
            look["hood"](pa, pb, fl, sg, ctx)
            outer[F] = (mat("o_" + F, pa), pa)
            hl = look["hood_lining"]
            inner[(F, "lining")] = (mat("l_" + F, pb, hl[0], hl[1], **hl[2]), pb)
            q = d.pid == d.names.index(F)
            fac |= q & (_dist_to(fl(M["face"]), c) < look.get("hood_facing", 2.6))
    for s, sg in (("R", 1), ("L", -1)):
        q = d.pid == d.names.index("front" + s)
        fac |= q & ((c[:, 0] * sg < 6.5) | (c[:, 1] < -L + 3.5))
        fac |= (d.pid == d.names.index("sleeve" + s)) & (c[:, 1] < -SL + 3.5)
    q = d.pid == d.names.index("back")
    fac |= q & ((c[:, 1] < -L + 3.5) | (np.hypot(c[:, 0], c[:, 1] * 1.2) < 11))
    fac |= near_armhole(d, M, tarm, tcap)
    hoods = np.isin(d.pid, [i for i, n in enumerate(d.names) if n.startswith(("hood", "collar"))])
    if m.on == "hanger":
        hoods |= d.pid == d.names.index("back")
    d.build(sc, "coat", outer, inner, fac | hoods | (ed < look.get("see_in", 7.0)), fac)
    look["trim"](ctx)
    return d


def _dist_to(c, p):
    return cKDTree(resample(np.asarray(c, float), 400)).query(p)[0]


def cloth_patch(ctx, name, panel, e, off=0.03, thick=0.26, stiff=8, stitch=0.35, h=0.45, paint=None, gaps=None, st=None, k_=None, c_=None, **o):
    """a piece of the shell cloth laid on, stitched `stitch` cm inside its outline"""
    pp = Paint(ring_of(e)); ctx["pattern"](pp, panel, (0, 0) if not panel.startswith("sleeve") else (0, SLEEVE_DROP))
    if stitch:
        for i, g in enumerate(np.atleast_1d(stitch)):
            pp.stitch(_inset(ring_of(e), g), seed=60 + i, **(st or ctx["st"]))
    if paint:
        paint(pp)
    return patch(ctx["d"], ctx["sc"], name, panel, e, ctx["mat"]("m_" + name, pp, k_, c_, **o), pp, off=off, thick=thick, stiff=stiff, h=h)
