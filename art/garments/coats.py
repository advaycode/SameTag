"""Tailored coats with lapels: patterns, start shape and drape settings."""
from __future__ import annotations

import numpy as np

from forms import (Torso, cap_curve, fold_map, mirror, smooth, solve_bicep, tri_rest3d, tube_sleeve)
from mesher import (Garment, Panel, arclen, bez, edge_ids, join, length, line, panel_ids, resample, spline, vid)


class Model:
    """Everything the drape, dressing and render steps need to know about one garment."""

    def __init__(self, name, g, h, seed=1):
        self.name, self.g, self.h = name, g, h
        self.res = g.build(h, seed=seed)
        r = self.res
        self.names = r["names"]
        self.P = {}
        self.flip = set()
        self.rest3d = set()
        nt = len(r["tris"])
        self.bend = np.ones(nt)
        self.mass = np.ones(nt)
        self.mould = np.zeros(nt)            # how much of its starting curve a piece remembers (0 flat, 1 all)
        self.tri_scale = np.ones((nt, 3))
        self.pins, self.caps, self.buttons, self.tacks = [], [], [], []
        self.ring_ids = np.zeros(0, int)
        self.ring_comp = 2e-4
        self.meta = {}
        self.on = "hanger"

    def tri_of(self, panel):
        return self.res["pid"] == self.names.index(panel)

    def uvt(self, panel):
        """triangle centroids of a panel, flat coordinates"""
        return self.res["rest"][self.tri_of(panel)].mean(1)

    def tailor(self, panels, weight=None):
        """What darts, easing and the iron do: let the flat piece take up the curve of the start shape.
        weight(flat points) 0..1. The warp and weft directions are kept."""
        for n in panels:
            t = np.nonzero(self.tri_of(n))[0]
            r = self.rest[t]
            D = np.stack([r[:, 1] - r[:, 0], r[:, 2] - r[:, 0]], -1)          # 2x2
            X = self.X0[self.T[t]]
            E = np.stack([X[:, 1] - X[:, 0], X[:, 2] - X[:, 0]], -1)          # 3x2
            F = E @ np.linalg.inv(D)
            G = np.swapaxes(F, 1, 2) @ F
            w, Q = np.linalg.eigh(G)
            lam = np.clip(np.sqrt(w), 0.86, 1.16)
            k = np.ones(len(t)) if weight is None else np.clip(weight(r.mean(1)), 0, 1)
            lam = 1 + (lam - 1) * k[:, None]
            Us = (Q * lam[:, None]) @ np.swapaxes(Q, 1, 2)
            c = r.mean(1)[:, None]
            self.rest[t] = c + np.einsum("kij,kpj->kpi", Us, r - c)

    def grow(self, amp=0.006, wl=11.0, seed=5, panels=None):
        """cloth is never quite even: let small areas be a touch larger, which gives it soft waves"""
        from scipy.interpolate import RegularGridInterpolator
        rng = np.random.default_rng(seed)
        for k, n in enumerate(self.names):
            if panels is not None and not n.startswith(tuple(panels)):
                continue
            t = self.res["pid"] == k
            c = self.rest[t].mean(1)
            lo, hi = c.min(0) - wl * 2, c.max(0) + wl * 2
            gx, gy = np.arange(lo[0], hi[0] + wl, wl), np.arange(lo[1], hi[1] + wl, wl)
            f = RegularGridInterpolator((gx, gy), rng.standard_normal((len(gx), len(gy))), method="cubic")
            q = 1 + amp * np.clip(f(c), -2, 2)
            self.rest[t] = c[:, None] + (self.rest[t] - c[:, None]) * q[:, None, None]

    def slack(self, panel, amount, at, width, seed=1):
        """extra length down the sleeve around height `at`: the creases that wearing leaves at the elbow"""
        t = np.nonzero(self.tri_of(panel))[0]
        c = self.rest[t].mean(1)
        rng = np.random.default_rng(seed)
        ph = rng.uniform(0, 6.28, 3)
        wob = 1 + 0.45 * np.sin(c[:, 0] * 0.35 + ph[0]) + 0.35 * np.sin(c[:, 1] * 0.42 + c[:, 0] * 0.2 + ph[1])
        k = 1 + amount * np.exp(-((c[:, 1] - at) / width) ** 2) * wob
        self.rest[t, :, 1] = c[:, 1:2] + (self.rest[t, :, 1] - c[:, 1:2]) * k[:, None]

    def weld(self):
        r = self.res
        x, c = np.zeros((r["n"], 3)), np.zeros(r["n"])
        for n in self.names:
            i = panel_ids(r, n)
            np.add.at(x, i, self.P[n]); np.add.at(c, i, 1)
        self.X0 = x / c[:, None]
        T, R = r["tris"].copy(), r["rest"].copy()
        for n in self.names:
            s = self.tri_of(n)
            if n in self.rest3d:
                R[s] = tri_rest3d(self.X0, T[s])
            if n in self.flip:
                T[s] = T[s][:, ::-1]; R[s] = R[s][:, ::-1]
        self.T, self.rest = T, R
        # corner ids into the unwelded vertex list, same corner order as T (for UVs later)
        C = r["ptris"].copy()
        for n in self.flip:
            s = self.tri_of(n)
            C[s] = C[s][:, ::-1]
        self.C = C
        return self.X0

    def check(self):
        """every seam must join panels with the same side out"""
        T = self.T
        e = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
        n = self.res["n"]
        k = e[:, 0].astype(np.int64) * n + e[:, 1]
        u, c = np.unique(k, return_counts=True)
        bad = u[c > 1]
        if len(bad):
            pid = np.tile(self.res["pid"], 3)
            w = np.isin(k, bad)
            raise AssertionError(f"{len(bad)} seam edges join opposite sides: " + ", ".join(sorted({self.names[i] for i in pid[w]})))


def shoulder_fn(nb, sn, sp):
    def f(x):
        x = np.abs(np.asarray(x, float))
        k = (sp[1] - sn) / (sp[0] - nb)
        return np.where(x < nb, sn, sn + (x - nb) * k)
    return f


def pull(X, base, d, rad=9.0):
    """move X with the displacement known at `base`, fading out over rad cm"""
    from scipy.spatial import cKDTree
    dist, j = cKDTree(base).query(X, k=min(6, len(base)))
    w = 1 / (dist + 1e-3) ** 2
    w /= w.sum(1)[:, None]
    return X + (d[j] * w[..., None]).sum(1) * np.exp(-(dist[:, :1] / rad) ** 2)


def neck_ring(m, tor, half=7.7, back=4.6, z=0.0, dz=-0.5, rad=9.0, fronts=("frontR", "frontL")):
    """set the back neck on a designed curve so every garment sits at the same height"""
    r = m.res
    i = np.array(r["meshes"]["back"]["edges"]["neck"])
    uv = r["meshes"]["back"]["uv"][i]
    s = uv[:, 0] / np.abs(uv[:, 0]).max()
    a = s * np.pi / 2 * 0.96
    ring = np.stack([half * np.sin(a), 0.6 + back * np.cos(a), z + dz * np.abs(s) ** 2], 1)
    base = m.P["back"][i].copy()
    d = ring - base
    for k in ("back",) + tuple(fronts):
        m.P[k] = pull(m.P[k], base, d, rad)
    m._ring = (base, d, rad)
    return ring


def body_verts(m, panels):
    r = m.res
    x, c = np.zeros((r["n"], 3)), np.zeros(r["n"])
    for k in panels:
        np.add.at(x, panel_ids(r, k), m.P[k]); np.add.at(c, panel_ids(r, k), 1)
    x[c > 0] /= c[c > 0][:, None]
    return x


def set_sleeves(m, body, SL, arm_deg, half_hem, depth, depth_hem, bend, head=2.6, fwd=-0.02, cuff=False):
    r = m.res
    for s_, sg in (("R", 1), ("L", -1)):
        ms = r["meshes"]["sleeve" + s_]
        ed = {k: np.array(v) for k, v in ms["edges"].items()}
        a3 = {k: body[vid(r, "sleeve" + s_, ed[k])] for k in ("capL", "capR")}
        a = np.radians(arm_deg)
        ax = np.array([sg * np.sin(a), fwd, -np.cos(a)]); ax /= np.linalg.norm(ax)
        m.P["sleeve" + s_] = tube_sleeve(ms["uv"], ed, s_, a3, a3["capL"][0], a3["capL"][-1], ax, SL, half_hem, depth,
                                         bend=bend, depth_hem=depth_hem, head=head)


def curve_sleeves(m, SL, cap, b, hem_w, elbow, at=0.36, width=13.0):
    """cut the sleeves to curve forward at the elbow: longer behind, shorter in front"""
    for k, fs in (("R", -1), ("L", 1)):
        s_ = m.tri_of("sleeve" + k)
        c = m.rest[s_].mean(1)
        w = np.interp(c[:, 1], [-SL, -cap, 0], [hem_w, b, b])
        yy = -fs * 4.6 * np.sin(np.pi * np.clip(c[:, 0] / w, -1, 1))
        ke = np.radians(elbow) / 26.0 * np.exp(-((c[:, 1] + cap + at * (SL - cap)) / width) ** 2)
        m.rest[s_, :, 1] = c[:, 1:2] + (m.rest[s_, :, 1] - c[:, 1:2]) * (1 + ke * yy)[:, None]


def hanger_caps(m, ra=1.0, rb=1.7, inset=2.0, sq=0.5):
    zz = m.X0[edge_ids(m.res, "back", "shR")]
    a_, b_ = zz[-1], zz[0]                                        # neck end, shoulder end
    for sg in (1, -1):
        m.caps.append([sg * (a_[0] - 1.5), 0.3, a_[2] - ra - 0.35, ra, sg * (b_[0] - inset), 0.0, b_[2] - rb - 0.25, rb, sq])


def DUMMY_SHOULDER(x):
    """height of the shoulder seam once a coat has settled on the padded dummy"""
    from scipy.interpolate import PchipInterpolator
    f = PchipInterpolator([0, 5, 8.8, 11.2, 14.2, 17.2, 20.1, 22.8, 32], [-1.0, -1.0, -1.35, -2.0, -2.95, -3.85, -4.65, -5.5, -8.3])
    return f(np.clip(np.abs(x), 0, 32))


def overcoat(name, S, W, L, h=1.0, ext=2.6, brk=-45.0, roll_top=7.2, buttons=(-45.6, -57.6, -69.6), btn_x=0.0,
             lapel_w=9.7, gorge_y=-3.8, notch_at=6.4, notch_c=3.9, notch_ang=36, lap_ang=-31, lap_top=4.3,
             cap=21.5, arm_drop=25.0, hem_w=14.6, seed=1, arm_deg=9.0, flare=3.0, elbow=13.0, front_drop=1.5, on="hanger",
             sh=0.405, fall_cb=5.8, waist=0.8, tacks=(), density=0.55, bend=1.1e-4, shear=90, over_right=True, crease=0.012, limp=0.82):
    g = Garment(name)
    hw = W / 2
    nb, sn = 8.8, 2.3
    sp = np.array([sh * W, -2.7])
    ap = np.array([hw, sp[1] - arm_drop])
    arm = bez(ap, ap + [-5.0, 0.3], sp + [-2.0, -10.5], sp)
    side = spline([[hw + flare, -L + 0.3], [hw + 0.45 * flare, -0.67 * L], [hw - waist, -47], [hw - 0.3, -34], ap])
    # ---- front with lapel wing, drawn for the image-right side
    B = np.array([-ext, brk])
    top = np.array([roll_top, sn + 0.4])
    u = (top - B) / np.linalg.norm(top - B)
    n = np.array([u[1], -u[0]])                                  # towards the body
    refl = lambda p: p - 2 * ((p - B) @ n)[..., None] * n
    R = B + u * ((gorge_y - brk) / u[1])                         # roll line meets the gorge
    ga = np.radians(lap_ang)
    Q = R + notch_at * np.array([np.cos(ga), np.sin(ga)]) * [1, 1.15]
    Pk = Q + lap_top * np.array([np.cos(ga), np.sin(ga)])
    Pk = Pk + n * (lapel_w - (Pk - B) @ n)                       # keep the lapel at its nominal width
    Cc = Q + notch_c * np.array([np.cos(np.radians(notch_ang)), np.sin(np.radians(notch_ang))])
    lap_edge = bez(Pk, Pk + (B - Pk) * 0.30 + n * 1.1, Pk + (B - Pk) * 0.72 + n * 1.2, B + [0.0, 0.0], 50)
    Lf = L + front_drop
    hem = bez([-ext, -Lf], [hw * 0.4, -Lf], [hw * 0.75, -L - 0.2], [hw + flare, -L + 0.3])
    neck = bez([nb, sn], [nb - 0.7, 0.6], R + [1.2, 1.8], R)
    gor, notch = line(R, refl(Q)), line(refl(Q), refl(Pk))
    edge_l = refl(lap_edge)
    fr = [("hem", hem), ("side", side), ("arm", arm), ("sh", line(sp, [nb, sn])), ("neck", neck), ("gorge", gor),
          ("notch", notch), ("lapel", edge_l), ("front", line(B, [-ext, -Lf]))]
    # the roll is meshed as a few narrow strips so the fold stays round and straight
    rf = 0.45
    lines = {}
    for i, d in enumerate((-1.02, -0.51, 0.0, 0.51, 1.02)):
        a0, a1 = 3.0 if d else 0.0, 0.8 if d else 0.0
        lines[f"roll{i}"] = line(B + u * a0 + n * d, R - u * a1 + n * d)
    g.add(Panel("frontR", fr, lines=lines))
    g.add(Panel("frontL", [(k, mirror(c)) for k, c in fr[::-1]], lines={k: mirror(c) for k, c in lines.items()}))
    nbk = bez([nb, sn], [nb - 1.8, 0.45], [4.2, 0.0], [0, 0])
    bh = bez([-(hw + flare), -L + 0.3], [-hw * 0.6, -L], [hw * 0.6, -L], [hw + flare, -L + 0.3])
    g.add(Panel("back", [("hem", bh), ("sideR", side), ("armR", arm), ("shR", line(sp, [nb, sn])),
                         ("neck", join(nbk, mirror(nbk))), ("shL", line([-nb, sn], sp * [-1, 1])),
                         ("armL", mirror(arm)), ("sideL", mirror(side))]))
    A = length(arm)
    b = solve_bicep(A * 1.04, cap)
    SL = S - float(np.hypot(*sp))
    capc = cap_curve(b, cap)
    und = bez([-b, -cap], [-b + 1.4, -cap - 10], [-hem_w - 1.0, -SL + 18], [-hem_w, -SL])
    for s in "RL":
        g.add(Panel("sleeve" + s, [("capL", capc), ("underL", und), ("hem", line([-hem_w, -SL], [hem_w, -SL])),
                                   ("underR", mirror(und)), ("capR", mirror(capc))], lines={"mid": line([0, 0], [0, -SL])}))
        g.sew(("sleeve" + s, "underL"), ("sleeve" + s, "underR"), True)
    # ---- collar in (round-the-neck, up-and-over) coordinates
    ln, lb = length(neck), length(nbk)
    TT = ln + lb
    wid = notch_at + notch_c
    # where the ridge runs in those coordinates (share of the section taken by the stand)
    fr_ = lambda t: np.interp(np.abs(t), [0, lb * 0.55, lb, lb + 0.55 * ln, TT], [0.375, 0.36, 0.30, 0.16, 0.02])
    tt = np.linspace(-TT + 1.2, TT - 1.2, 80)
    cl = {f"ridge{i}": np.stack([tt, fr_(tt) * wid + d], 1) for i, d in enumerate((-0.5, 0.0, 0.5, 1.0))}
    for k in cl:
        q = cl[k]
        cl[k] = q[(q[:, 1] > 0.6)]
    g.add(Panel("collar", [("nL", line([-TT, 0], [-lb, 0])), ("nB", line([-lb, 0], [lb, 0])), ("nR", line([lb, 0], [TT, 0])),
                           ("gR", line([TT, 0], [TT, notch_at])), ("eR", line([TT, notch_at], [TT, wid])),
                           ("out", line([TT, wid], [-TT, wid])), ("eL", line([-TT, wid], [-TT, notch_at])),
                           ("gL", line([-TT, notch_at], [-TT, 0]))], lines=cl))
    for s in "RL":
        g.sew(("front" + s, "side"), ("back", "side" + s))
        g.sew(("front" + s, "sh"), ("back", "sh" + s))
    # armholes: front half is capL on the right sleeve and capR on the left one
    g.sew(("frontR", "arm"), ("sleeveR", "capL"), True)
    g.sew(("back", "armR"), ("sleeveR", "capR"), False)
    g.sew(("frontL", "arm"), ("sleeveL", "capR"), True)
    g.sew(("back", "armL"), ("sleeveL", "capL"), False)
    g.sew(("collar", "nB"), ("back", "neck"), True)
    g.sew(("collar", "nR"), ("frontR", "neck"), False)
    g.sew(("collar", "nL"), ("frontL", "neck"), False)
    g.sew(("collar", "gR"), ("frontR", "gorge"), False)
    g.sew(("collar", "gL"), ("frontL", "gorge"), False)

    m = Model(name, g, h, seed)
    m.on = on
    r = m.res
    # ------------------------------------------------------------ start shape
    if on == "dummy":
        dep = lambda z: np.interp(z, [-L, -75, -50, -24, -10, 5], [11.0, 12.2, 12.6, 14.0, 12.6, 9.5])
    else:
        dep = lambda z: np.interp(z, [-L, -80, -50, -30, -10, 5], [8.0, 8.6, 9.2, 9.6, 8.6, 8.0])
    zk = sorted({-L: hw + flare, -0.67 * L: hw + 0.45 * flare, -47: hw - waist, -34: hw - 0.3, ap[1]: hw, 10: hw}.items())
    hwf = lambda z: np.interp(z, [a for a, _ in zk], [b_ for _, b_ in zk])
    sh3 = DUMMY_SHOULDER if on == "dummy" else None
    tor = Torso(hwf, dep, shoulder_fn(nb, sn, sp), over=11.5 if on == "dummy" else 8.5, sh3=sh3,
                level=(-26.0, 2.25, 1.5, 1.9) if on == "dummy" else None)
    lay = 0.32

    def front(uv, sg):
        p = uv * [sg, 1]
        q, hgt, d = fold_map(p, B, u, n, rf)
        along = (p - B) @ u
        fade = smooth(-2.5, 3.0, along)
        use = (p[:, 1] > brk - 3) & (d < rf * 1.6)
        q = np.where(use[:, None], q, p)
        hgt = np.where(use, hgt, 0) * fade
        P0, N = tor.frame(q[:, 0], q[:, 1], -1)
        P0 = P0 + N * hgt[:, None]
        off = lay * (1 - smooth(ext, ext + 9, np.abs(P0[:, 0])))
        top_ = (sg > 0) == over_right
        P0[:, 1] += (-off if top_ else off)
        if top_:                                     # and over the other lapel where the two cross
            P0[:, 1] -= 2.4 * rf * (1 - smooth(4.5, 12, np.abs(P0[:, 0]))) * smooth(brk - 13, brk - 3, P0[:, 2]) * (1 - smooth(brk + 19, brk + 29, P0[:, 2]))
        return P0 * [sg, 1, 1]

    m.P["frontR"] = front(r["meshes"]["frontR"]["uv"], 1)
    m.P["frontL"] = front(r["meshes"]["frontL"]["uv"], -1)
    m.P["back"] = tor(*r["meshes"]["back"]["uv"].T, 1)
    m.flip |= {"back", "collar"}            # the collar's visible side continues the inside of the coat, like the lapel facing
    neck_ring(m, tor)
    body = body_verts(m, ("frontR", "frontL", "back"))
    set_sleeves(m, body, SL, arm_deg, 6.6, 4.6, 3.8, bend=3.0)
    m.P["collar"] = _collar(m, body, TT, ln, lb, notch_at, wid, tor, Cc, rf, fr_, fall_cb, nb, sn)
    m.rest3d |= {"collar"}
    m.weld()
    curve_sleeves(m, SL, cap, b, hem_w, elbow)
    if on == "dummy":
        away = lambda sg: (lambda c: smooth(2.0, 7.0, np.where(c[:, 1] > brk - 6, (c * [sg, 1] - B) @ n, 9.0)))
        m.tailor(["frontR"], away(1)); m.tailor(["frontL"], away(-1)); m.tailor(["back"])
    m.grow(0.003, 17.0, seed, ("front", "back"))
    m.grow(0.006, 8.0, seed + 1, ("sleeve",))
    for i, k in enumerate("RL"):
        m.slack("sleeve" + k, crease, -cap - 0.33 * (SL - cap), 9.0, seed + 10 + i)

    # ------------------------------------------------------------ stiffness, weight, memory
    for k in ("frontR", "frontL"):
        s = m.tri_of(k)
        c = m.uvt(k) * ([1, 1] if k == "frontR" else [-1, 1])
        d = (c - B) @ n
        lap = (c[:, 1] > brk) & (d < 0)
        b_ = np.where(lap, 4.0, 1.6 - 0.8 * smooth(-50, -72, c[:, 1]))
        b_ = np.where((np.abs(d) < 1.2) & (c[:, 1] > brk - 1), 3.0, b_)
        b_ = np.where(c[:, 0] < 3.5, np.maximum(b_, 2.0), b_)          # facing down the front edge
        b_ = np.where(c[:, 1] < -L + 4.5, np.maximum(b_, 1.6), b_)     # hem
        b_ = np.where((c[:, 1] > -22) & (c[:, 0] > 9), 2.2, b_)        # chest canvas
        m.bend[s] = b_
        mo = 0.85 - (0.85 - limp) * smooth(-52, -74, c[:, 1])          # below the hips the cloth hangs free
        mo = np.where((d < 1.3) & (c[:, 1] > brk - 2), 0.92, mo)
        m.mould[s] = mo
    s = m.tri_of("back"); c = m.uvt("back")
    m.bend[s] = np.where(c[:, 1] < -L + 4.5, 2.5, 1.2) + 0.8 * smooth(-14, -4, c[:, 1])
    m.mould[s] = 0.85 - (0.85 - limp) * smooth(-52, -74, c[:, 1])
    for k in "RL":
        s = m.tri_of("sleeve" + k); c = m.uvt("sleeve" + k)
        m.bend[s] = np.where(c[:, 1] < -SL + 4.5, 2.4, 0.7) + 1.2 * smooth(-7, -1, c[:, 1])
        m.mass[s] = 0.85
        m.mould[s] = 0.5
    s = m.tri_of("collar")
    c = m.uvt("collar")
    m.bend[s] = 4.0 - 2.4 * smooth(0.06, 0.22, c[:, 1] / wid - fr_(c[:, 0]))
    m.mould[s] = 1.0
    m.mass[s] = 1.0 + 2.5 * smooth(0.06, 0.22, c[:, 1] / wid - fr_(c[:, 0]))      # pressed down on to the shoulder
    m.meta.update(S=S, W=W, L=L, SL=SL, sp=sp, ap=ap, nb=nb, sn=sn, B=B, u=u, n=n, R=R, Q=Q, Pk=Pk, Cc=Cc, ext=ext, brk=brk,
                  buttons=buttons, btn_x=btn_x, TT=TT, lb=lb, ln=ln, wid=wid, hem_w=hem_w, b=b, cap=cap, notch_at=notch_at,
                  flare=flare, hw=hw, arm_deg=arm_deg, rf=rf, Lf=Lf, lap_edge=lap_edge, edge_l=edge_l, side=side, arm=arm,
                  hem=hem, neck=neck, gor=gor, notch=notch, capc=capc, und=und, ridge=fr_)
    hanger_caps(m)
    m.ring_ids = np.unique(edge_ids(r, "collar", "nB"))
    m.buttons = [("frontR", "frontL", x, y) for y in buttons for x in ({btn_x, -btn_x} if ext > 5 else {btn_x})]
    m.tacks = [("frontR", "frontL", 0.0, y) for y in tacks]
    m.fab = dict(density=density, bend=bend, warp=4000, weft=3500, shear=shear, thick=0.45)
    m.check()
    return m


def _collar(m, body, TT, ln, lb, notch_at, wid, tor, Cc, rf, ridge, fall_cb, nb, sn):
    """Loft: seam to the neck -> up the stand -> over the ridge -> down the fall, which follows the
    shoulders because its points are looked up on the coat itself."""
    from scipy.interpolate import PchipInterpolator
    r = m.res
    uvc = r["meshes"]["collar"]["uv"]
    ec = r["meshes"]["collar"]["edges"]
    ids = np.concatenate([ec["nL"], ec["nB"][1:], ec["nR"][1:]])
    tau = uvc[ids, 0]
    N = body[vid(r, "collar", ids)]
    at = lambda t: np.array([np.interp(t, tau, N[:, k]) for k in range(3)])
    gor = np.array(r["meshes"]["frontR"]["edges"]["gorge"])
    G = m.P["frontR"][gor]                                        # ridge -> notch, on the folded lapel
    gs = np.linspace(0, notch_at, len(G))
    ns = 61
    base, dd, rad = m._ring

    def on_body(x, y, side, off):
        p, nn = tor.frame(np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(y, float)), side)
        return pull(p, base, dd, rad) + nn * np.reshape(off, (-1, 1))

    C3 = on_body(Cc[0], Cc[1], -1, 2 * rf)[0]
    sv = np.linspace(0, wid, ns)

    def section_end():
        a = np.stack([np.interp(sv, gs, G[:, k]) for k in range(3)], 1)
        f = np.clip((sv - notch_at) / (wid - notch_at), 0, 1)[:, None]
        return np.where((sv > notch_at)[:, None], G[-1] * (1 - f) + C3 * f, a)

    def section(N0, F, fall, share):
        """seam N0, ridge F, then the fall along points lying on the coat. The ridge sits at `share`."""
        up = (F - N0) / (np.linalg.norm(F - N0) + 1e-9)
        a = join(np.array([N0, F - up * 0.5]))
        d1 = fall[0] - F; d1 /= np.linalg.norm(d1)
        arc = bez(F - up * 0.5, F + up * 0.15, F + up * 0.15 + d1 * 0.5, F + d1 * 0.9, 14)
        k = int(np.argmin(np.linalg.norm(arc - F, axis=1)))
        s1 = join(a, arc[:k + 1])
        tail = spline(np.vstack([arc[-1], fall]), 40)
        s2 = join(arc[k:], tail)
        n1 = max(2, int(round(share * (ns - 1))))
        return np.vstack([resample(s1, n1)[:-1], resample(s2, ns - 1 - n1)])

    sh = tor.sh
    o1 = np.array([0.62, 0.52, 0.48, 0.45])
    mid = lb + 0.55 * ln
    Nm, Ns, Nh, Nc = at(mid), at(lb), at(lb * 0.55), at(0.0)
    RR = G[0]
    st = [
        (TT, section_end()),
        (mid, section(Nm, 0.5 * (RR + Ns + [-0.9, 0.2, 2.5]) + [-0.1, -0.35, 0.0],
                      on_body([nb + 0.6, nb + 2.2, nb + 3.7, nb + 5.0], [-0.9, -1.4, -1.9, -2.4], -1, o1), ridge(mid))),
        (lb, section(Ns, Ns + [-0.55, 0.15, 2.6],
                     on_body([nb + 1.4, nb + 2.8, nb + 4.2, nb + 5.3], sh(np.array([nb + 1.4, nb + 2.8, nb + 4.2, nb + 5.3])) - 0.05, -1, o1), ridge(lb))),
        (lb * 0.55, section(Nh, Nh + [-0.25, 0.25, 3.2],
                            on_body([5.8, 6.7, 7.6, 8.4], [0.0, -1.5, -3.0, -4.2], 1, o1), ridge(lb * 0.55))),
        (0.0, section(Nc, Nc + [0, 0.35, 3.45], on_body([0, 0, 0, 0], [-0.9, -2.5, -4.1, -fall_cb], 1, o1), ridge(0))),
    ]
    full = [(-t, s * [-1, 1, 1]) for t, s in st[:-1]] + [st[-1]] + st[:-1][::-1]
    ts = np.array([t for t, _ in full]); o = np.argsort(ts)
    f = PchipInterpolator(ts[o], np.stack([full[i][1] for i in o]), axis=0)
    Q = f(uvc[:, 0])                                              # (n, ns, 3)
    j = np.clip(uvc[:, 1] / wid, 0, 1) * (ns - 1)
    j0 = np.minimum(j.astype(int), ns - 2); w = (j - j0)[:, None]
    k = np.arange(len(uvc))
    out = Q[k, j0] * (1 - w) + Q[k, j0 + 1] * w
    on = np.concatenate([ec["nL"], ec["nB"], ec["nR"]])
    out[on] = body[vid(r, "collar", on)]
    for e, F in (("gR", "frontR"), ("gL", "frontL")):
        out[np.array(ec[e])] = m.P[F][np.array(r["meshes"][F]["edges"]["gorge"])]
    return out


def _closed(name, *a, **k):
    from jackets import closed
    return closed(name, *a, **k)


# reach centre back - shoulder - cuff, width armpit to armpit, back length (cm)
SPECS = {
    "camel-overcoat": lambda h=1.0, on="hanger": overcoat("camel-overcoat", 87, 56, 106, h, on=on, tacks=(-84, -98)),
    "green-plaid": lambda h=1.0, on="hanger": overcoat("green-plaid", 86, 57, 89, h, on=on, seed=4, brk=-43.0, buttons=(-43.6, -55.0, -66.4), tacks=(-78,),
                                                      lapel_w=9.2, flare=3.4),
    "charcoal-herringbone": lambda h=1.0, on="hanger": overcoat("charcoal-herringbone", 88, 55, 110, h, on=on, seed=7, brk=-41.0, buttons=(-41.6, -54.2, -66.8),
                                                               tacks=(-82, -98), lapel_w=10.4, flare=2.6, waist=1.4),
    "navy-peacoat": lambda h=1.0, on="hanger": overcoat("navy-peacoat", 85, 56, 79, h, on=on, seed=9, ext=9.2, brk=-37.0, roll_top=7.4, lapel_w=12.4,
                                                       buttons=(-39.5, -51.0, -62.5), btn_x=6.6, notch_at=7.0, notch_c=5.0, lap_top=5.4, tacks=(-72,), flare=2.0),
    "denim-sherpa": lambda h=1.0, on="hanger": _closed("denim-sherpa", 84, 57, 64, h, on, "collar", ext=2.2, buttons=(-15, -26, -37, -48, -58), flare=-1.2, waist=0.2,
                                                       hem_w=12.6, seed=12, density=0.50, bend=0.9e-4),
    "olive-parka": lambda h=1.0, on="hanger": _closed("olive-parka", 87, 61, 88, h, on, "hood", ext=2.6, buttons=(-14, -28, -42, -56, -70), flare=2.2, waist=1.0,
                                                      hem_w=14.2, seed=15, density=0.42, bend=0.7e-4, grow=0.008),
    # children: drawn in a grown-up's centimetres, 4/3 of the real size (see KID)
    "navy-duffle": lambda h=1.0, on="hanger": _closed("navy-duffle", 80, 61, 76, h, on, "hood", ext=2.6, buttons=(-16, -30, -44, -58), flare=2.6, waist=0.4,
                                                      hem_w=14.6, seed=18, hood=(35.0, 5.0), crown=-0.4, tip=-0.7, size=1.10),
    "yellow-raincoat": lambda h=1.0, on="hanger": _closed("yellow-raincoat", 80, 62, 78, h, on, "hood", ext=2.8, buttons=(-15, -28, -41, -54), flare=4.5, waist=0.0,
                                                          hem_w=15.2, seed=21, hood=(36.0, 5.0), crown=1.0, tip=0.8, size=1.16, density=0.40, bend=1.0e-4, grow=0.008),
}
KID = 0.75
CHILDREN = {"navy-duffle", "yellow-raincoat"}
