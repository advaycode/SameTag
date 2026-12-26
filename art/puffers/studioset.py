"""The other artist's studio (dummy, wall, lamps, camera), taken as it is from ../garments and never changed here.

Runs in its own process because both folders have a dress.py:
   python studioset.py scene <folder>                 -> <folder>/set.json + set.npz (dummy, wall, floor, lamps)
   python studioset.py room <folder>                  -> the same without the dummy, for coats on a hanger
   python studioset.py finish <render.exr> <out.jpg>
"""
import os
import sys

os.environ.setdefault("OPENCV_IO_ENABLE_OPENEXR", "1")               # before anything loads OpenCV
HERE = os.path.dirname(os.path.abspath(__file__))
G = os.path.abspath(os.path.join(HERE, "..", "garments"))
sys.path[:] = [G] + [p for p in sys.path if os.path.abspath(p or ".") != HERE]

import studio  # noqa: E402

if __name__ == "__main__":
    if sys.argv[1] in ("scene", "room"):
        from sceneio import Scene
        sc = Scene("set", sys.argv[2])
        if sys.argv[1] == "scene":
            studio.add_dummy(sc)
        studio.add_set(sc)
        sc.extra = {**sc.extra, "box": [float(v) for v in studio.BOX], "ppcm": float(studio.PPCM)}
        print(sc.save())
    else:
        im = studio.finish(sys.argv[2], os.path.join(G, "build", "bare", "wall.exr"), sys.argv[3])
        print(sys.argv[3], im.shape)
