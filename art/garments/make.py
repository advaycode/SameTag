"""Driver. Heavy steps go through the hardware queue:
   python make.py drape <id> [threads]        cloth simulation on the dummy  -> build/<id>/drape.npz
   python make.py bare | worn <id>            write the Blender scene
   python make.py hung <id>                   the same coat on a hanger -> build/<id>/hung.json
   python make.py finish-hung <id>            -> public/closet/coats|small/<id>.webp + garments.json
   python make.py finish <id>                 linear render -> public/closet/worn/<id>.jpg + garments.json
"""
from __future__ import annotations

import os

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"          # must be set before cv2 is imported anywhere
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
BUILD = os.path.join(HERE, "build")
PUB = os.path.abspath(os.path.join(HERE, "..", "..", "public", "closet"))


def scene_bare(name="bare"):
    import studio
    from sceneio import Scene
    sc = Scene(name, os.path.join(BUILD, name))
    d = studio.add_dummy(sc)
    studio.add_set(sc)
    sc.view("wall", studio.BOX, studio.PPCM / 4, "wall.exr", hide=d, spp=96)
    sc.view("worn", studio.BOX, studio.PPCM, "worn.exr")
    sc.view("neck", (-24, 24, -22, 14), 26, "neck.exr")
    print(sc.save())


def drape(gid, threads=None, h=0.8, q=0.8):
    import coats
    import hang
    from speed import full_speed
    print("full speed:", full_speed())
    m = coats.SPECS[gid](h, "dummy")
    t = time.time()
    X = hang.drape(m, threads, q, log=1600)
    os.makedirs(os.path.join(BUILD, gid), exist_ok=True)
    np.savez(os.path.join(BUILD, gid, "drape.npz"), X=X, h=h)
    print("draped", gid, m.res["n"], "points", round(time.time() - t), "s")


def scene_worn(gid, npz=None):
    import coats
    import studio
    import wardrobe
    from sceneio import Scene
    a = np.load(npz or os.path.join(BUILD, gid, "drape.npz"))
    m = coats.SPECS[gid](float(a["h"]) if "h" in a else 1.0, "dummy")
    if len(a["X"]) != m.res["n"]:
        raise SystemExit(f"{gid}: the pattern changed since it was draped, run the drape step again")
    sc = Scene("worn", os.path.join(BUILD, gid))
    studio.add_dummy(sc)
    studio.add_set(sc)
    wardrobe.dress(gid, sc, m, a["X"])
    sc.view("worn", studio.BOX, studio.PPCM, "worn.exr")
    sc.view("top", (-26, 26, -48, 12), 22, "top.exr")
    sc.view("mid", (-26, 26, -78, -30), 22, "mid.exr")
    print(sc.save())


def measure(m, X):
    """the finished three-dimensional garment, measured with a tape: (sleeve reach, flat width, back length) in cm"""
    import solid
    M = m.meta
    S = solid.Surface(X, m.T, m.res["puv"][m.C], m.res["pid"], m.names)
    tape = lambda n, pts: float(np.linalg.norm(np.diff(S(n, pts)[0], axis=0), axis=1).sum())
    ln = lambda a, b, k: np.array(a) + np.linspace(0, 1, k)[:, None] * (np.array(b, float) - np.array(a))
    back = tape("back", ln([0, -0.05], [0, -M["L"] + 0.05], 240))
    out = []
    for s, sg in (("R", 1), ("L", -1)):
        out.append(tape("back", ln([0, -0.05], [sg * (M["sp"][0] - 0.05), M["sp"][1] - 0.05], 60)) + tape("sleeve" + s, ln([0, -0.05], [0, -M["SL"] + 0.05], 160)))
    y = M["ap"][1] - 0.6
    x = np.interp(y, M["side"][:, 1], M["side"][:, 0]) - 0.05
    w = tape("back", ln([-x, y], [x, y], 160)) + tape("frontR", ln([0, y], [x, y], 80)) + tape("frontL", ln([-x, y], [0, y], 80))
    return float(np.mean(out)), w / 2, back


TITLES = {"camel-overcoat": "Camel wool overcoat", "green-plaid": "Green and navy check coat", "charcoal-herringbone": "Charcoal herringbone coat",
          "denim-sherpa": "Denim jacket with sherpa collar", "olive-parka": "Olive parka", "navy-peacoat": "Navy peacoat",
          "navy-duffle": "Navy duffle coat", "yellow-raincoat": "Yellow raincoat"}


def record(gid, **k):
    """one entry per garment, rewritten every time a picture lands"""
    import json
    p = os.path.join(HERE, "garments.json")
    d = json.load(open(p)) if os.path.exists(p) else {"bare": None, "garments": []}
    if gid == "bare":
        d["bare"] = k["file"]
    else:
        e = next((g for g in d["garments"] if g["id"] == gid), None)
        if e is None:
            e = {"id": gid, "for": "adult", "title": TITLES[gid], "color": None, "cm": None, "worn": None, "hung": None}
            d["garments"].append(e)
        e.update(k)
        if e["hung"] is None:                                # until the hung picture lands the app keeps its stand-in
            q = os.path.join(HERE, "..", "standin", "garments.json")
            t = json.load(open(q, encoding="utf-8")) if os.path.exists(q) else []
            t = t["garments"] if isinstance(t, dict) else t
            e["hung"] = next((g["hung"] for g in t if g["id"] == gid), None)
        order = list(TITLES)
        d["garments"].sort(key=lambda g: order.index(g["id"]) if g["id"] in order else 99)
    json.dump(d, open(p, "w"), indent=2)


def model(gid):
    import coats
    a = np.load(os.path.join(BUILD, gid, "drape.npz"))
    return coats.SPECS[gid](float(a["h"]), "dummy"), a["X"]


def cloth_colour(m, X, im, box, ppcm):
    """median colour of the fronts as they look in the picture"""
    import solid
    S = solid.Surface(X, m.T, m.res["puv"][m.C], m.res["pid"], m.names)
    M = m.meta
    pts = []
    for s, sg in (("R", 1), ("L", -1)):
        q = np.array([[sg * x, y] for x in np.linspace(5, M["hw"] * 0.72, 14) for y in np.linspace(-0.46 * M["L"], -0.92 * M["L"], 40)])
        pts.append(S("front" + s, q)[0])
    P = np.vstack(pts)
    u = ((P[:, 0] - box[0]) * ppcm).astype(int); v = ((box[3] - P[:, 2]) * ppcm).astype(int)
    c = np.median(im[v, u, :3], 0)
    return "#%02x%02x%02x" % tuple(int(round(x)) for x in c)


def finish(gid):
    import studio
    out = f"{PUB}/worn/{gid}.jpg"
    im = studio.finish(f"{BUILD}/{gid}/worn.exr", f"{BUILD}/bare/wall.exr", out)
    w = dict(file=f"worn/{gid}.jpg", w=im.shape[1], h=im.shape[0])
    if gid == "bare":
        record(gid, file=w["file"])
    else:
        m, X = model(gid)
        s, wd, b = measure(m, X)
        print(gid, "sleeve", round(s, 1), "width", round(wd, 1), "back", round(b, 1), "| pattern", m.meta["S"], m.meta["W"], m.meta["L"])
        record(gid, cm=dict(sleeve=round(s), width=round(wd), back=round(b)), color=cloth_colour(m, X, im, studio.BOX, studio.PPCM), worn=w)
    print("wrote", out, os.path.getsize(out) // 1024, "kB")


def finish_hung(gid):
    import json

    import coats
    import hung
    kid = gid in coats.CHILDREN
    f = f"{'small' if kid else 'coats'}/{gid}.webp"
    im = hung.cutout(f"{BUILD}/{gid}/hung.exr", f"{BUILD}/bare/wall.exr", f"{PUB}/{f}")
    q = json.load(open(f"{BUILD}/{gid}/hung.json"))["hung"]
    m, X = model(gid)
    s, wd, b = (v * (coats.KID if kid else 1) for v in measure(m, X))
    k = dict(hung=dict(file=f, w=im.shape[1], h=im.shape[0], ppcm=q["ppcm"], hook=q["hook"], cuffL=q["cuffL"], cuffR=q["cuffR"], hanger=True))
    if kid:
        c = np.median(im[(im[..., 3] > 250)][:, :3].astype(float), 0) if gid == "navy-duffle" else front_colour(im, q)
        k.update({"for": "child", "cm": dict(sleeve=round(s), width=round(wd), back=round(b)), "color": "#%02x%02x%02x" % tuple(int(round(v)) for v in c)})
        print(gid, "sleeve", round(s, 1), "width", round(wd, 1), "back", round(b, 1), "| pattern", *[round(m.meta[v] * coats.KID, 1) for v in "SWL"])
    record(gid, **k)
    print("wrote", f, im.shape[1], "x", im.shape[0], os.path.getsize(f"{PUB}/{f}") // 1024, "kB")


def front_colour(im, q):
    """median colour of the lower front, well lit"""
    h, w = im.shape[:2]
    c = im[int(h * 0.55):int(h * 0.9), int(w * 0.33):int(w * 0.67)]
    return np.median(c[c[..., 3] > 250][:, :3].astype(float), 0)


if __name__ == "__main__":
    step, a = sys.argv[1], sys.argv[2:]
    if step == "bare":
        scene_bare()
    elif step == "drape":
        drape(a[0], int(a[1]) if len(a) > 1 else None, *(float(x) for x in a[2:4]))
    elif step == "worn":
        scene_worn(*a)
    elif step == "hung":
        import hung
        for g in a:
            hung.scene(g)
    elif step == "finish-hung":
        for g in a:
            finish_hung(g)
    elif step == "finish":
        for g in a:
            finish(g)
