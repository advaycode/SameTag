"""The coats of the pool: our own kids' coats, in other colours and in other sizes.

    python art/pool/dye.py            writes public/closet/pool/*.webp and src/lib/practice/pool.json
    python art/pool/dye.py --sheet    writes only a sheet of all of them to art/pool/build/, to look at

Only the cloth changes. Zips, buttons, lining and the wooden hanger keep their own colour, and so does every
shadow. It is the same sum the film does in its shader (film/stage/rail.ts). Nothing is sent anywhere.
"""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SMALL = ROOT / "public" / "closet" / "small"
OUT = ROOT / "public" / "closet" / "pool"
HIGH = 720
GREY = np.array([0.299, 0.587, 0.114])

# What the cloth of each of them looks like in the picture, of 255.
CLOTH = {
    "navy-duffle": (37, 45, 69),
    "navy-parka": (51, 64, 92),
    "teal-fleece": (20, 78, 83),
    "yellow-raincoat": (243, 198, 47),
    "lilac-puffer": (204, 184, 233),
}

# id: whose cut, title, new colour of the cloth (None: as it is), sleeve in cm. The rest follows from the sleeve.
COATS = {
    "yellow": ("sunny-puffer", "Yellow puffer coat", None, 65.7),
    "gray": ("navy-parka", "Gray parka", (120, 126, 134), 56),
    "blue": ("teal-fleece", "Blue fleece coat", (58, 98, 160), 48),
    "mint": ("lilac-puffer", "Mint puffer coat", (150, 198, 178), 40),
    "green": ("navy-duffle", "Green duffle coat", (58, 92, 70), 72),
    "brown": ("navy-duffle", "Brown duffle coat", (141, 101, 66), 57),
    "lilac": ("lilac-puffer", "Lilac puffer coat", None, 50),
    "olive": ("navy-parka", "Olive parka", (118, 114, 74), 42),
}


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def dye(rgb, own, to):
    own, to = np.array(own) / 255, np.array(to) / 255
    l0 = own @ GREY
    tone0 = own - l0
    tone0 = tone0 / np.linalg.norm(tone0)
    l = (rgb @ GREY)[..., None]
    tone = rgb - l
    far = np.linalg.norm(tone, axis=-1, keepdims=True)
    like = (tone / (far + 1e-5)) @ tone0
    much = smooth(0.1, 0.6, like)[..., None] * smooth(0.02, 0.10, far / np.maximum(l, 0.02))
    return rgb * (1 - much) + l * (to / l0) * much


def made(base, to):
    im = Image.open(SMALL / f"{base}.webp").convert("RGBA")
    a = np.asarray(im).astype(np.float64) / 255
    rgb = a[..., :3] if to is None else dye(a[..., :3], CLOTH[base], to)
    out = np.dstack([np.clip(rgb, 0, 1), a[..., 3]])
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8))


def main():
    look = "--sheet" in sys.argv
    known = {one["id"]: one for one in json.loads((ROOT / "src" / "lib" / "practice" / "garments.json").read_text("utf8"))["garments"]}
    sheet, listed = [], []
    OUT.mkdir(exist_ok=True)
    for id_, (base, title, to, sleeve) in COATS.items():
        old = known[base]
        im = made(base, to)
        k = HIGH / im.height
        im = im.resize((round(im.width * k), HIGH), Image.Resampling.LANCZOS)
        size = sleeve / old["cm"]["sleeve"]
        hung = old["hung"]
        colour = tuple(to or (int(old["color"][i : i + 2], 16) for i in (1, 3, 5)))
        at = lambda p: [round(v * k, 1) for v in p]
        listed.append({
            "id": id_,
            "title": title,
            "color": "#%02x%02x%02x" % colour,
            "sleeve": sleeve,
            "width": round(old["cm"]["width"] * size, 1),
            # The same picture of a smaller coat: fewer centimetres, so more pixels to each of them.
            "hung": {
                "url": f"/closet/pool/{id_}.webp",
                "width": im.width,
                "height": im.height,
                "ppcm": round(hung["ppcm"] * k / size, 3),
                "hook": at(hung["hook"]),
                "cuffL": at(hung["cuffL"]),
                "cuffR": at(hung["cuffR"]),
                "hanger": hung["hanger"],
            },
        })
        sheet.append((im, listed[-1]["hung"]["ppcm"]))
        if not look:
            file = OUT / f"{id_}.webp"
            im.save(file, quality=84, method=6, alpha_quality=90)
            listed[-1]["sha"] = hashlib.sha256(file.read_bytes()).hexdigest()
    # The sheet shows them as big as they are beside each other.
    build = Path(__file__).parent / "build"
    build.mkdir(exist_ok=True)
    small = [im.resize((round(im.width * 4 / p), round(im.height * 4 / p)), Image.Resampling.LANCZOS) for im, p in sheet]
    all_ = Image.new("RGB", (sum(im.width + 16 for im in small) + 16, max(im.height for im in small) + 32), (184, 214, 232))
    x = 16
    for im in small:
        all_.paste(im, (x, 16), im)
        x += im.width + 16
    all_.save(build / "sheet.jpg", quality=92)
    if not look:
        (ROOT / "src" / "lib" / "practice" / "pool.json").write_text(json.dumps(listed, indent=2) + "\n", "utf8")
    print(", ".join(f"{one['id']} {one['sleeve']}/{one['width']}" for one in listed))


if __name__ == "__main__":
    main()
