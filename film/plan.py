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


# They need a coat, and in the closet are bare hangers. The door goes on to "this yellow one", and it is shut before the
# film goes "across town". There hangs the girl's `own` coat, when it is said that it is too small now.
hall = scene("hall", 0.7).say("hall1", 0.4).say("hall2", 0.5).say("hall3", 0.65)
hall.cues["wide"] = round(hall.cues["hall2"] + 0.55, 3)
hall.cues["shut"] = round(hall.cues["hall3"] - 0.45, 3)
hall.cues["own"] = round(hall.cues["hall3"] + 2.3, 3)
sizes = scene("sizes", 0.5).say("sizes1", 0.35).say("sizes2", 0.45).say("sizes3", 0.4)
# The coats go by while it says "plenty of coats for grown-ups", and with "not enough for kids" there are only bare hangers.
sizes.cues["stop"] = round(sizes.cues["sizes2"] + 5.75, 3)
scene("hole", 0.9).say("hole1")

# From here on there is music. Its first beat is the first frame of this scene: the same tag, on a big coat at the
# coat drive. "On a big coat" shows the coat, and then every line of its tag is underlined when it is said.
drive = scene("drive", 0.3).say("hole2", 0.35).say("hole3", 0.5)
drive.cues.update({"big": round(drive.cues["hole2"] + 1.45, 3), "free": round(drive.cues["hole2"] + 5.05, 3), "bring": round(drive.cues["hole3"] + 0.05, 3), "if": round(drive.cues["hole3"] + 1.15, 3), "size": round(drive.cues["hole3"] + 2.0, 3)})

# And once more the same tag, now in the app. The camera goes back, its name is large while it is said, and then there are the four steps.
how = scene("how", 0.3).say("how1", 0.4)
how.cues.update({"back": 0.15, "name": round(how.cues["how1"] + 2.3, 3), "steps": [round((6.5 + n / 2) * BEAT, 3) for n in range(4)], "go": 10 * BEAT})

# One coat after the other, and then back to the one in front of the tag: that is the one that is picked.
rail = scene("rail", 0.2).say("rail1", 0.27).say("rail2")
rail.cues["swings"] = [round(n * BEAT, 3) for n in (2, 3.5, 5, 6.5)]

# What goes in, who makes it, and what comes out. She comes by, and each coat turns into a picture of her in it.
photos = scene("photos", 0.35).say("photos1")
photos.cues.update({"one": round(0.75 * BEAT, 3), "aside": round(photos.cues["photos1"] + 0.9, 3), "coats": [round(n * BEAT, 3) for n in (6.75, 7.25, 7.75)], "turns": [round(n * BEAT, 3) for n in (9, 9.5, 10)]})

# "An olive coat": the tag says so. The picture is refused when it has been said to be purple, and with "thrown out" it is gone.
check = scene("check", 0.05).say("check1", 0.477).say("check2")
check.cues.update({"true": round(4 * BEAT, 3), "olive": round(check.cues["check2"] + 0.24, 3), "wrong": round(10 * BEAT, 3), "colour": round(12 * BEAT, 3)})

# The volunteers have done their part. What happens to the photo is on the page, and underlined there. Both answers stay until
# "yes" is said: then that one is underlined, and pressed. What is sent is lit when it is spoken of.
you = scene("you", 0.35).say("you1", 0.34).say("you2", 0.6).say("you3", 0.35).say("you4", 0.25).say("you5")
you.cues.update({"see": round(3.5 * BEAT, 3), "pick": round(5.5 * BEAT, 3), "use": round(7.5 * BEAT, 3), "keeps": round(you.cues["you3"] + 2.25, 3), "days": round(you.cues["you3"] + 3.05, 3), "trains": round(you.cues["you3"] + 4.1, 3), "yes": round(you.cues["you5"] + 0.1, 3), "agree": round(22.5 * BEAT, 3)})
you.cues.update({"photo": round(you.cues["you5"] + 3.2, 3), "piece": round(you.cues["you5"] + 3.8, 3), "start": round(you.cues["you5"] + 4.15, 3), "check": round(you.cues["you5"] + 4.551, 3), "worn": round(29.5 * BEAT, 3)})
you.t = you.cues["worn"] + BEAT  # one beat on the phone, and then it is as large as the film
# The picture as large as the film, and then the two photos it was made from.
worn = scene("worn", 0.2).say("you6")
worn.cues["back"] = round(3.5 * BEAT, 3)

# The rip begins with "half of the tag". Then that half, on their phone. `first`: that much of the take is not in the film.
tear = scene("tear", 0.1).say("tear1", 0.06).say("tear2")
tear.cues["first"] = round(BEAT, 3)
tear.cues["rip"] = round(5.5 * BEAT, 3)
tear.cues["phone"] = round(tear.cues["rip"] + 1.961, 3)

door = scene("door", 0.3).say("door1", 0.6)
door.cues["leave"] = round(door.cues["door1"] + 4.35, 3)  # "the yellow coat"
# The yellow coat is on its way to the other half, and in its hole before "Same tag" is said. That chord rings.
filled = scene("filled", 0.15).say("door2")
filled.t = 1.0
filled.mark("from", 1.5).mark("there", 2.45)

# The size on the tag. Then `hers`: the coat that is too small for her, as it was seen at the beginning. And `form`: her mom
# "typed it in". `see`: there is no such coat. What the AI never gets is under the button she presses.
kids = scene("kids", 0.2).say("kids1", 0.35).say("kids2", 0.35).say("kids3", 0.2).mark("ask")
kids.cues.update({"size": round(kids.cues["kids1"] + 0.35, 3), "hers": 3 * BEAT, "form": 5 * BEAT})
kids.cues["keys"] = [round(kids.cues["kids2"] + t, 3) for t in (1.0, 1.15, 1.4, 1.55)]
kids.cues["see"] = round(kids.cues["kids2"] + 2.0, 3)
# And now: the same page, and the coat is there. `fits`: both sleeves, and how far her arms reach.
here = scene("here", 0.25).say("here1", 0.5)
here.cues["fits"] = round(here.cues["here1"] + 1.8, 3)

# Another hallway: a coat on every peg but one. `bare`: that is where the camera is.
evening = scene("evening", 0.45).say("home1")
evening.cues["bare"] = round(evening.cues["home1"] + 1.75, 3)
form = scene("form", 0.15).say("home2")
form.cues.update({"keys": [round(form.cues["home2"] + t, 3) for t in (0.85, 1.03, 1.4, 1.58)], "look": round(form.cues["home2"] + 1.8, 3), "star": round(form.cues["home2"] + 3.15, 3)})
# The coat the girl had, and it is the coat that is seen while it is spoken of. The cut is on the yellow one: it has just come to
# her hook. `goes`: the gray one sets off along the rail, past all of them. `big`: it is there, on the hook of the kid it is too
# big for. `works`: it goes back, and `plan`: who gets what, in red yarn. Then every coat is there when it has been said whose it
# is. The fourth one is there in the next picture: that is the cut to the hallway.
# `lands`: yellow, gray, blue, green. `walk`: from there on the music walks with them.
pool = scene("pool", 0.2).say("pool1", 0.2).say("pass1", 0.25).say("pass2", 0.3).say("pass3", 0.3).say("pass4")
pool.cues.update({"goes": round(pool.cues["pool1"] + 1.9, 3), "big": round(pool.cues["pass1"] + 0.05, 3), "works": round(pool.cues["pass1"] + 2.1, 3), "walk": 16 * BEAT, "plan": [round(n * BEAT, 3) for n in (16, 16.5, 17)], "lands": [round(n * BEAT, 3) for n in (0, 21, 26, 32)]})
# Nobody speaks.
scene("lands", 0.0)

# The music stops. Boots outside, and when it has been said that nobody's coat is there, a snowball hits the window.
morning = scene("morning", 0.35).say("morning1", 0.85)
morning.cues["hit"] = round(morning.cues["morning1.end"] + 0.16, 3)
snow = scene("snow", 0.45).say("morning2", 2.6)
snow.cues["land"] = 2.35

# The theme once more, in the same hallway a winter later. The kid with the star has grown out of the green coat. A bigger one
# comes to that peg, and the green one goes on to the next.
later = scene("next", 0.45).say("next1")
later.cues.update({"grow": round(later.cues["next1"] + 0.35, 3), "bigger": 4 * BEAT, "smaller": 6 * BEAT})
# What that was, and what is missing: the two halves are one tag again when the four are counted.
end = scene("end", 0.35).say("four1", 0.65).say("end1")
end.cues["meet"] = round(3.5 * BEAT, 3)
# "four kids": one coat after the other, a quarter of a beat apart
end.cues["kids"] = [round((4 + i / 4) * BEAT, 3) for i in range(4)]

# How long a scene is, if not as long as its words. While there is music, that is a number of beats, and so every cut is on one.
LONG = {"hole": 3.1}
BEATS = [{"drive": 19, "how": 11, "rail": 9, "photos": 12, "check": 13, "you": 31, "worn": 7, "tear": 11}, {"kids": 16, "here": 7, "evening": 6, "form": 8, "pool": 32, "lands": 5}, {"next": 9, "end": 17}]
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
plan = {"fps": FPS, "bpm": BPM, "bar": BAR, "seconds": start, "music": [next(s["start"] for s in out if s["name"] == next(iter(sung))) for sung in BEATS], "scenes": out}
(HERE / "plan.json").write_text(json.dumps(plan, indent=1), "utf8")
for s in out:
    print(f"{int(s['start'] // 60)}:{s['start'] % 60:05.2f}  {s['seconds']:6.2f} s  {s['name']:7s} {' '.join(l['id'] for l in s['lines'])}")
print(f"in all {int(start // 60)}:{start % 60:05.2f}")
