"""Hang a Model on its hanger: drape it with the cloth solver, coarse mesh first, then fine."""
from __future__ import annotations

import time

import numpy as np

from drape import Sim, angles
from mesher import panel_ids, vid


def nearest(m, panel, pts, k=1):
    """welded ids of the k panel vertices nearest to flat points"""
    from scipy.spatial import cKDTree
    uv = m.res["meshes"][panel]["uv"]
    _, j = cKDTree(uv).query(np.atleast_2d(pts), k=k)
    return vid(m.res, panel, np.asarray(j).reshape(len(np.atleast_2d(pts)), -1))


def make_sim(m, X, fab, threads=None):
    """fab: density kg/m2, bend N*m, warp/weft/shear N/m, thick cm"""
    s = Sim(m.T, m.rest / 100, X / 100, density=fab["density"], bend=fab["bend"], k_warp=fab.get("warp", 2500.),
            k_weft=fab.get("weft", 2000.), k_shear=fab.get("shear", 120.), compress=fab.get("compress", 0.3),
            thickness=fab["thick"] / 100, bend_scale=m.bend, mass_scale=m.mass, tri_scale=m.tri_scale, threads=threads)
    # pressed and moulded cloth remembers (part of) the curve it starts with
    ang0 = angles(m_x(s, m.X0) / 100, s.H)
    k = 0.5 * (m.mould[s.Htri[:, 0]] + m.mould[s.Htri[:, 1]])
    s.th0 = ang0 * k
    s.cap = np.array([[c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8] * 100, 0, 0] for c in m.caps], float) / 100 if m.caps else np.zeros((0, 11))
    return s


def m_x(s, x):
    return np.ascontiguousarray(x[s.perm], np.float64)


def side_pull(m, s, deg, body=0.0, lift=None):
    """gravity, plus the small sideways pull that keeps the sleeves clear of the body"""
    n = m.res["n"]
    acc = np.tile([0, 0, -9.81], (n, 1)).astype(float)
    for s_, sg in (("R", 1), ("L", -1)):
        for p in m.names:
            if p.startswith(("sleeve", "cuff")) and p.endswith(s_):
                acc[panel_ids(m.res, p), 0] = sg * 9.81 * np.tan(np.radians(deg))
    if body:
        for p in m.names:
            if p.startswith(("front", "back")):
                i = panel_ids(m.res, p)
                x = m.X0[i, 0]
                w = np.clip((np.abs(x) - 8) / 18, 0, 1)
                acc[i, 0] += np.sign(x) * 9.81 * body * w
    s.set_vertex("acc", acc)
    return acc


def anneal(m, s, phases, dt=1 / 4000, log=0, **k):
    """phases: (seconds, bend multiplier, damping, inner pressure Pa). Stiff first, so cloth folds in
    broad natural waves, then down to its true stiffness."""
    base = s.hcomp.copy()
    for sec, bm, damp, pr in phases:
        s.hcomp[:] = base / bm
        s.pressure = np.full(s.n, pr) if np.isscalar(pr) and pr else (None if np.isscalar(pr) else pr[s.perm])
        s.run(sec, dt=dt, damp=damp, log=log, **k)
    s.hcomp[:] = base
    s.pressure = None


def button_springs(m, pairs, L0=0.5, k=5, comp=1e-5):
    """pairs: (panel a, panel b, x, y): hold two layers together the way a button does"""
    from scipy.spatial import cKDTree
    ii, jj = [], []
    for pa, pb, x, y in pairs:
        a, b = nearest(m, pa, [[x, y]], k)[0], nearest(m, pb, [[x, y]], k)[0]
        _, q = cKDTree(m.X0[b][:, [0, 2]]).query(m.X0[a][:, [0, 2]])
        ii += list(a); jj += list(b[q])
    return ii, jj, np.full(len(ii), L0 / 100), comp


_SDF = {}


def drape(m, threads=None, q=1.0, log=0, arm_pull=8.0, fill=1.0, arms=None, seed=3, dt=1 / 4000):
    """Drape a Model where m.on says: on its hanger, or on the tailor's dummy."""
    import dummy

    r = m.res
    s = make_sim(m, m.X0, m.fab, threads)
    on = m.on
    side_pull(m, s, arm_pull if on == "hanger" else 0.0, body=0.05 if on == "hanger" else 0.0)
    if len(getattr(m, "ring_ids", [])):
        s.pin(m.ring_ids, m.X0[m.ring_ids] / 100, 0.0 if on == "hanger" else m.ring_comp)
    for ids, tgt, comp in m.pins:
        s.pin(ids, np.asarray(tgt) / 100, comp)
    ii, jj, l0, cc = [], [], [], []
    for pairs, comp in ((m.buttons, 1e-5), (m.tacks, 4e-4)):
        if pairs:
            a, b, L, _ = button_springs(m, pairs, L0=getattr(m, "button_gap", 0.5))
            ii += a; jj += b; l0 += list(L); cc += [comp] * len(a)
    if ii:
        s.springs(ii, jj, l0, np.array(cc))
    pr = np.zeros(r["n"])
    sl = np.zeros(r["n"], bool)
    for k in m.names:
        if k.startswith(("sleeve", "cuff")):
            sl[panel_ids(r, k)] = True
    pr[sl] = fill
    if on == "dummy":
        if "body" not in _SDF:
            _SDF["body"] = dummy.body_sdf()
            for a in "RL":
                _SDF[a] = dummy.arm_sdf(a)
        phi, org, h = _SDF["body"]
        pads = dummy.PADS if getattr(m, "pads", True) else []
        s.cap = np.array([[sg * c[0], c[1], c[2], c[3], sg * c[4], c[5], c[6], c[7], c[8] * 100, 0, 0] for c in pads for sg in (1, -1)], float) / 100 if pads else np.zeros((0, 11))
        s.add_sdf(phi / 100, org / 100, h / 100, 0.35)
        for a in "RL":
            phi, org, h = arms[a] if arms else _SDF[a]
            mine = np.zeros(r["n"], bool)
            for k in m.names:
                if k.startswith(("sleeve", "cuff")) and k.endswith(a):
                    mine[panel_ids(r, k)] = True
            s.add_sdf(phi / 100, org / 100, h / 100, 0.32, skip=~mine)
        s.sdf_off = 0.06

        def grow(sim, t, t1=0.35 * q):
            sim.sdf_off = 0.06 * max(0.0, 1 - t / t1)
        anneal(m, s, [(0.45 * q, 10, 20, pr * 3)], dt=dt, log=log, hook=grow)
        s.sdf_off = 0.0
    else:
        anneal(m, s, [(0.15 * q, 12, 25, pr * 5)], dt=dt, log=log)
    anneal(m, s, [(0.4 * q, 10, 8, pr * 3), (0.4 * q, 5, 6, pr * 2), (0.4 * q, 2, 5, pr), (0.6 * q, 1, 5, pr * 0.6),
                  (0.6 * q, 1, 14, pr * 0.6)], dt=dt, log=log)
    su, sv = s.strain()
    print("strain % (1/50/99): across", (np.percentile(su, [1, 50, 99]) * 100).round(2), "along",
          (np.percentile(sv, [1, 50, 99]) * 100).round(2), flush=True)
    m.sim = s
    return s.pos() * 100
