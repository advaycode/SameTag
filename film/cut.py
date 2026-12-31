"""Puts the film together: clips, small print, then the sound.

    python film/cut.py [--size 1920x1080] [--crf 20] [--no-sound] [--out film/out/SameTag.mp4]
    python film/cut.py --captions        film/out/SameTag.srt, from the script and the plan
"""
import argparse
import hashlib
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
PLAN = json.loads((HERE / "plan.json").read_text("utf8"))
LONG = {s["name"]: s["seconds"] for s in PLAN["scenes"]}
# scene -> clip, and where in it the scene begins
CLIP = {"hole": ("hole-first", 0), "rail": ("how", LONG["how"]), "filled": ("hole-last", 0), "kids": ("kids", 1.4), "end": ("hole-both", 0)}
# These were filmed from the app. A wall of one colour is flatter there than in our own 3D scenes, which have grain and dark corners already.
APP = {"how", "rail", "check", "you", "tear", "kids", "fit"}
# Their soft shadows also come in steps, because a page has only 256 of each colour: the first filter takes the steps out.
FILMED = "deband=1thr=0.012:2thr=0.012:3thr=0.012:range=40:blur=1,curves=all='0/0 0.5/0.485 1/0.965',vignette=angle=0.27,noise=alls=4:allf=t"
# scene -> [(words, from, to)], seconds of the scene, the name of a cue, or (cue, seconds after it). None: its end.
SMALL = {
    "hall": [("girl", ("hall3", 0.25), None)],
    # What there is, while it goes by, and what there is not, when the bare hangers come.
    "sizes": [("sizes", "sizes2", None), ("plenty", ("sizes2", 2.75), ("sizes2", 4.6)), ("missing", ("sizes2", 4.6), None)],
    # Gone before the first coat comes to where they are.
    "photos": [("clothsy", ("photos2", 0.95), ("photos2", 2.9)), ("clothsy-what", ("photos2", 1.5), ("photos2", 2.9))],
    "end": [("card", ("end2", 2.85), None), ("card-small", ("end2.end", 0.1), None)],
}
# scene -> its paper tag (film/steps.mjs), when it comes down, and how far it hangs to the right of where it was drawn (1920 wide)
STEP = {
    "hall": ("closet", 0.5, 0), "sizes": ("kansas", 0.35, 0), "drive": ("drive", 1.6, 0), "waits": ("drive", 0.1, 0), "kids": ("mom", 0.35, 0),
    "rail": ("1", 0.1, 0), "photos": ("volunteers", 0.1, 0), "you": ("2", 0.75, 40), "tear": ("3", 0.1, 0), "door": ("4", 0.1, 0),
}


def part(s, a):
    """One scene with its look and its small print, kept until something in it changes."""
    W, H = map(int, a.size.split("x"))
    fps = PLAN["fps"]
    name, frames = s["name"], round(s["seconds"] * fps)
    clip, skip = CLIP.get(name, (name, 0))
    first = round(skip * fps)
    files = [OUT / f"{clip}.mp4"]
    # To the first picture by the clock, half a picture early, so that it is that one for certain.
    inputs = ["-ss", f"{max(0, (first - 0.5) / fps):.5f}", "-i", str(files[0])]
    look = f",{FILMED}" if name in APP else ""
    chain = [f"[0:v]setpts=PTS-STARTPTS,fps={fps},scale={W}:{H}:flags=lanczos,setsar=1{look},tpad=stop_mode=clone:stop_duration=1,trim=end_frame={frames}[v]"]
    joined = "v"
    when = lambda v: s["seconds"] if v is None else s["cues"][v] if isinstance(v, str) else s["cues"][v[0]] + v[1] if isinstance(v, tuple) else v
    for k, (what, a0, a1) in enumerate(SMALL.get(name, []), 1):
        t0, t1 = when(a0), when(a1)
        files.append(OUT / "titles" / f"{what}.png")
        inputs += ["-loop", "1", "-r", str(fps), "-t", f"{s['seconds']:.3f}", "-i", str(files[-1])]
        gone = "" if a1 is None else f",fade=out:st={t1 - .3:.3f}:d=0.3:alpha=1"
        chain.append(f"[{k}:v]scale={W}:{H},format=rgba,fade=in:st={t0:.3f}:d=0.45:alpha=1{gone}[t{k}]")
        chain.append(f"[{joined}][t{k}]overlay=0:0:eof_action=repeat:format=auto[x{k}]")
        joined = f"x{k}"
    if name in STEP:
        no, t0, aside = STEP[name]
        k = len(files)
        files.append(OUT / "steps" / f"{no}.mov")
        inputs += ["-i", str(files[-1])]
        chain.append(f"[{k}:v]scale={round(1000 * W / 1920)}:-1:flags=lanczos,format=rgba,setpts=PTS-STARTPTS+{t0:.3f}/TB[step]")
        chain.append(f"[{joined}][step]overlay=W-w+{round(aside * W / 1920)}:0:eof_action=pass:format=auto[stepped]")
        joined = "stepped"
    chain.append(f"[{joined}]format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709[film]")
    script = ";\n".join(chain)
    how = ["-c:v", "libx264", "-preset", a.preset, "-crf", a.crf, "-aq-mode", "3", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-video_track_timescale", "15360"]
    seen = [(str(f), f.stat().st_size, f.stat().st_mtime_ns) for f in files]
    mark = hashlib.sha1(json.dumps([script, how, seen, first]).encode()).hexdigest()[:12]
    to = OUT / "parts" / f"{name}-{H}-{mark}.mp4"
    if to.exists():
        return to
    for old in to.parent.glob(f"{name}-{H}-*"):
        old.unlink()
    (to.parent / f"{name}.txt").write_text(script, "utf8")
    half = to.with_suffix(".half.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-/filter_complex", str(to.parent / f"{name}.txt"), "-map", "[film]", *how, str(half)], check=True)
    count = int(subprocess.run(["ffprobe", "-v", "error", "-count_packets", "-select_streams", "v:0", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", str(half)], capture_output=True, text=True, check=True).stdout.strip().strip(","))
    if count != frames:
        raise SystemExit(f"{name}: {count} pictures instead of {frames}")
    half.rename(to)
    print(name, frames, flush=True)
    return to


def cut(a):
    (OUT / "parts").mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(a.at_once) as pool:
        parts = list(pool.map(lambda s: part(s, a), PLAN["scenes"]))
    listed = OUT / "parts" / "all.txt"
    listed.write_text("".join(f"file '{one.name}'\n" for one in parts), "utf8")
    sound = OUT / "sound" / "soundtrack.wav"
    with_sound = not a.no_sound and sound.exists()
    subprocess.run(
        [
            *["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listed), *(["-i", str(sound)] if with_sound else [])],
            *["-map", "0:v", "-c:v", "copy", *(["-map", "1:a", "-c:a", "aac", "-b:a", "256k"] if with_sound else [])],
            *["-movflags", "+faststart", "-t", f"{PLAN['seconds']:.3f}", a.out],
        ],
        check=True,
    )
    print(a.out)


def captions():
    words = {one["id"]: re.sub(r"\{([^|}]*)\|[^}]*\}", r"\1", one["text"]) for one in json.loads((HERE / "narration.json").read_text("utf8"))["lines"]}
    stamp = lambda t: f"{int(t // 3600):02}:{int(t // 60) % 60:02}:{int(t) % 60:02},{round(t % 1 * 1000) % 1000:03}"
    shown = []
    for s in PLAN["scenes"]:
        for line in s["lines"]:
            text = words[line["id"]].replace("'", "’")
            # At most two lines of 42 letters at a time: whole sentences, and a long one is cut where one breathes.
            parts, part = [], ""
            whole = re.findall(r"[^.?!]+[.?!]*\s*", text)
            for piece in [p for one in whole for p in ([one] if len(one.strip()) <= 74 else re.findall(r"[^,]+,?\s*", one))]:
                if part and len(part + piece) > 74:
                    parts.append(part.strip())
                    part = ""
                part += piece
            parts.append(part.strip())
            t = s["start"] + line["at"]
            whole = sum(map(len, parts))
            for one in parts:
                long = line["seconds"] * len(one) / whole
                shown.append([t, t + long, one])
                t += long
    for one, after in zip(shown, shown[1:]):  # long enough to read
        one[1] = min(max(one[1] + 0.25, one[0] + 1.1), after[0] - 0.04)
    lines = []
    for i, (a, b, text) in enumerate(shown, 1):
        if len(text) > 42:
            # Two lines about as long as each other, and rather where a sentence or a part of it ends.
            pause = {".": 9, "?": 9, "!": 9, ",": 6, ":": 6}
            fits = [m.start() for m in re.finditer(" ", text) if max(m.start(), len(text) - m.start() - 1) <= 42]
            middle = min(fits, key=lambda at: abs(len(text) / 2 - at) - pause.get(text[at - 1], 0))
            text = f"{text[:middle]}\n{text[middle + 1:]}"
        lines.append(f"{i}\n{stamp(a)} --> {stamp(b)}\n{text}\n")
    (OUT / "SameTag.srt").write_text("\n".join(lines), "utf8")
    print(OUT / "SameTag.srt", len(lines))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", default="1920x1080")
    ap.add_argument("--crf", default="20")
    ap.add_argument("--preset", default="slow")
    ap.add_argument("--at-once", type=int, default=2, help="how many scenes at the same time")
    ap.add_argument("--no-sound", action="store_true")
    ap.add_argument("--captions", action="store_true")
    ap.add_argument("--out", default=str(OUT / "SameTag.mp4"))
    a = ap.parse_args()
    captions() if a.captions else cut(a)
