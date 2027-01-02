#!/bin/sh
# The film's own scenes, one after the other, each as long as film/plan.json says and a little more.
#   sh film/render.sh [scene …]
cd "$(dirname "$0")/.." || exit 1
python film/plan.py > /dev/null
python - "$@" <<'PY' | while read -r name scene to options; do
import json, sys
GREEN = {"x2": -43.4, "y2": 16.5, "k2": 12.2, "x3": -20, "y3": 24, "k3": 12.5}
plan = {s["name"]: s for s in json.load(open("film/plan.json", encoding="utf8"))["scenes"]}
def of(name, *cues):
    all_ = {"seconds": plan[name]["seconds"]}
    for c in cues:
        v = plan[name]["cues"][c]
        all_ |= {f"{c}{i}": one for i, one in enumerate(v)} if isinstance(v, list) else {c: v}
    return all_
# Four of them are the same hallway: a peg without a coat, its coat, the next morning, and another winter. It is measured in
# centimetres: see `hooks`.
hallway = {"scene": "hooks", "k0": 8.4, "x1": -4}
jobs = {
    "photos": of("photos", "one", "aside", "coats", "turns"),
    "worn": of("worn", "back"),
    "drive": of("drive", "big", "free", "bring", "if", "size"),
    "hall": {**of("hall", "wide", "shut", "own"), "from": 0.2},
    "sizes": of("sizes", "stop"),
    "door": of("door", "leave"),
    "hole-last": {**of("filled", "from"), "long": round(plan["filled"]["cues"]["there"] - plan["filled"]["cues"]["from"], 3)},
    "hole-both": of("end", "meet"),
    "hole-first": of("hole"),
    "evening": {**hallway, **of("evening"), "x0": -50, "stop": plan["evening"]["cues"]["bare"]},
    # It begins as large, and in the same place, as the coat under the star in the last picture of `pool` in film/shots.mjs.
    "lands": {**hallway, **of("lands"), "lands": 0, "says": 0.9, **GREEN},
    "morning": {**hallway, **of("morning", "hit"), "out": 1, "x0": -34, "stop": 2.2},
    "snow": {**of("snow", "land"), "stop": 3.3},
    "next": {**hallway, **of("next", "grow", "bigger", "smaller"), "x0": -17.5, "x1": 29, "y0": 17.5, "y1": 23, "k0": 14.2, "k1": 12.4, "go": plan["next"]["cues"]["bigger"] + 0.05, "stop": plan["next"]["cues"]["smaller"] + 0.5},
}
for name in sys.argv[1:] or jobs:
    one = jobs[name]
    print(name, one.pop("scene", name), round(one["seconds"] + 0.4, 3), " ".join(f"--opt {k}={v}" for k, v in one.items()))
PY
  for try in 1 2 3 4; do
    # shellcheck disable=SC2086
    node film/stage.mjs clip "$scene" --out "film/out/new-$name.mp4" --to "$to" --size 1920x1080 --crf 12 $options 2>&1 < /dev/null | grep -v 404 | grep -v "ms each"
    # Whole only if it can be opened: that is what a film without its end cannot.
    ffprobe -v error "film/out/new-$name.mp4" && mv "film/out/new-$name.mp4" "film/out/$name.mp4" && break
    echo "$name: once more ($try)"
  done
done
