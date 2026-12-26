"""Linear render -> cut-out picture for the app, and its entry in garments.json."""
from __future__ import annotations

import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(1, os.path.join(HERE, "..", "garments"))
from imageio_ import dec, enc, read_exr, shrink, tone  # noqa: E402

PUB = os.path.abspath(os.path.join(HERE, "..", "..", "public", "closet"))
LIST = os.path.join(HERE, "garments.json")
WALL = os.path.join(HERE, "..", "garments", "build", "bare", "wall.exr")


def gain(colour="#8FC0DC"):
    """per channel: what makes the middle of the studio wall exactly its own colour (as in ../garments/hung.py)"""
    w = read_exr(WALL)[..., :3]
    h, wd = w.shape[:2]
    t = dec(np.array([int(colour[i:i + 2], 16) for i in (1, 3, 5)]) / 255)
    return t / w[h // 2 - 6:h // 2 + 6, wd // 2 - 6:wd // 2 + 6].mean((0, 1))


def curve(e, k=0.035):
    """the gentle S of the worn pictures"""
    return e - k * np.sin(2 * np.pi * e) * (1 - 0.35 * e)


def cutout(exr, out, k=2, exposure=1.0, shoulder=0.86, sharpen=0.30, sat=1.0, quality=88):
    """k: how many render pixels per picture pixel. Returns the RGBA picture"""
    import cv2
    a = shrink(read_exr(exr), k)
    al = np.clip(a[..., 3], 0, 1)
    rgb = a[..., :3] / np.maximum(al, 1e-4)[..., None]
    rgb = tone(rgb * gain(), exposure, shoulder)
    if sat != 1.0:
        l = (rgb @ [0.2126, 0.7152, 0.0722])[..., None]
        rgb = np.clip(l + (rgb - l) * sat, 0, None)
    e = curve(enc(rgb))
    if sharpen:                                              # a lens and a sensor would do as much
        w = al[..., None].astype(np.float32)
        b = cv2.GaussianBlur((e * w).astype(np.float32), (0, 0), 0.9) / np.maximum(cv2.GaussianBlur(w, (0, 0), 0.9)[..., None], 1e-3)
        e = np.clip(e + sharpen * (e - b) * (al > 0.98)[..., None], 0, 1)
    al = np.where(al < 0.012, 0, al)
    im = Image.fromarray((np.dstack([e, al]) * 255 + 0.5).astype(np.uint8), "RGBA")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, "WEBP", quality=quality, method=6, alpha_quality=100, exact=False)
    return im


def cloth_colour(im, like):
    """the cloth colour as it looks: middle of all pixels with the hue of `like`"""
    import colorsys
    a = np.asarray(im.convert("RGBA")).astype(float) / 255
    p = a[a[..., 3] > 0.99][:, :3]
    hsv = np.asarray(Image.fromarray((p[None] * 255).astype(np.uint8)).convert("HSV"))[0].astype(float) / 255
    h0, s0, v0 = colorsys.rgb_to_hsv(*[int(like[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    d = np.abs((hsv[:, 0] - h0 + 0.5) % 1 - 0.5)
    ok = (d < 0.07) & (hsv[:, 1] > 0.5 * s0) if s0 > 0.15 else np.ones(len(p), bool)
    q = p[ok]
    l = q @ [0.3, 0.59, 0.11]
    q = q[(l > np.percentile(l, 45)) & (l < np.percentile(l, 80))]
    return "#%02x%02x%02x" % tuple((np.median(q, 0) * 255 + 0.5).astype(int))


def record(entry):
    d = json.load(open(LIST)) if os.path.exists(LIST) else []
    old = next((x for x in d if x["id"] == entry["id"]), None)
    if old:
        old.update({k: v for k, v in entry.items() if v is not None or k not in old})
    else:
        d.append(entry)
    keys = ("id", "for", "title", "color", "cm", "worn", "hung")
    rows = ("sunny-puffer", "teal-fleece", "rust-puffer", "lilac-puffer", "navy-parka", "long-black-puffer")
    d = [{**{k: x[k] for k in keys if k in x}, **x} for x in sorted(d, key=lambda x: rows.index(x["id"]) if x["id"] in rows else 99)]
    json.dump(d, open(LIST, "w"), indent=2)
    return next(x for x in d if x["id"] == entry["id"])
