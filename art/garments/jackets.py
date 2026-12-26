"""Closed-front patterns: the denim jacket with its deep collar, and the hooded coats.
Same body, sleeves and start shape as the tailored coats; only the neck is different."""
from __future__ import annotations

import numpy as np

from coats import (DUMMY_SHOULDER, Model, body_verts, curve_sleeves, hanger_caps, neck_ring, pull, set_sleeves, shoulder_fn)
import hoods
from forms import Torso, cap_curve, mirror, smooth, solve_bicep, tri_rest3d
from mesher import (Garment, Panel, arclen, bez, edge_ids, join, length, line, panel_ids, resample, spline, vid)


def closed(name, S, W, L, h=1.0, on="dummy", top="collar", ext=1.8, nd=7.4, buttons=(), btn_x=0.0, cap=20.5, arm_drop=25.5,
           hem_w=14.0, sh=0.405, flare=1.5, waist=0.4, front_drop=0.8, seed=1, elbow=13.0, arm_deg=9.0, crease=0.012, limp=0.82,
           tacks=(), density=0.55, bend=1.1e-4, shear=90, thick=0.45, over_right=True, nb=8.8, stand=(3.4, 2.4), fall=(8.2, 8.6), spread=34,
           hood=(35.0, 4.5), crown=0.0, tip=0.6, roll=1.0, size=1.0, hood_stiff=5.0, mass_hood=1.0, grow=0.004, ease=1.04):
    g = Garment(name)
    hw = W / 2
    sn = 2.3
    sp = np.array([sh * W, -2.7])
    ap = np.array([hw, sp[1] - arm_drop])
    arm = bez(ap, ap + [-5.0, 0.3], sp + [-2.0, -10.5], sp)
    wy = -min(47.0, 0.62 * L)
    side = spline([[hw + flare, -L + 0.3], [hw + 0.45 * flare, 0.5 * (wy - L)], [hw - waist, wy], [hw - 0.3 * min(waist, 1), 0.5 * (wy + ap[1])], ap])
    Lf = L + front_drop
    hem = bez([-ext, -Lf], [hw * 0.4, -Lf], [hw * 0.75, -L - 0.2], [hw + flare, -L + 0.3])
    neck = bez([nb, sn], [nb - 0.35, -3.4], [5.0, -nd], [0, -nd])
    fr = [("hem", hem), ("side", side), ("arm", arm), ("sh", line(sp, [nb, sn])), ("neck", neck), ("tab", line([0, -nd], [-ext, -nd])),
          ("front", line([-ext, -nd], [-ext, -Lf]))]
    g.add(Panel("frontR", fr, lines={"cf": line([0, -nd - 0.8], [0, -Lf + 0.6])}))
    g.add(Panel("frontL", [(k, mirror(c)) for k, c in fr[::-1]], lines={"cf": line([0, -nd - 0.8], [0, -Lf + 0.6])}))
    nbk = bez([nb, sn], [nb - 1.8, 0.45], [4.2, 0.0], [0, 0])
    bh = bez([-(hw + flare), -L + 0.3], [-hw * 0.6, -L], [hw * 0.6, -L], [hw + flare, -L + 0.3])
    g.add(Panel("back", [("hem", bh), ("sideR", side), ("armR", arm), ("shR", line(sp, [nb, sn])),
                         *([("neck", join(nbk, mirror(nbk)))] if top == "collar" else [("neckR", nbk), ("neckL", mirror(nbk))]), ("shL", line([-nb, sn], sp * [-1, 1])),
                         ("armL", mirror(arm)), ("sideL", mirror(side))]))
    b = solve_bicep(length(arm) * ease, cap)
    SL = S - float(np.hypot(*sp))
    capc = cap_curve(b, cap)
    und = bez([-b, -cap], [-b + 1.4, -cap - 10], [-hem_w - 1.0, -SL + 18], [-hem_w, -SL])
    for s in "RL":
        g.add(Panel("sleeve" + s, [("capL", capc), ("underL", und), ("hem", line([-hem_w, -SL], [hem_w, -SL])),
                                   ("underR", mirror(und)), ("capR", mirror(capc))], lines={"mid": line([0, 0], [0, -SL])}))
        g.sew(("sleeve" + s, "underL"), ("sleeve" + s, "underR"), True)
    ln, lb = length(neck), length(nbk)
    TT = ln + lb
    if top == "collar":
        ws = lambda t: np.interp(np.abs(t), [0, lb, TT], [stand[0], 0.5 * (stand[0] + stand[1]) + 0.2, stand[1]])
        wid = 0.5 * (stand[0] + fall[0] + stand[1] + fall[1])
        share = lambda t: np.interp(np.abs(t), [0, lb, TT], [stand[0] / wid, (0.5 * sum(stand) + 0.2) / wid, stand[1] / wid])
        tt = np.linspace(-TT + 0.8, TT - 0.8, 90)
        cl = {f"ridge{i}": np.stack([tt, share(tt) * wid + d], 1) for i, d in enumerate((-0.6, 0.0, 0.6, 1.2))}
        g.add(Panel("collar", [("nL", line([-TT, 0], [-lb, 0])), ("nB", line([-lb, 0], [lb, 0])), ("nR", line([lb, 0], [TT, 0])),
                               ("eR", line([TT, 0], [TT, wid])), ("out", line([TT, wid], [-TT, wid])), ("eL", line([-TT, wid], [-TT, 0]))], lines=cl))
    else:
        hh, hb = hood
        ne = bez([0, 0], [TT * 0.35, -1.5], [TT * 0.72, -1.3], [TT * 0.995, 0.6])
        ne = ne[0] + (ne - ne[0]) * (TT / length(ne))
        bk = spline([ne[-1], [TT + 0.72 * hb, 0.30 * hh], [TT + hb, 0.62 * hh], [TT - 1.5, 0.92 * hh], [TT * 0.62, hh + 0.8], [0.6, hh + 0.4]], 240)
        face = spline([bk[-1], [-0.9, 0.62 * hh], [-0.7, 0.30 * hh], [0, 0]], 160)
        sq = arclen(ne); cut = sq[-1] * ln / TT                  # where the shoulder seam meets the hood
        pc = np.array([np.interp(cut, sq, ne[:, 0]), np.interp(cut, sq, ne[:, 1])])
        ed = [("nF", np.vstack([ne[sq < cut - 1e-6], pc])), ("nK", np.vstack([pc, ne[sq > cut + 1e-6]])), ("back", bk), ("face", face)]
        for s in "RL":                                    # x runs from the face to the back
            g.add(Panel("hood" + s, ed if s == "R" else [(k, mirror(c)) for k, c in ed[::-1]],
                        lines={"rim": offset_in(face, 2.4) * ([1, 1] if s == "R" else [-1, 1])}))
        g.sew(("hoodR", "back"), ("hoodL", "back"), True)
    for s in "RL":
        g.sew(("front" + s, "side"), ("back", "side" + s))
        g.sew(("front" + s, "sh"), ("back", "sh" + s))
    g.sew(("frontR", "arm"), ("sleeveR", "capL"), True)
    g.sew(("back", "armR"), ("sleeveR", "capR"), False)
    g.sew(("frontL", "arm"), ("sleeveL", "capR"), True)
    g.sew(("back", "armL"), ("sleeveL", "capL"), False)
    if top == "collar":
        g.sew(("collar", "nB"), ("back", "neck"), True)
        g.sew(("collar", "nR"), ("frontR", "neck"), False)
        g.sew(("collar", "nL"), ("frontL", "neck"), False)
    else:
        for s in "RL":
            g.sew(("hood" + s, "nF"), ("front" + s, "neck"), True)
            g.sew(("hood" + s, "nK"), ("back", "neck" + s), False)
    m = Model(name, g, h, seed)
    m.on = on
    r = m.res
    if top != "collar":
        e = r["meshes"]["back"]["edges"]
        e["neck"] = list(e["neckR"]) + list(e["neckL"])[1:]
    # ------------------------------------------------------------ start shape
    dep = lambda z: np.interp(z, [-L, -75, -50, -24, -10, 5], [11.0, 12.2, 12.6, 14.0, 12.4, 9.5] if L > 80 else [12.0, 12.6, 12.8, 14.0, 12.4, 9.5])
    zk = {}
    for z_, w_ in ((-L, hw + flare), (0.5 * (wy - L), hw + 0.45 * flare), (wy, hw - waist), (0.5 * (wy + ap[1]), hw - 0.3 * min(waist, 1)), (ap[1], hw), (10, hw)):
        zk[z_] = w_
    zk = sorted(zk.items())
    hwf = lambda z: np.interp(z, [a for a, _ in zk], [b_ for _, b_ in zk])
    tor = Torso(hwf, dep, shoulder_fn(nb, sn, sp), over=11.5, sh3=DUMMY_SHOULDER, level=(-26.0, 2.25, 1.5, 1.9))
    lay = 0.5 * thick + 0.09

    def front(uv, sg):
        p = uv * [sg, 1]
        P0, _ = tor.frame(p[:, 0], p[:, 1], -1)
        off = lay * (1 - smooth(ext, ext + 9, np.abs(P0[:, 0])))
        P0[:, 1] += -off if (sg > 0) == over_right else off
        return P0 * [sg, 1, 1]

    m.P["frontR"] = front(r["meshes"]["frontR"]["uv"], 1)
    m.P["frontL"] = front(r["meshes"]["frontL"]["uv"], -1)
    m.P["back"] = tor(*r["meshes"]["back"]["uv"].T, 1)
    m.flip |= {"back"} | ({"collar"} if top == "collar" else set())
    neck_ring(m, tor)
    body = body_verts(m, ("frontR", "frontL", "back"))
    set_sleeves(m, body, SL, arm_deg, 6.6, 4.8, 3.9, bend=3.0)
    meta = dict(S=S, W=W, L=L, SL=SL, sp=sp, ap=ap, nb=nb, sn=sn, ext=ext, nd=nd, buttons=buttons, btn_x=btn_x, TT=TT, lb=lb, ln=ln,
                hem_w=hem_w, b=b, cap=cap, flare=flare, hw=hw, arm_deg=arm_deg, Lf=Lf, side=side, arm=arm, hem=hem, neck=neck, capc=capc, und=und,
                top=top, over_right=over_right)
    if top == "collar":
        m.P["collar"] = _shirt_collar(m, body, TT, ln, lb, wid, share, tor, neck, nbk, stand, spread, thick)
        m.rest3d |= {"collar"}
        meta.update(wid=wid, ridge=share)
    else:
        for s, sg in (("R", 1), ("L", -1)):
            m.P["hood" + s] = hoods.down(m, body, sg, face, bk, roll, crown, tip, size)
        m.rest3d |= {"hoodR", "hoodL"}
        meta.update(hh=hood[0], hb=hood[1], face=face, hood_back=bk, hood_neck=ne)
    m.weld()
    if top != "collar":
        hoods.settle(m)
        for k in ("hoodR", "hoodL"):                       # cut to the shape that was drawn
            t = m.tri_of(k); m.rest[t] = tri_rest3d(m.X0, m.T[t])
    curve_sleeves(m, SL, cap, b, hem_w, elbow)
    m.tailor(["frontR", "frontL", "back"])
    m.grow(grow, 15.0, seed, ("front", "back"))
    m.grow(0.007, 8.0, seed + 1, ("sleeve",))
    for i, k in enumerate("RL"):
        m.slack("sleeve" + k, crease, -cap - 0.33 * (SL - cap), 9.0, seed + 10 + i)
    for k in ("frontR", "frontL", "back"):
        s = m.tri_of(k); c = m.uvt(k)
        b_ = 1.4 - 0.5 * smooth(-50, -72, c[:, 1])
        if k != "back":
            b_ = np.where(np.abs(c[:, 0]) < 3.6, np.maximum(b_, 2.6), b_)
        m.bend[s] = np.where(c[:, 1] < -L + 4.0, np.maximum(b_, 1.8), b_)
        m.mould[s] = 0.85 - (0.85 - limp) * smooth(-52, -74, c[:, 1])
    for k in "RL":
        s = m.tri_of("sleeve" + k); c = m.uvt("sleeve" + k)
        m.bend[s] = np.where(c[:, 1] < -SL + 4.5, 2.4, 0.8) + 1.0 * smooth(-7, -1, c[:, 1])
        m.mass[s], m.mould[s] = 0.85, 0.5
    if top == "collar":
        s = m.tri_of("collar"); c = m.uvt("collar")
        q = c[:, 1] / wid - share(c[:, 0])
        m.bend[s] = 5.0 - 2.0 * smooth(0.06, 0.22, q)
        m.mould[s] = 1.0
        m.mass[s] = 1.0 + 1.5 * smooth(0.06, 0.22, q)
    else:
        for k in "RL":
            s = m.tri_of("hood" + k); c = m.uvt("hood" + k)
            rim = 1 - smooth(2.4, 3.6, np.abs(c[:, 0]))              # the opening is hemmed double
            foot = 1 - smooth(2.0, 5.0, c[:, 1] - np.interp(np.abs(c[:, 0]), ne[:, 0], ne[:, 1]))    # and the neck edge is taped
            m.bend[s] = hood_stiff * (1.0 + 1.0 * rim + 0.6 * foot)
            m.mould[s] = 1.0
            m.mass[s] = mass_hood
    m.meta.update(meta)
    if top == "collar":
        m.ring_ids = np.unique(edge_ids(r, "collar", "nB"))
    else:
        m.ring_ids = np.unique(edge_ids(r, "back", "neck"))
    m.buttons = [("frontR", "frontL", btn_x, y) for y in buttons]
    m.tacks = [("frontR", "frontL", 0.0, y) for y in tacks]
    if top != "collar":                                          # a zip under the flap keeps the two edges flat on each other
        m.tacks += [("frontR", "frontL", x, y) for y in np.arange(-nd - 1.2, -Lf + 5, -4.5) for x in (0.6 - ext, 0.0, ext - 0.6)]
    m.fab = dict(density=density, bend=bend, warp=4000, weft=3500, shear=shear, thick=thick)
    m.check()
    return m


def offset_in(c, d):
    """line d cm inside an edge drawn counter-clockwise, without its ends"""
    c = np.asarray(c, float)
    t = np.gradient(c, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]
    q = c + np.stack([-t[:, 1], t[:, 0]], 1) * d
    k = max(2, len(c) // 24)
    return q[k:-k]


def _shirt_collar(m, body, TT, ln, lb, wid, share, tor, neck, nbk, stand, spread, thick):
    """stand up from the neck seam, turn over, and lie on the garment; the front ends spread apart"""
    from scipy.interpolate import PchipInterpolator
    r = m.res
    uvc = r["meshes"]["collar"]["uv"]
    ec = r["meshes"]["collar"]["edges"]
    ids = np.concatenate([ec["nL"], ec["nB"][1:], ec["nR"][1:]])
    tau = uvc[ids, 0]
    N = body[vid(r, "collar", ids)]
    at = lambda t: np.array([np.interp(t, tau, N[:, k]) for k in range(3)])
    base, dd, rad = m._ring
    # flat neck line from centre back to centre front, with the direction away from the neck
    flat = np.vstack([nbk[::-1], neck[1:]])
    sf = arclen(flat)
    tg = np.gradient(flat, axis=0); tg /= np.linalg.norm(tg, axis=1)[:, None]
    out = np.stack([tg[:, 1], -tg[:, 0]], 1)                  # back half: away from the neck is to the right of the line
    out[len(nbk) - 1:] *= -1                                  # front half: to the left
    ns = 61
    st = []
    for t in np.r_[np.array([0, 0.35, 0.7, 1.0]) * lb, lb + np.array([0.2, 0.4, 0.6, 0.8, 1.0]) * ln]:
        N0 = at(t)
        q0 = np.array([np.interp(t, sf, flat[:, k]) for k in range(2)])
        d = np.array([np.interp(t, sf, out[:, k]) for k in range(2)])
        f = np.clip((t - lb) / ln, 0, 1)
        ang = np.radians(spread) * smooth(0.55, 1.0, f)
        if f > 0:                                   # towards the front the leaf swings outwards to its point
            d = d / np.linalg.norm(d)
            e = np.array([np.sin(np.radians(spread)), -np.cos(np.radians(spread))])
            d = d * (1 - smooth(0.6, 1.0, f)) + e * smooth(0.6, 1.0, f)
        d /= np.linalg.norm(d)
        hs = share(t) * wid
        side = 1 if t < lb * 0.98 else -1
        c = np.array([0.0, -1.2, N0[2]])
        inw = c - N0; inw[2] = 0; inw /= np.linalg.norm(inw) + 1e-9
        F = N0 + np.array([0, 0, 1.0]) * hs * 0.95 + inw * 0.30 * hs
        reach = wid - hs
        rr = np.linspace(0.8, max(reach - 0.6 * hs - 1.0, 2.0), 5)
        p = q0 + rr[:, None] * d
        P, nn = tor.frame(p[:, 0], p[:, 1], side)
        P = pull(P, base, dd, rad) + nn * np.linspace(thick * 2.0, thick * 1.15, 5)[:, None]
        up = (F - N0) / np.linalg.norm(F - N0)
        d1 = P[0] - F; d1 /= np.linalg.norm(d1)
        arc = bez(F - up * 0.7, F + up * 0.35, F + up * 0.35 + d1 * 0.7, F + d1 * 1.2, 16)
        k = int(np.argmin(np.linalg.norm(arc - F, axis=1)))
        s1 = join(np.array([N0, F - up * 0.7]), arc[:k + 1])
        s2 = join(arc[k:], spline(np.vstack([arc[-1], P]), 40))
        n1 = max(2, int(round(share(t) * (ns - 1))))
        st.append((t, np.vstack([resample(s1, n1)[:-1], resample(s2, ns - 1 - n1)])))
    full = [(-t, s_ * [-1, 1, 1]) for t, s_ in st[1:]][::-1] + st
    f = PchipInterpolator([t for t, _ in full], np.stack([s_ for _, s_ in full]), axis=0)
    Q = f(uvc[:, 0])
    j = np.clip(uvc[:, 1] / wid, 0, 1) * (ns - 1)
    j0 = np.minimum(j.astype(int), ns - 2); w = (j - j0)[:, None]
    k = np.arange(len(uvc))
    P = Q[k, j0] * (1 - w) + Q[k, j0 + 1] * w
    on = np.concatenate([ec["nL"], ec["nB"], ec["nR"]])
    P[on] = body[vid(r, "collar", on)]
    return P
