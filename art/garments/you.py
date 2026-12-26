"""The coats once more, on somebody else.

In the practice closet nobody sends a photo, so a second dummy stands in for the visitor: another
form, another room, turned a little to the window. Same cloth, same light, same camera as the first.

   python you.py scene <id> ...      a copy of the finished scene in other colours -> build/you/<id>.json
   python you.py finish <id> ...     linear render -> public/closet/you/<id>.jpg

`bare` comes first: its empty wall (view `wall`) sets the wall colour of all the others.
"""
from __future__ import annotations

import os

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"          # must be set before cv2 is imported anywhere
import json
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
BUILD = os.path.join(HERE, "build")
PADDED = os.path.join(HERE, "..", "puffers", "build")
YOU = os.path.join(BUILD, "you")
PUB = os.path.abspath(os.path.join(HERE, "..", "..", "public", "closet"))

WALL = "#A9CDB0"
COLOURS = dict(linen="#5E4132", capwood="#D9BF98", steel="#3B3D42", wallpaint=WALL, floor="#8C8F8A")
POSE = dict(yaw=-13.0, wide=1.05)


def source(gid):
    """(folder, scene file) of the picture on the first dummy"""
    if gid == "bare":
        return os.path.join(BUILD, gid), "bare.json"
    if os.path.exists(os.path.join(PADDED, gid)):
        return os.path.join(PADDED, gid), gid + "_worn.json"
    return os.path.join(BUILD, gid), "worn.json"


def scene(gid):
    folder, name = source(gid)
    J = json.load(open(os.path.join(folder, name)))
    J["data"] = os.path.join(folder, J["data"]).replace("\\", "/")
    for n, s in J["materials"].items():
        k = n.removeprefix("set_")
        if k in COLOURS:
            s["color"] = COLOURS[k]
    J["views"] = [dict(v, **POSE, out=f"{gid}_{v['name']}.exr") for v in J["views"]]
    os.makedirs(YOU, exist_ok=True)
    p = os.path.join(YOU, gid + ".json")
    json.dump(J, open(p, "w"), indent=1)
    print(p)


def finish(gid, out=None):
    import studio
    studio.WALL = WALL
    out = out or f"{PUB}/you/{gid}.jpg"
    studio.finish(f"{YOU}/{gid}_worn.exr", f"{YOU}/bare_wall.exr", out, seed=9)
    print("wrote", out, os.path.getsize(out) // 1024, "kB")


if __name__ == "__main__":
    for g in sys.argv[2:]:
        dict(scene=scene, finish=finish)[sys.argv[1]](g)
