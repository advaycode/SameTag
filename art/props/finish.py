"""Turn finished renders into the WebP files the app uses, and measure where things attach.

python finish.py <workdir> [mittens hangers rail yarn card torn]      (no names = all of them)
    mittens keep the size and yarn point already in props.json; --refit crops them afresh

Writes public/closet/props/*.webp and props.json, plus <workdir>/check/*.png: every file on a mid blue,
at full size and at the size it is used, for looking at.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pic import *                                   # sets the EXR switch before OpenCV loads

OUT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "closet", "props"))
RED = (200, 34, 30)                                 # #C8221E
WOOL = {"exposure": 1.22, "shoulder": 0.62}
STILL = {"exposure": 0.56, "shoulder": 0.72}


class Desk:
    def __init__(self, work):
        self.w = work
        self.j = os.path.join(OUT, "props.json")
        self.d = json.load(open(self.j)) if os.path.exists(self.j) else {}
        os.makedirs(OUT, exist_ok=True)
        os.makedirs(os.path.join(work, "check"), exist_ok=True)

    def job(self, n):
        return json.load(open(os.path.join(self.w, n + ".json")))

    def load(self, n, k):
        """render shrunk by k to finished size"""
        j = self.job(n)
        a = read_exr(os.path.join(self.w, j["out"]))
        c = j["camera"]
        W, H = int(round((c["x1"] - c["x0"]) * c["ppcm"] / k)), int(round((c["y1"] - c["y0"]) * c["ppcm"] / k))
        a = resize(a, W, H) if a.shape[0] % k or a.shape[1] % k else shrink(a, k)
        return a, c, c["ppcm"] / k

    def put(self, name, rgba, info, use=None):
        """save, record, and make the pictures to judge it by. use = width in px on a phone or laptop"""
        f = os.path.join(OUT, name)
        size = save_webp(rgba, f)
        back = np.array(Image.open(f))
        info = {"size": [int(rgba.shape[1]), int(rgba.shape[0])], **info}
        self.d[name] = info
        order = ["mitten-l.webp", "mitten-r.webp", "hanger.webp", "hanger-small.webp", "rail.webp", "rail-end.webp", "yarn.webp", "card.webp", "torn-edge.webp"]
        self.d = {k: self.d[k] for k in order if k in self.d} | {k: v for k, v in self.d.items() if k not in order}
        json.dump(self.d, open(self.j, "w"), indent=2)
        base = os.path.join(self.w, "check", name[:-5])
        o = over(back)
        png(base + "-full.png", o)
        if use:
            h = max(1, round(o.shape[0] * use / o.shape[1]))
            s = np.array(Image.fromarray(o).resize((use, h), Image.LANCZOS))
            png(base + "-used.png", s)
            z = max(1, min(6, 1200 // use))
            png(base + "-used-x%d.png" % z, np.repeat(np.repeat(s, z, 0), z, 1))
        print("%-18s %5d x %-5d %7.1f KB  %s" % (name, info["size"][0], info["size"][1], size / 1024, json.dumps({k: v for k, v in info.items() if k != "size"})))
        return back


def grade(a, exposure, shoulder, toe=0.0, clean=1.5 / 255):
    a = a.copy()
    al = np.clip(a[..., 3:4], 0, 1)
    c = np.where(al > 1e-4, a[..., :3] / np.maximum(al, 1e-4), 0)
    a[..., :3] = tone(c, exposure, shoulder, toe) * al
    a[..., 3] = np.where(al[..., 0] < clean, 0, al[..., 0])
    a[..., :3] *= (a[..., 3:4] > 0)
    return a


def brushing(a, profile=None, gain=1.8, near=None):
    """bring the brush lines back: shrinking the render to size averages most of them away.
    profile: the plain tube without any lines (rows x 1 x 3); near: 0..1 per column, where to do it"""
    al = np.clip(a[..., 3:4], 0, 1)
    c = np.where(al > 1e-4, a[..., :3] / np.maximum(al, 1e-4), 0)
    m = c.mean(1, keepdims=True) if profile is None else profile
    q = np.clip(c / np.maximum(m, 1e-4), 0.2, 5)
    g = 1 + (gain - 1) * (1.0 if near is None else near[None, :, None])
    out = a.copy()
    out[..., :3] = np.where(m > 1e-4, np.clip(m * q ** g, 0, 1), c) * al
    return out, m


def seam(rgba):
    """step across the wrap from the last column to the first, against the usual step between neighbours"""
    a = over(rgba).astype(float)
    d = np.abs(np.diff(a, axis=1)).mean((0, 2))
    return "step at the repeat %.2f, usual step %.2f, largest %.2f" % (np.abs(a[:, 0] - a[:, -1]).mean(), d.mean(), d.max())


def pt(p, c, pp, box):
    return [round((p[0] - c["x0"]) * pp - box[0], 1), round((c["y1"] - p[1]) * pp - box[1], 1)]


def mittens(d):
    for s in "lr":
        n = "mitten-" + s
        a, c, pp = d.load(n, 3)
        a = grade(a, **WOOL)
        ap = d.job(n)["apex"]
        old = d.d.get(n + ".webp")
        if old and "--refit" not in sys.argv:              # Tag.tsx has these numbers written in, so keep the frame
            q = pt(ap, c, pp, (0, 0))
            x0, y0 = round(q[0] - old["yarn"][0]), round(q[1] - old["yarn"][1])
            box = (x0, y0, x0 + old["size"][0], y0 + old["size"][1])
        else:
            box = crop_box(a[..., 3], 4, 24 / 255)
        a = crop(a, box)
        rim = np.concatenate([a[0, :, 3], a[-1, :, 3], a[:, 0, 3], a[:, -1, 3]])
        print("  most opaque pixel on the frame %.2f, frame wanted %s" % (rim.max(), crop_box(a[..., 3], 4, 24 / 255)))
        solid = a[..., 3] > 0.97
        m = enc(a[solid][:, :3]) * 255
        lum = m[:, 0]
        print("  red: mean", m.mean(0).round(0), " brighter half", m[lum > np.median(lum)].mean(0).round(0), " aim", RED)
        d.put(n + ".webp", to8(straight(a)), {"yarn": pt(ap, c, pp, box), "thumb": "right" if s == "l" else "left", "yarnThickness": round(0.36 * pp, 1), "pxPerCm": round(pp, 2)},
              use=round(90 * a.shape[1] / a.shape[0]))


def hangers(d):
    for n, use in (("hanger", 260), ("hanger-small", 174)):
        a, c, pp = d.load(n, 3)
        a = grade(a, **STILL)
        box = crop_box(a[..., 3], 4, 40 / 255)
        a = crop(a, box)
        k = d.job(n)["marks"]
        d.put(n + ".webp", to8(straight(a)), {"hook": pt(k["hook"], c, pp, box), "shoulders": {"left": pt(k["left"], c, pp, box), "right": pt(k["right"], c, pp, box)},
                                             "pxPerCm": round(pp, 2)}, use=use)


def rail(d):
    a, c, pp = d.load("rail", 3)
    a, plain = brushing(grade(a, **STILL))
    top = float(np.argmax(a[..., 3].mean(1) > 0.5))
    bot = float(len(a) - np.argmax(a[::-1, :, 3].mean(1) > 0.5))
    r = d.put("rail.webp", to8(straight(a)), {"top": top, "centre": (top + bot) / 2, "bottom": bot, "repeat": "x", "pxPerCm": round(pp, 2)}, use=1000)
    print("  " + seam(r))
    b, c, pp = d.load("rail-end", 3)
    b = grade(b, **STILL)
    # the stub of tube gets the same treatment, fading out towards the collar, so it runs on into the rail
    H, h = b.shape[0], a.shape[0]
    y = (H - h) // 2
    collar = b.shape[1] - 1 - np.argmax((b[::-1, ::-1, 3] > 0.5).sum(0) > h)
    near = np.clip((np.arange(b.shape[1]) - collar - 3) / max(1, b.shape[1] - collar - 8), 0, 1)
    b[y:y + h] = brushing(b[y:y + h], plain, near=near)[0]
    x0 = crop_box(b[..., 3], 4, 40 / 255)[0]
    b = b[:, max(0, x0):]
    t2 = float(np.argmax(b[:, -1, 3] > 0.5))
    b2 = float(len(b) - np.argmax(b[::-1, -1, 3] > 0.5))
    e = d.put("rail-end.webp", to8(straight(b)), {"top": t2, "centre": (t2 + b2) / 2, "bottom": b2, "joins": [b.shape[1], (t2 + b2) / 2], "pxPerCm": round(pp, 2)}, use=60)
    # the join, and the repeat
    H = e.shape[0]
    f = np.zeros((H, e.shape[1] + 1200, 4), np.uint8)
    f[:, :e.shape[1]] = e
    y = int(t2 - top)
    f[y:y + r.shape[0], e.shape[1]:] = r[:, :1200]
    g = np.zeros((r.shape[0], 1200, 4), np.uint8)
    g[:, :600], g[:, 600:] = r[:, -600:], r[:, :600]
    png(os.path.join(d.w, "check", "rail-joined.png"), over(f))
    png(os.path.join(d.w, "check", "rail-repeat.png"), over(g))


def yarn(d):
    a, c, pp = d.load("strand", 4)
    a = grade(a, **WOOL)
    w = a[..., 3].mean(1)
    th = float((w > 0.5).sum())
    r = d.put("yarn.webp", to8(straight(a)), {"centre": a.shape[0] / 2, "thickness": th, "repeat": "x", "pxPerCm": round(pp, 2)}, use=340)
    print("  " + seam(r))
    g = over(np.hstack([r[:, -200:], r[:, :200]]))
    png(os.path.join(d.w, "check", "yarn-repeat.png"), np.repeat(np.repeat(g, 3, 0), 3, 1))


def card(d):
    import card as C
    a = C.finish(C.sheet())
    np.save(os.path.join(d.w, "card.npy"), a)
    b = d.put("card.webp", a, {"mean": "#F7F6F2", "repeat": "both", "pxPerCm": 120}, use=360)
    print("  mean after WebP", b.reshape(-1, 3).mean(0).round(1), "spread", b.reshape(-1, 3).std(0).round(2))
    x = (b[500:1000, 200:1000].astype(float) - 245) * 6 + 150
    png(os.path.join(d.w, "check", "card-contrast.png"), np.clip(x, 0, 255).astype(np.uint8))


def torn(d):
    import card as C
    a, c, pp = d.load("torn", int(round(d.job("torn")["camera"]["ppcm"] / 120)))
    flat = a[:8, :, :3].reshape(-1, 3).mean(0) / a[:8, :, 3].mean()
    al = np.clip(a[..., 3:4], 0, 1)
    ratio = np.where(al > 1e-4, a[..., :3] / np.maximum(al, 1e-4), 0) / flat
    z = np.load(os.path.join(d.w, "torn-line.npz"))
    W, H = a.shape[1], a.shape[0]
    skin = np.interp((np.arange(W) + 0.5) / W, (np.arange(len(z["skin"])) + 0.5) / len(z["skin"]), z["skin"])
    row = c["y1"] * pp - skin * pp                     # row where the smooth face of the card stops
    # card.webp repeats, so its first rows carry on from its last: laid under the card, the strip continues it.
    # The strip is wider than the sheet; its last columns melt into the ones that lead back to its start
    t = C.sheet()[:H]
    s = np.hstack([t, t[:, :W - t.shape[1]]])
    k = np.linspace(0, 1, 80)[None, :, None]
    s[:, -80:] = s[:, -80:] * np.cos(k * np.pi / 2) ** 2 + t[:, -80:] * np.sin(k * np.pi / 2) ** 2
    s = s / s.reshape(-1, 3).mean(0)
    # paper is brighter inside than any render of it: ease the shadows among the fibres, and leave the flat card alone
    ratio = np.where(ratio < 1, 1 - (1 - ratio) * 0.54, ratio)
    away = np.clip((row[None] - np.arange(H)[:, None] - 1.5) / 5.0, 0, 1)[..., None]
    ratio = ratio * (1 - away) + away
    face = np.clip(row[None] - (np.arange(H)[:, None] + 0.5) + 0.5, 0, 1)[..., None]
    base = dec(C.MEAN)
    rgb = base * ratio * (1 + (s - 1) * face)
    rgb = np.where(rgb > 0.94, 0.94 + 0.06 * (1 - np.exp(-(rgb - 0.94) / 0.06)), rgb)
    al = np.where(al < 1.5 / 255, 0, al)
    out = np.dstack([rgb * al, al])
    b = d.put("torn-edge.webp", to8(straight(out)), {"card": "top", "tear": float(np.median(row).round(1)), "pxPerCm": 120, "repeat": "x"}, use=400)
    print("  " + seam(b))
    # as it is used: card above, strip below
    sheet = np.array(Image.open(os.path.join(OUT, "card.webp")).convert("RGB"))[-120:]
    f = np.full((120 + H + 20, 1200, 3), hexrgb(BLUE) * 255, np.uint8)
    f[:120] = sheet
    f[120:120 + H] = over(b)[:, :1200]
    png(os.path.join(d.w, "check", "torn-in-place.png"), f)
    q = f[100:200, 100:500]
    png(os.path.join(d.w, "check", "torn-zoom.png"), np.repeat(np.repeat(q, 3, 0), 3, 1))


ALL = {"mittens": mittens, "hangers": hangers, "rail": rail, "yarn": yarn, "card": card, "torn": torn}

if __name__ == "__main__":
    D = Desk(sys.argv[1])
    for n in [a for a in sys.argv[2:] if a != "--refit"] or list(ALL):
        ALL[n](D)
