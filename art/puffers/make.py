"""Driver for the padded and fleece coats. Heavy steps go through the hardware queue.

   python make.py solve <id> [threads] [resume=N]   sew, fill and hang the coat  -> build/<id>/cloth.pkl
   python make.py scene <id> [k=v ...]      write the Blender scene              -> build/<id>/<id>.json
   python make.py render <id> [threads]     run Blender on it                    -> build/<id>/hung.exr
   python make.py finish <id>               cut-out picture + garments.json
   ... and the same coat on the tailor's dummy:
   python make.py wear <id> [threads]       -> build/<id>/worn.pkl
   python make.py wornscene <id>            -> build/<id>/<id>_worn.json
   python make.py render <id>_worn [threads]
   python make.py wornfinish <id>           public/closet/worn/<id>.jpg + garments.json
"""
from __future__ import annotations

import os
import pickle
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(1, os.path.join(HERE, "..", "garments"))
BUILD = os.path.join(HERE, "build")
BLENDER = "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"


def path(gid, *p):
    os.makedirs(os.path.join(BUILD, gid), exist_ok=True)
    return os.path.join(BUILD, gid, *p)


def solve(gid, threads=6, hs=None, resume=0, worn=False):
    from power import full_speed
    full_speed()
    import looks
    c = looks.coat(gid, **(dict(on="dummy", **looks.SHEET[gid].get("worn", {})) if worn else {}))
    tag = "worn_" if worn else ""

    def save(lev, m, X):
        import preview
        pickle.dump((m, X, c._nk), open(path(gid, f"{tag}level{lev}.pkl"), "wb"))
        preview.sheet(path(gid, f"{tag}level{lev}.png"), [(X, m.T[s], col) for l, col in ((0, (.75, .75, .75)), (1, (.45, .55, .7)), (2, (.6, .5, .4)))
                                                     for s in [m.layer == l] if s.any()], ppcm=9)
    res = [pickle.load(open(path(gid, f"{tag}level{i}.pkl"), "rb")) for i in range(resume)] or None
    m, X = c.hang(threads=threads, hs=hs or looks.SHEET[gid]["hs"], save=save, resume=res)
    pickle.dump((m, X), open(path(gid, "worn.pkl" if worn else "cloth.pkl"), "wb"))


def add_studio(sc, gid, what):
    """the other artist's set, exactly as it is: wall, floor, lamps (and the dummy)"""
    import json
    subprocess.run([sys.executable, os.path.join(HERE, "studioset.py"), what, path(gid)], check=True, stdout=subprocess.DEVNULL)
    J, A = json.load(open(path(gid, "set.json"))), np.load(path(gid, "set.npz"))
    for k in A.files:
        sc.arr["set_" + k] = A[k]
    for n, s in J["materials"].items():
        s = dict(s, theirs=True)
        if s.get("tex"):
            s["tex"] = "set_" + s["tex"]
        sc.mats["set_" + n] = s
    for o in J["objects"]:
        o = dict(o, name="set_" + o["name"], mats=["set_" + x for x in o["mats"]])
        for k in ("v", "t", "mi", "cm", "tex", "p", "col", "n"):
            if o.get(k):
                o[k] = "set_" + o[k]
        sc.objs.append(o)
    sc.extra = dict(center_z=J["center_z"], light=J["light"])
    return J


def scene(gid, **over):
    import dress
    import looks
    L = looks.SHEET[gid]
    m, X = pickle.load(open(path(gid, "cloth.pkl"), "rb"))
    c = looks.coat(gid)
    sc, info = dress.dress(c, m, X, path(gid), {**L["color"], **over}, name=gid)
    lo, hi = info["lo"], info["hi"]
    add_studio(sc, gid, "room")                                    # lit in the same room as the worn pictures; the camera does not see it
    if "bounces" in L:
        sc.extra["diffuse_bounces"] = L["bounces"]
    w = sc.arr["set_wall_v"]
    w[:, 1] = max(w[0, 1], hi[1] + 1.5)                            # a hood needs a little more room behind
    f = sc.arr["set_floor_v"]
    f[f[:, 1] > 0, 1] = w[0, 1]
    pad = 0.35
    side = pad + L.get("room", 0)
    x0, x1, z0, z1 = lo[0] - side, hi[0] + side, lo[2] - pad, hi[2] + pad
    pp = L["tall"] / (z1 - z0)
    x1 = x0 + np.ceil((x1 - x0) * pp) / pp
    un = ["set_wall", "set_floor"]
    sc.view("hung", (x0, x1, z0, z1), pp * 2, "hung.exr", unseen=un)
    sc.view("neck", (-15, 15, -20, hi[2] + .3), pp * 2, "neck.exr", unseen=un)
    sc.view("side", (lo[0] - .3, lo[0] + 24, lo[2] - .3, lo[2] + 26), pp * 2, "side.exr", unseen=un)
    sc.save()
    px = lambda p: [round(float((p[0] - x0) * pp), 1), round(float((z1 - p[2]) * pp), 1)]
    meta = dict(id=gid, **{"for": L["kind"]}, title=L["title"], color=L["color"]["shell"], cm=dress.measure(c, m, X), worn=None,
                hung=dict(file=f"{L['folder']}/{gid}.webp", w=int(round((x1 - x0) * pp)), h=int(round((z1 - z0) * pp)), ppcm=round(float(pp), 3),
                          hook=px(info["rail"]), cuffL=px(info["ends"]["L"]), cuffR=px(info["ends"]["R"])))
    pickle.dump(meta, open(path(gid, "meta.pkl"), "wb"))
    print(meta)


def wornscene(gid):
    """the coat in the other artist's studio: their dummy, wall, lamps and camera"""
    import dress
    import looks
    L = looks.SHEET[gid]
    m, X = pickle.load(open(path(gid, "worn.pkl"), "rb"))
    c = looks.coat(gid, on="dummy", **L.get("worn", {}))
    far = X[:, 1].max() + 0.6                                       # a hood reaches behind the wall: press it flat. The camera looks along y
    if far > 17.6:
        a = 7.0
        X = X.copy()
        k = (17.6 - a) / (far - a)
        t = np.maximum(X[:, 1] - a, 0)
        X[:, 1] = np.minimum(X[:, 1], a) + t * (k + (1 - k) * np.exp(-t / 2.0)) * (17.6 - a) / ((far - a) * (k + (1 - k) * np.exp(-(far - a) / 2.0)))
    sc, info = dress.dress(c, m, X, path(gid), {**L["color"], **L.get("worn_color", {})}, hung=False, name=gid + "_worn")
    J = add_studio(sc, gid, "scene")
    sc.view("worn", J["box"], J["ppcm"], "worn.exr")
    sc.view("top", (-26, 26, -48, 12), 22, "worn_top.exr")
    print(sc.save(), info["lo"].round(1), info["hi"].round(1))


def wornfinish(gid):
    import finish as F
    out = os.path.join(F.PUB, "worn", gid + ".jpg")
    subprocess.run([sys.executable, os.path.join(HERE, "studioset.py"), "finish", path(gid, "worn.exr"), out], check=True)
    from PIL import Image
    w, h = Image.open(out).size
    print(F.record(dict(id=gid, worn=dict(file=f"worn/{gid}.jpg", w=w, h=h))))


def render(gid, threads=8, views="hung", spp=96, scale=1.0):
    name, gid = gid, gid.removesuffix("_worn")
    if name != gid and views == "hung":
        views = "worn"
    subprocess.run([BLENDER, "-b", "--factory-startup", "--python", os.path.join(HERE, "stage.py"), "--", path(gid, name + ".json"),
                    "--views", views, "--spp", str(spp), "--scale", str(scale), "--threads", str(threads)], check=True)


def finish(gid):
    import finish as F
    import looks
    L = looks.SHEET[gid]
    meta = pickle.load(open(path(gid, "meta.pkl"), "rb"))
    im = F.cutout(path(gid, "hung.exr"), os.path.join(F.PUB, L["folder"], gid + ".webp"), 2, **L.get("finish", {}))
    meta["hung"]["w"], meta["hung"]["h"] = im.size
    meta["color"] = F.cloth_colour(im, L["color"]["shell"])
    print(F.record(meta))


if __name__ == "__main__":
    step, a = sys.argv[1], sys.argv[2:]
    if step in ("solve", "wear"):                                # resume=2: keep the first two levels of an earlier run
        solve(a[0], *(int(v) for v in a[1:2]), worn=step == "wear", **{k: eval(v) for k, v in (x.split("=") for x in a[2:])})
    elif step == "wornscene":
        wornscene(a[0])
    elif step == "wornfinish":
        wornfinish(a[0])
    elif step == "scene":
        scene(a[0], **{k: eval(v) if v[0] not in "#" else v for k, v in (x.split("=") for x in a[1:])})
    elif step == "render":
        render(a[0], *(int(v) for v in a[1:2]), **{k: type({"views": "", "spp": 1, "scale": 1.0}[k])(v) for k, v in (x.split("=") for x in a[2:])})
    elif step == "finish":
        finish(a[0])
