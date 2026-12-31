"""When everything happens. The voice is the clock: its lines are measured, everything else follows.

    python film/plan.py            reads film/voice/*.wav, writes film/plan.json and prints the film
"""
import json
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
BPM = 96
BAR = 4 * 60 / BPM  # 2.5 s
BEAT = BAR / 4
FPS = 30


def seconds(line: str) -> float:
    path = HERE / "voice" / f"{line}.wav"
    if not path.exists():
        words = next(one["text"] for one in json.loads((HERE / "narration.json").read_text("utf8"))["lines"] if one["id"] == line)
        return len(words.split()) / 2.55 + 0.2  # until it has been spoken
    with wave.open(str(path)) as w:
        return w.getnframes() / w.getframerate()


def frame(t: float) -> float:
    return round(t * FPS) / FPS


class Scene:
    def __init__(self, name: str, lead: float):
        self.name, self.t, self.lines, self.cues = name, lead, [], {}

    def say(self, line: str, after: float = 0.4, cue: str | None = None):
        long = seconds(line)
        self.lines.append({"id": line, "at": round(self.t, 3), "seconds": round(long, 3)})
        self.cues[cue or line] = round(self.t, 3)
        self.t += long
        self.cues[f"{cue or line}.end"] = round(self.t, 3)
        self.t += after
        return self

    def mark(self, cue: str, wait: float = 0.0):
        self.cues[cue] = round(self.t, 3)
        self.t += wait
        return self


scenes: list[Scene] = []


def scene(name: str, lead: float) -> Scene:
    one = Scene(name, lead)
    scenes.append(one)
    return one


# They need a coat, and in the closet are bare hangers. The door goes on to "this yellow one".
hall = scene("hall", 0.95).say("hall1", 0.4).say("hall2", 0.5).say("hall3", 0.6)
hall.cues["wide"] = round(hall.cues["hall2"] + 0.55, 3)
hall.cues["shut"] = round(hall.cues["hall3"] + 3.42, 3)  # "a winter coat": the door is shut on this one
sizes = scene("sizes", 0.6).say("sizes1", 0.4).say("sizes2", 0.6).say("sizes3", 0.5)
sizes.cues["stop"] = round(sizes.cues["sizes2"] + 5.15, 3)  # "but not enough for kids": there the empty hangers are
scene("hole", 1.05).say("hole1")

# From here on there is music. Its first beat is the first frame of this scene: the same tag, on a big coat at the
# coat drive. "It hangs on a big coat" shows the coat, and then every line of its tag is underlined when it is said.
drive = scene("drive", 0.3).say("hole2", 0.35).say("hole3", 0.5)
drive.cues.update({"big": round(drive.cues["hole2"] + 1.24, 3), "free": round(drive.cues["hole2"] + 4.5, 3), "bring": round(drive.cues["hole3"] + 1.1, 3), "if": round(drive.cues["hole3"] + 2.16, 3), "size": round(drive.cues["hole3"] + 3.5, 3)})

# And once more the same tag, now in the app. The camera goes back, and it is said what it is.
how = scene("how", 0.3).say("how1", 0.4).say("how2")
how.cues.update({"back": 0.15, "name": round(how.cues["how2"] + 0.36, 3), "steps": [round((9 + n / 2) * BEAT, 3) for n in range(4)], "go": 15 * BEAT})

# One coat after the other, and then back to the one in front of the tag: that is the one that is picked.
rail = scene("rail", 0.2).say("rail1", 0.27).say("rail2")
rail.cues["swings"] = [round(n * BEAT, 3) for n in (2, 4, 6, 8, 10, 12)]

# Whose part this is, what goes in, and what comes out. She comes by, and each coat turns into a picture of her in it.
photos = scene("photos", 0.35).say("photos1", 0.3).say("photos2")
photos.cues.update({"one": round(3 * BEAT, 3), "aside": round(photos.cues["photos2"] + 0.3, 3), "coats": [round(n * BEAT, 3) for n in (13.25, 13.75, 14.25)], "turns": [round(n * BEAT, 3) for n in (15.5, 16, 16.5)]})

# "An olive coat": the tag says so. The picture is refused when it is said to be purple, and with "thrown out" it is gone.
check = scene("check", 0.05).say("check1", 0.3).say("check2")
check.cues.update({"true": round(3 * BEAT, 3), "olive": round(check.cues["check2"] + 0.24, 3), "wrong": round(12 * BEAT, 3), "colour": round(14 * BEAT, 3)})

# The volunteers have done their part. What happens to the photo is on the page, and underlined there. "Yes" is said when it is pressed.
you = scene("you", 0.4).say("you1", 0.55).say("you2", 0.89).say("you3", 0.55).say("you4", 0.15).say("you5")
you.cues.update({"see": round(4 * BEAT, 3), "pick": round(6 * BEAT, 3), "use": round(9 * BEAT, 3), "keeps": round(you.cues["you3"] + 1.9, 3), "days": round(you.cues["you3"] + 2.9, 3), "trains": round(you.cues["you3"] + 4.05, 3), "agree": round(23 * BEAT, 3), "worn": round(30 * BEAT, 3)})
you.t = you.cues["worn"] + BEAT  # one beat on the phone, and then it is as large as the film
# The picture as large as the film, and then the two photos it was made from.
worn = scene("worn", 0.25).say("you6")
worn.cues["back"] = round(3.5 * BEAT, 3)

# The rip begins while it is said. Then each half, when it is spoken of: this one on the phone, and that one where the coat is.
tear = scene("tear", 0.35).say("tear1", 0.5).say("tear2")
tear.cues["rip"] = round(6.5 * BEAT, 3)
scene("waits", 0.3).say("tear3")

door = scene("door", 0.4).say("door1", 1.1)
door.cues["leave"] = round(door.cues["door1.end"] - 0.05, 3)
# The coat is on its way when "ties" is said, and in its hole with the last words, "to it". That chord rings.
filled = scene("filled", 0.55).say("door2")
filled.t = 1.8
filled.mark("from", 1.7).mark("there", 1.7)
# At the coat drive: there were three bare hangers, and now there are two.
hung = scene("hung", 0.35).say("filled1", 0.95)

kids = scene("kids", 0.55).say("kids1", 0.35).say("kids2", 0.4).say("kids3")
kids.cues["keep"] = round(17.5 * BEAT, 3)  # and her mom asks the coat drive to keep it
fit = scene("fit", 0.35).say("fit1")
# The theme is played once more, alone, and then it is said what there is today and what is missing.
end = scene("end", 0.7).say("end1", 0.5).say("end2", 2.7).say("end3")
end.cues["meet"] = round(end.cues["end2"] + 1.4, 3)

# How long a scene is, if not as long as its words. While there is music, that is a number of beats, and so every cut is on one.
LONG = {"hole": 3.6, "end": 15.0}
BEATS = [{"drive": 18, "how": 16, "rail": 14, "photos": 20, "check": 15, "you": 31, "worn": 8, "tear": 12, "waits": 6}, {"kids": 18, "fit": 8}]
for one in scenes:
    said = one.t
    if one.name in LONG:
        one.t = LONG[one.name]
    for sung in BEATS:
        if one.name in sung:
            names = list(sung)
            before = sum(sung[n] for n in names[: names.index(one.name)])
            # A picture is a thirtieth of a second, a beat is not.
            one.t = (round((before + sung[one.name]) * BEAT * FPS) - round(before * BEAT * FPS)) / FPS
    if one.lines and one.t < one.lines[-1]["at"] + one.lines[-1]["seconds"] + 0.3:
        raise SystemExit(f"{one.name}: the last words need {one.lines[-1]['at'] + one.lines[-1]['seconds'] + 0.3:.2f} s, there are {one.t:.2f}")

start = 0.0
out = []
for one in scenes:
    long = frame(one.t)
    out.append({"name": one.name, "start": round(start, 4), "seconds": long, "lines": one.lines, "cues": one.cues})
    start = round(start + long, 4)
plan = {"fps": FPS, "bpm": BPM, "bar": BAR, "seconds": start, "music": next(s["start"] for s in out if s["name"] == "drive"), "again": next(s["start"] for s in out if s["name"] == "kids"), "scenes": out}
(HERE / "plan.json").write_text(json.dumps(plan, indent=1), "utf8")
for s in out:
    print(f"{int(s['start'] // 60)}:{s['start'] % 60:05.2f}  {s['seconds']:6.2f} s  {s['name']:7s} {' '.join(l['id'] for l in s['lines'])}")
print(f"in all {int(start // 60)}:{start % 60:05.2f}")
