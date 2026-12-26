"""The four closed-front coats: what is sewn on where."""
from __future__ import annotations

import numpy as np

from casual import (bar, casual, cloth_patch, fade, fleece, fuzz, ring_of, rope, rows, snap, tone_of, zipper)
from dress import Paint, add_button, fbm, join_meshes, lathe, offset, patch, put, rod, rounded
from forms import mirror, smooth
from mesher import arclen, bez, join, length, line, resample, spline
from wardrobe import LOOKS, _inset, check, lin, melange


# ================================================================== denim jacket, sherpa collar
INDIGO = "#414E66"
TAN = tone_of("#A97C48", INDIGO)


def denim_wash(pa, seed, amount=1.0):
    """washing takes the dye off unevenly"""
    a = fbm((pa.h, pa.w), pa.pp, 11.0, seed, 5, 0.6)
    b = fbm((pa.h, pa.w), pa.pp, 1.4, seed + 1, 3, 0.6, stretch=(0.7, 1.6))
    pa.rgb *= np.clip(1 + amount * (0.075 * a + 0.045 * b), 0.5, 1.7)[..., None].astype(np.float32)


def felled(pa, c, st, seed, side=1, w=0.75):
    """a flat-felled seam: edge, two rows of thread, puckered and pale"""
    c = np.asarray(c, float)
    pa.groove(c, depth=0.06, width=0.10, dark=0.24)
    pa.ht += (0.055 * np.exp(-((pa.dist(offset(c, side * w * 0.55)) / (w * 0.55)) ** 4))).astype(np.float32)
    rope(pa, offset(c, side * w * 0.5), 0.34, 0.55, seed)
    rows(pa, c, [side * 0.16, side * w], st, seed)


def denim_front(pa, fl, sg, ctx):
    M, st = ctx["M"], ctx["st"]
    L, ext = M["L"], M["ext"]
    denim_wash(pa, 11 + sg)
    yk = line([-ext, -20.2], [27.0, -18.6], 120)
    band = line([-ext, -L + 5.0], [30.5, -L + 5.0 + 0.3], 120)
    v1 = bez([8.0, -20.0], [7.6, -32], [6.6, -46], [6.0, -L + 5.0], 80)
    v2 = bez([19.4, -19.4], [18.4, -32], [15.6, -46], [13.8, -L + 5.0], 80)
    for i, c in enumerate((v1, v2)):
        felled(pa, fl(c), st, 40 + i, side=1 if sg > 0 else -1)
    felled(pa, fl(yk), st, 44, side=1 if sg > 0 else -1)
    felled(pa, fl(band), st, 45, side=-1 if sg > 0 else 1)
    # button band
    fe = line([-ext, -M["nd"]], [-ext, -M["Lf"]], 200)
    rows(pa, fl(fe), [0.35 * (1 if sg > 0 else -1), 4.3 * (1 if sg > 0 else -1)], st, 47)
    rope(pa, fl(fe), 0.45, 0.45, 48)
    hem = M["hem"]
    rows(pa, fl(hem), [0.4 * (1 if sg > 0 else -1)], st, 49); rope(pa, fl(hem), 0.5, 0.5, 50)
    for i, c in enumerate((M["arm"], M["side"], line(M["sp"], [M["nb"], M["sn"]]))):
        rope(pa, fl(c), 0.32, 0.5, 51 + i)
        rows(pa, fl(c), [0.25 * (1 if sg > 0 else -1), 0.95 * (1 if sg > 0 else -1)], st, 54 + i)
    # hand pocket: a slanted welt between the two long seams
    p0, p1 = np.array([24.6, -L + 8.6]), np.array([20.9, -L + 23.0])
    pa.groove(fl(np.vstack([p0, p1])), depth=0.09, width=0.10, dark=0.45)
    w = bar(p0 + [-1.2, 0.2], p1 + [-1.2, 0.2], 2.2)
    pa.stitch(fl(_inset(ring_of(w), 0.16)), seed=58, **st); rope(pa, fl(np.vstack([p0, p1])), 0.4, 0.5, 59)
    fade(pa, sg * 11, -31, 9, 12, 0.16)
    if sg > 0:
        for y in M["buttons"]:
            pa.hole([-0.9, y], 0, 2.4, tint=TAN)


def denim_back(pa, ctx):
    denim_wash(pa, 21)
    st, M = ctx["st"], ctx["M"]
    felled(pa, line([-27, -17], [27, -17], 200), st, 61)
    felled(pa, line([-30.5, -M["L"] + 5.2], [30.5, -M["L"] + 5.2], 200), st, 62, -1)


def denim_sleeve(pa, fs, ctx):
    M, st = ctx["M"], ctx["st"]
    SL, h = M["SL"], M["hem_w"]
    denim_wash(pa, 31 + fs)
    c = line([-h - 2, -SL + 5.4], [h + 2, -SL + 5.4], 100)
    felled(pa, c, st, 63, -1)
    e = line([-h, -SL], [h, -SL], 100)
    rows(pa, e, [0.4], st, 64); rope(pa, e, 0.55, 0.5, 65)
    y = np.linspace(-SL + 5.4, -M["cap"] * 0.7, 160)
    s = np.stack([-fs * np.interp(y, [-SL, -M["cap"], 0], [h, M["b"], M["b"]]) * 0.50, y], 1)
    felled(pa, s, st, 66, fs)
    for i, c in enumerate((M["capc"], mirror(M["capc"]))):
        rope(pa, c, 0.30, 0.5, 67 + i)
    # creases of the elbow keep a pale line
    ve = -M["cap"] - 0.33 * (SL - M["cap"])
    for k, dy in enumerate((3.4, 0.4, -2.6, -5.4)):
        x = np.linspace(-0.5, 9.5, 40) * fs
        ln_ = np.stack([x, ve + dy + 0.10 * np.abs(x) * (1 if k < 2 else -1) + 0.5 * np.sin(x * 0.5 + k)], 1)
        d = pa.dist(ln_)
        n = fbm((pa.h, pa.w), pa.pp, 1.0, 70 + k, 3)
        pa.rgb *= (1 + 0.15 * np.exp(-(d / 0.42) ** 2) * (1 + 0.5 * n))[..., None].astype(np.float32)


def denim_collar(outer, inner, uvc, ctx):
    pb = Paint(uvc)
    inner[("collar", "facing")] = (ctx["sc"].mat("pile", "pile", "#EBDFC6", tex=pb.tex(), seed=5), pb)


def denim_trim(ctx):
    d, sc, M, look = ctx["d"], ctx["sc"], ctx["M"], ctx["look"]
    for s, sg in (("R", 1), ("L", -1)):
        F = "front" + s
        x0, x1, yt, yb, yp = 7.4, 20.2, -19.4, -25.6, -27.6
        P = [(x0, yb), (0.5 * (x0 + x1), yp), (x1, yb + 0.35), (x1 - 0.1, yt + 0.4), (x0 - 0.1, yt - 0.35)]
        P = np.array(P) * [sg, 1]
        if sg < 0:
            P = P[::-1]
        e = [line(P[i], P[(i + 1) % 5], 24) for i in range(5)]

        def paint(pp, e=e, sg=sg):
            denim_wash(pp, 81 + sg)
            r = ring_of(e)
            rope(pp, r, 0.50, 0.42, 82)
        off = lambda uv, yt=yt: 0.03 + 0.17 * np.clip((yt - uv[:, 1]) / 7.0, 0, 1)
        S = cloth_patch(ctx, f"flap{s}", F, e, off=off, thick=0.28, stiff=16, stitch=(0.18, 0.80), paint=paint)
        o = S.frame("p", [sg * 0.5 * (x0 + x1), yp + 1.75])
        metal_button(sc, f"pb{s}", o, 0.82)
    for i, y in enumerate(M["buttons"]):
        metal_button(sc, f"mb{i}", d.surf.frame("frontR", [M["btn_x"], y]), 0.95)
    # the cuff closes with one button at the back seam
    # sherpa on the collar, on the stand and down the inside of the back
    col = d.pid == d.names.index("collar")
    fleece(d, sc, col, "#FFF4DC", seed=3, through=0.62)
    bk = (d.pid == d.names.index("back")) & (np.hypot(d.cen[:, 0], d.cen[:, 1]) < 14)
    fleece(d, sc, bk, "#FCF1D8", through=0.62, clump=0.5, per=46, seed=4, name="sherpa2")


def metal_button(sc, name, frame, R):
    p = [(0.001, 0.40), (R * 0.30, 0.41), (R * 0.42, 0.36), (R * 0.62, 0.36), (R * 0.74, 0.45), (R * 0.90, 0.42), (R, 0.26), (R * 0.97, 0.12), (R * 0.70, 0.0)]
    V, T = lathe(resample(np.array(p), 48), 48)
    o, x, y, n = frame
    n = n * 0.6 + np.array([0, -0.4, 0]); n /= np.linalg.norm(n); x = x - n * (x @ n); x /= np.linalg.norm(x)
    sc.mesh(name, put(V, (o, x, np.cross(n, x), n), 0.02), T, "brass")


def denim_make(sc, m, X, look):
    sc.mat("brass", "metal", "#93764F", rough=0.42)
    return casual(sc, m, X, look)


LOOKS["denim-sherpa"] = dict(
    make=denim_make, cloth=("denim", INDIGO, {}), thread=TAN, pitch=0.32, thread_w=0.072, thick=0.30, seed=12, worn=1.0, worn_body=0.9, uneven=0.20,
    collar_gap=0.62, front=denim_front, back=denim_back, sleeve=denim_sleeve, collar=denim_collar, trim=denim_trim,
    facing=("denim", INDIGO, {}), lining=("pile", "#EFE5D2"), see_in=8.0, hood_lining=None)


# ================================================================== olive parka
OLIVE = "#585B3C"


def shell_seams(pa, fl, sg, ctx, cs, gap=0.65, seed=40):
    for i, c in enumerate(cs):
        pa.groove(fl(c), depth=0.055, width=0.11, dark=0.18, shoulder=0.02, sw=0.6)
        rows(pa, fl(c), [0.13 * (1 if sg > 0 else -1), gap * (1 if sg > 0 else -1)], ctx["st"], seed + 3 * i)


def pucker(pa, c, amp=0.030, wl=1.1, width=0.9, seed=0):
    """thin cloth draws together along a stitched seam"""
    d = pa.dist(np.asarray(c, float))
    n = fbm((pa.h, pa.w), pa.pp, wl, seed, 2)
    pa.ht += (amp * n * np.exp(-(d / width) ** 2)).astype(np.float32)


def parka_front(pa, fl, sg, ctx):
    M, st = ctx["M"], ctx["st"]
    L, ext = M["L"], M["ext"]
    s_ = 1 if sg > 0 else -1
    yk = line([-ext, -19.0], [28, -17.8], 120)
    shell_seams(pa, fl, sg, ctx, [yk, M["arm"], line(M["sp"], [M["nb"], M["sn"]])])
    pa.groove(fl(M["side"]), depth=0.05, width=0.11, dark=0.14)
    # waist cord in its channel
    w0 = line([-ext, -47.0], [31, -46.4], 160)
    rows(pa, fl(w0), [0.0, 2.2 * s_], st, 70)
    pa.ht += (0.06 * np.exp(-((pa.dist(fl(offset(w0, 1.1))) / 0.75) ** 4))).astype(np.float32)
    n = fbm((pa.h, pa.w), pa.pp, 1.3, 71, 2, stretch=(0.55, 2.2))
    pa.ht += (0.075 * n * np.exp(-((pa.dist(fl(offset(w0, 1.1))) / 2.1) ** 2))).astype(np.float32)
    fe = line([-ext, -M["nd"]], [-ext, -M["Lf"]], 200)
    rows(pa, fl(fe), [0.35 * s_, (5.4 if sg > 0 else 3.0) * s_], st, 74)
    rows(pa, fl(M["hem"]), [2.4 * s_], st, 76); pucker(pa, fl(offset(M["hem"], 2.4 * 1)), 0.03, seed=77)
    pucker(pa, fl(fe), 0.028, seed=78); pucker(pa, fl(M["arm"]), 0.028, seed=79); pucker(pa, fl(yk), 0.024, seed=80)


def parka_back(pa, ctx):
    shell_seams(pa, lambda c: c, 1, ctx, [line([-28, -16], [28, -16], 160)])
    rows(pa, line([-33, -47], [33, -47], 160), [0.0, 2.2], ctx["st"], 81)


def parka_sleeve(pa, fs, ctx):
    M, st = ctx["M"], ctx["st"]
    SL, h = M["SL"], M["hem_w"]
    e = line([-h, -SL], [h, -SL], 100)
    rows(pa, e, [0.35, 3.0], st, 82)
    y = np.linspace(-SL, -M["cap"] * 0.7, 160)
    s = np.stack([-fs * np.interp(y, [-SL, -M["cap"], 0], [h, M["b"], M["b"]]) * 0.52, y], 1)
    shell_seams(pa, lambda c: c, fs, ctx, [s], seed=84)
    pucker(pa, s, 0.03, seed=86); pucker(pa, line([-h, -SL + 3], [h, -SL + 3], 60), 0.03, seed=87)
    for i, c in enumerate((M["capc"], mirror(M["capc"]))):
        pucker(pa, c, 0.03, seed=88 + i)


def parka_hood(pa, pb, fl, sg, ctx):
    M, st = ctx["M"], ctx["st"]
    s_ = 1 if sg > 0 else -1
    for p in (pa, pb):
        p.groove(fl(M["hood_back"]), depth=0.06, width=0.12, dark=0.18, shoulder=0.02, sw=0.6)
        p.groove(fl(M["hood_neck"]), depth=0.05, width=0.12, dark=0.18)
        rows(p, fl(M["face"]), [0.4 * s_, 2.6 * s_], st, 90)
        pucker(p, fl(offset(M["face"], 2.6 * 1)), 0.035, seed=91)
    rows(pa, fl(M["hood_back"]), [0.6 * s_], st, 92)


def snaps(ctx, F, at, R=0.78, mat="snapm"):
    for i, p in enumerate(at):
        snap(ctx["sc"], f"snap_{F}_{i}", ctx["d"].surf.frame(F, p), mat, R=R)


def flap_pocket(ctx, name, F, x0, x1, yt, yb, h, sg, slant=0.0, r=1.2, bag=True, snaps_=(0.5,), stitch=(0.16, 0.75), R=0.78, mat="snapm", thick=0.24, puff=0.9, paint=None):
    """a patch pocket with a pleat of air in it, and its flap"""
    a, b = (x0, x1) if sg > 0 else (-x1, -x0)
    sl = slant * sg
    if bag:
        e = rounded(a + 0.35, b - 0.35, yb, yt - 0.8, r=r, slant=sl)
        w, H = b - a, yt - yb
        off = lambda uv: 0.02 + puff * (np.clip(1 - np.abs((uv[:, 0] - 0.5 * (a + b)) / (0.5 * w)) ** 2.6, 0, 1) * np.clip((uv[:, 1] - yb) / (0.35 * H), 0, 1) ** 0.6 * 0.55)
        cloth_patch(ctx, name + "_bag", F, e, off=off, thick=thick, stiff=6, stitch=stitch[:1], paint=lambda pp: (pucker(pp, ring_of(e), 0.03, 1.0, 1.1, 95), paint and paint(pp)))
        base = lambda uv: off(uv) + 0.16
    else:
        base = lambda uv: 0.03 + 0 * uv[:, 0]
    e2 = rounded(a, b, yt - h, yt, r=min(r, 0.42 * h), slant=sl)
    off2 = lambda uv: base(uv) * np.clip((yt - uv[:, 1]) / 1.6, 0.12, 1) + 0.05 + 0.10 * np.clip((yt - uv[:, 1]) / h, 0, 1)
    S = cloth_patch(ctx, name + "_flap", F, e2, off=off2, thick=thick, stiff=10, stitch=stitch, paint=lambda pp: (pucker(pp, ring_of(e2), 0.026, 0.9, 0.9, 96), paint and paint(pp)))
    for k, t in enumerate(snaps_):
        x = a + t * (b - a)
        snap(ctx["sc"], f"{name}_s{k}", S.frame("p", [x, yt - h + 1.35 + (x - a) / (b - a) * sl]), mat, R=R)
    return S


def parka_trim(ctx):
    d, sc, M = ctx["d"], ctx["sc"], ctx["M"]
    for s, sg in (("R", 1), ("L", -1)):
        F = "front" + s
        flap_pocket(ctx, "low" + s, F, 7.6, 24.8, -54.5, -76.0, 6.2, sg, slant=-0.8, snaps_=(0.18, 0.82))
        flap_pocket(ctx, "top" + s, F, 7.6, 20.4, -20.8, -35.5, 4.8, sg, snaps_=(0.5,), puff=0.7)
    snaps(ctx, "frontR", [(M["btn_x"], y) for y in M["buttons"]], R=0.85)
    # drawcords: from the waist, and at the neck with a stopper
    for i, (F, x, y, l, sw) in enumerate((("frontR", 5.8, -46.2, 13.5, 0.8), ("frontL", -5.8, -46.4, 12.0, -1.0))):
        cord(ctx, f"cord{i}", F, x, y, l, sw)
    # the zip shows at the collar, above the first snap
    zipper(d, sc, "frontL", -M["ext"] - 0.55, -M["nd"] - 0.3, -M["Lf"] + 6.0, "zipm", None, pull=False)


def cord(ctx, name, F, x, y, l, sway, r=0.17, mat="cord", toggle=True):
    d, sc = ctx["d"], ctx["sc"]
    s = np.linspace(0, 1, 40)
    uv = np.stack([x + sway * np.sin(s * 2.4) * s, y - l * s], 1)
    P, _ = d.surf(F, uv, r + 0.02 + 0.10 * np.sin(np.pi * np.clip(s * 1.2, 0, 1)))
    V, T = rod(P, r, 12)
    sc.mesh(name, V, T, mat)
    # eyelet, knot and end
    fr = d.surf.frame(F, [x, y])
    V, T = lathe(resample(np.array([(0.18, 0.0), (0.22, 0.10), (0.38, 0.11), (0.48, 0.0)]), 16), 32)
    sc.mesh(name + "_eye", put(V, fr, 0.02), T, "snapm")
    fr = d.surf.frame(F, uv[-1])
    o, a, b, n = fr
    if toggle:
        V, T = lathe(resample(np.array([(0.01, 0.95), (0.26, 0.92), (0.36, 0.7), (0.36, -0.7), (0.26, -0.92), (0.01, -0.95)]), 40), 28)
        sc.mesh(name + "_end", o + n * 0.38 + V[:, :1] * a + V[:, 1:2] * n + V[:, 2:] * b, T, "stopper")


def parka_make(sc, m, X, look):
    sc.mat("snapm", "metal", "#6E6452", rough=0.42)
    sc.mat("zipm", "metal", "#8D7B55", rough=0.38)
    sc.mat("cord", "thread", "#3B3D29")
    sc.mat("stopper", "plastic", "#1F2018", rough=0.45)
    return casual(sc, m, X, look)


LOOKS["olive-parka"] = dict(
    make=parka_make, cloth=("cotton", OLIVE, dict(crease=1.0)), thread=(0.70, 0.70, 0.66), pitch=0.27, thread_w=0.06, thick=0.26, seed=15,
    worn=1.15, worn_body=1.1, uneven=0.34, uneven_wl=(6.0, 20.0), front=parka_front, back=parka_back, sleeve=parka_sleeve, hood=parka_hood, trim=parka_trim,
    hood_waves=0.34, hood_lining=("cotton", "#474A33", dict(crease=0.7)), lining=("cotton", "#3E402D", dict(crease=0.8)), see_in=8.0)


# ================================================================== children: navy duffle coat
NAVY = "#25304F"
TARTAN = check("#CDB287", "#33507A", "#F4EBD6", period=6.4, pin=0.26, fine=0.2)


def tablet(x0, x1, y0, y1, r):
    """a rectangle with four round corners, counter-clockwise edges"""
    a = 0.45 * r
    c = [(x1, y0, 1, 0, 0, 1), (x1, y1, 0, 1, -1, 0), (x0, y1, -1, 0, 0, -1), (x0, y0, 0, -1, 1, 0)]
    e = []
    for i, (x, y, ux, uy, vx, vy) in enumerate(c):                       # arrive along u, leave along v
        p, u, v = np.array([x, y]), np.array([ux, uy]), np.array([vx, vy])
        q, _, _, qx, qy = np.array(c[i - 1][:2]), 0, 0, *c[i - 1][4:]
        e.append(line(q + r * np.array([qx, qy]), p - r * u, 12))
        e.append(bez(p - r * u, p - a * u, p + a * v, p + r * v, 14))
    return e


def duffle_front(pa, fl, sg, ctx):
    M, st = ctx["M"], ctx["st"]
    s_ = 1 if sg > 0 else -1
    yk = bez([-M["ext"], -21.0], [8, -21.0], [18, -20.0], [28, -18.0], 120)
    pa.groove(fl(yk), depth=0.07, width=0.15, dark=0.16, shoulder=0.03)
    rows(pa, fl(yk), [0.75 * s_], st, 40)
    fe = line([-M["ext"], -M["nd"]], [-M["ext"], -M["Lf"]], 200)
    rows(pa, fl(fe), [0.8 * s_], st, 42)
    rows(pa, fl(M["hem"]), [3.2 * s_], st, 43)
    rows(pa, fl(M["arm"]), [0.8 * s_], st, 44)


def duffle_sleeve(pa, fs, ctx):
    M, st = ctx["M"], ctx["st"]
    SL, h = M["SL"], M["hem_w"]
    rows(pa, line([-h, -SL], [h, -SL], 100), [0.8, 3.4], st, 45)
    y = np.linspace(-SL, -M["cap"] * 0.7, 160)
    s = np.stack([-fs * np.interp(y, [-SL, -M["cap"], 0], [h, M["b"], M["b"]]) * 0.52, y], 1)
    pa.groove(s, depth=0.07, width=0.15, dark=0.15, shoulder=0.03)


def duffle_hood(pa, pb, fl, sg, ctx):
    M, st = ctx["M"], ctx["st"]
    s_ = 1 if sg > 0 else -1
    TARTAN(pb, "hood", (0, 0)) if ctx["look"].get("hood_check", True) else None
    pa.groove(fl(M["hood_back"]), depth=0.08, width=0.15, dark=0.18, shoulder=0.03)
    pa.groove(fl(M["hood_neck"]), depth=0.08, width=0.15, dark=0.18, shoulder=0.03)
    pb.groove(fl(M["hood_back"]), depth=0.06, width=0.13, dark=0.18)
    rows(pa, fl(M["face"]), [0.8 * s_], st, 46)


def _mean(y, k):
    g = np.exp(-0.5 * (np.arange(-3 * k, 3 * k + 1) / k) ** 2)
    return np.convolve(np.pad(y, 3 * k, "edge"), g / g.sum(), "valid")


def _ease(y, k):
    """smooth a height along a cord, never sinking into the cloth (towards the camera is minus)"""
    z = _mean(y, k)
    return np.minimum(z, np.minimum(y, z) * 0.7 + z * 0.3)


def _dive(uv, h):
    """height of a cord that goes in under the leather tab at its far end"""
    return h - (h + 0.22) * smooth(3.7, 4.9, np.abs(uv[:, 0]))


def loop_cord(ctx, name, F, pts, r, mat, lift=0.0):
    """cord laid on the coat along flat points"""
    uv = spline(np.asarray(pts, float), 90)
    P, _ = ctx["d"].surf(F, uv, _dive(uv, r * 0.92 + lift))
    P[:, 1] = _ease(P[:, 1], 5)
    V, T = rod(P, r, 14)
    ctx["sc"].mesh(name, V, T, mat)
    return P


def duffle_trim(ctx):
    d, sc, M = ctx["d"], ctx["sc"], ctx["M"]
    for i, y in enumerate(M["buttons"]):
        # leather tabs, sewn down with a cross
        for s, x0, x1 in (("R", 4.6, 9.4), ("L", -9.4, -4.6)):
            F = "front" + s
            e = tablet(x0, x1, y - 1.6, y + 1.6, 0.8)
            pp = Paint(ring_of(e))
            pp.stitch(_inset(ring_of(e), 0.36), tint=(2.6, 2.3, 1.9), pitch=0.40, width=0.09)
            patch(d, sc, f"tab{s}{i}", F, e, sc.mat(f"m_tab{s}{i}", "leather", "#4A3122", tex=pp.tex(), seed=i), pp, off=0.02, thick=0.24, stiff=6, h=0.4)
        # the toggle hangs on the right-hand cord and goes through the loop on the left
        for k in (0.36, -0.36):
            loop_cord(ctx, f"cr{i}{k}", "frontR", [(5.2, y + k), (3.4, y + k * 1.1), (1.0, y + k * 0.7), (0.0, y + k * 0.3)], 0.22, "rope", 0.26)
        q = [(-5.2, y + 0.42), (-3.2, y + 0.55), (-0.9, y + 0.78), (0.75, y + 0.62), (1.25, y), (0.75, y - 0.62), (-0.9, y - 0.78), (-3.2, y - 0.55), (-5.2, y - 0.42)]
        a = spline(np.array(q, float), 110)
        Pr, _ = d.surf("frontR", a, _dive(a, 0.44)); Pl, _ = d.surf("frontL", a, _dive(a, 0.44))
        w = smooth(-M["ext"] - 1.0, -M["ext"] + 0.6, a[:, 0])[:, None]
        P = Pl * (1 - w) + Pr * w
        u = np.exp(-((a[:, :1] + M["ext"]) / 1.7) ** 2)                 # the cord bridges the step at the front edge
        P = P * (1 - u) + np.stack([_mean(P[:, j], 9) for j in range(3)], 1) * u
        P[:, 1] = _ease(P[:, 1], 5)
        V, T = rod(P, 0.22, 14); sc.mesh(f"cl{i}", V, T, "rope")
        fr = d.surf.frame("frontR", [0.0, y])
        toggle(sc, f"tog{i}", fr, 0.62)
    for s, sg in (("R", 1), ("L", -1)):
        F = "front" + s
        flap_pocket(ctx, "pk" + s, F, 9.0, 25.2, -52.0, -70.5, 5.6, sg, snaps_=(), stitch=(0.75,), thick=0.34, puff=0.5, r=1.8)


def toggle(sc, name, frame, off, l=2.75, r=0.66):
    """a horn toggle: fat in the middle, tapering, with a groove for the cord"""
    s = np.linspace(-1, 1, 60)
    R = r * (1 - 0.40 * np.abs(s) ** 2.0) * np.sqrt(np.clip(1 - np.abs(s) ** 9, 0, 1)) - 0.07 * np.exp(-(s / 0.13) ** 4)
    V, T = lathe(np.stack([np.maximum(R, 0.004), -s * l], 1), 40)
    o, a, b, n = frame
    c, si = np.cos(np.radians(9)), np.sin(np.radians(9))
    ax, up = b * c + a * si, a * c - b * si
    sc.mesh(name, o + n * (off + r * 0.6) + V[:, :1] * up + V[:, 1:2] * n + V[:, 2:] * ax, T[:, ::-1], "togglem")


def duffle_make(sc, m, X, look):
    sc.mat("rope", "thread", "#CDB78D")
    sc.mat("togglem", "horn", "#7A4E2C", color2="#B98652", scale=1.5, rough=0.30)
    return casual(sc, m, X, look)


LOOKS["navy-duffle"] = dict(
    make=duffle_make, cloth=("coatwool", NAVY, dict(sheen=0.34, nap=1.25)), thread=(0.72, 0.72, 0.78), pitch=0.46, thread_w=0.09, thick=0.48, seed=18,
    worn=0.9, worn_body=0.9, uneven=0.26, front=duffle_front, sleeve=duffle_sleeve, hood=duffle_hood, trim=duffle_trim,
    hood_waves=0.18, hood_lining=("cotton", "#FFFFFF", dict(crease=0.6)), lining=("cotton", "#FFFFFF", dict(crease=0.6)), lining_pattern=lambda pl: TARTAN(pl, "back", (0, 0)), see_in=8.0)


# ================================================================== children: the yellow raincoat
YELLOW = "#F4BE12"


def stripes(pa, a=1.55, navy="#24375E", cream="#F6F1E4", along=1):
    """sailor's jersey: narrow navy stripes on cream"""
    t = (pa.Y if along else pa.X) / (2 * a)
    u = np.abs(np.mod(t, 1.0) - 0.5) * 2 * a
    v = np.clip((u - 0.62 * a) / 0.05 + 0.5, 0, 1)
    v = np.broadcast_to(v, (pa.h, pa.w))[..., None]
    pa.rgb *= (lin(cream) * (1 - v) + lin(navy) * v).astype(np.float32)


def rain_front(pa, fl, sg, ctx):
    M, st = ctx["M"], ctx["st"]
    s_ = 1 if sg > 0 else -1
    for i, c in enumerate((M["arm"], M["side"], line(M["sp"], [M["nb"], M["sn"]]))):
        rows(pa, fl(c), [0.9 * s_], st, 40 + i); pucker(pa, fl(c), 0.035, 1.6, 1.2, 43 + i)
    fe = line([-M["ext"], -M["nd"]], [-M["ext"], -M["Lf"]], 200)
    rows(pa, fl(fe), [0.55 * s_, 5.6 * s_], st, 46); pucker(pa, fl(offset(fe, 5.6)), 0.030, 1.6, 1.0, 47)
    rows(pa, fl(M["hem"]), [2.6 * s_], st, 48); pucker(pa, fl(offset(M["hem"], 2.6)), 0.045, 1.8, 1.3, 49)


def rain_sleeve(pa, fs, ctx):
    M, st = ctx["M"], ctx["st"]
    SL, h = M["SL"], M["hem_w"]
    e = line([-h, -SL], [h, -SL], 100)
    rows(pa, e, [0.55, 3.0], st, 50); pucker(pa, offset(e, 3.0), 0.045, 1.6, 1.2, 51)
    y = np.linspace(-SL, -M["cap"] * 0.7, 160)
    s = np.stack([-fs * np.interp(y, [-SL, -M["cap"], 0], [h, M["b"], M["b"]]) * 0.52, y], 1)
    pa.groove(s, depth=0.05, width=0.13, dark=0.10, shoulder=0.03); rows(pa, s, [0.8 * fs], st, 52); pucker(pa, s, 0.03, 1.6, 1.0, 53)


def rain_hood(pa, pb, fl, sg, ctx):
    M, st = ctx["M"], ctx["st"]
    s_ = 1 if sg > 0 else -1
    stripes(pb)
    pa.groove(fl(M["hood_back"]), depth=0.06, width=0.14, dark=0.10, shoulder=0.03)
    pa.groove(fl(M["hood_neck"]), depth=0.06, width=0.14, dark=0.12, shoulder=0.03)
    pb.groove(fl(M["hood_back"]), depth=0.05, width=0.12, dark=0.14)
    rows(pa, fl(M["hood_back"]), [0.8 * s_], st, 54)
    rows(pa, fl(M["face"]), [0.55 * s_, 2.8 * s_], st, 55); pucker(pa, fl(offset(M["face"], 2.8)), 0.04, 1.6, 1.2, 56)


def rain_trim(ctx):
    d, sc, M = ctx["d"], ctx["sc"], ctx["M"]
    for s, sg in (("R", 1), ("L", -1)):
        flap_pocket(ctx, "pk" + s, "front" + s, 8.8, 25.6, -50.5, -70.5, 6.4, sg, slant=-0.6, snaps_=(0.5,), stitch=(0.55,), thick=0.30, puff=0.6, r=2.4, R=1.05, mat="snapw")
    for i, y in enumerate(M["buttons"]):
        snap(sc, f"sn{i}", d.surf.frame("frontR", [1.5, y]), "snapw", R=1.15, h=0.34)


def rain_make(sc, m, X, look):
    sc.mat("snapw", "plastic", "#F7F1DF", rough=0.30)
    return casual(sc, m, X, look)


LOOKS["yellow-raincoat"] = dict(
    make=rain_make, cloth=("rubber", YELLOW, dict(crease=1.0)), thread=(0.90, 0.86, 0.70), pitch=0.46, thread_w=0.09, thick=0.34, seed=21,
    worn=1.0, worn_body=1.0, uneven=0.40, uneven_wl=(7.0, 22.0), front=rain_front, sleeve=rain_sleeve, hood=rain_hood, trim=rain_trim,
    hood_waves=0.24, hood_lining=("cotton", "#FFFFFF", dict(crease=0.5)), lining=("cotton", "#F3EDDD", dict(crease=0.5)), lining_pattern=lambda pl: stripes(pl), hood_facing=3.0, see_in=9.0)
