#!/bin/sh
# The film's own scenes, one after the other, each as long as film/plan.json says and a little more.
#   sh film/render.sh [scene …]        python hwq … --gpu -- sh film/render.sh
cd "$(dirname "$0")/.." || exit 1
python film/plan.py > /dev/null
python - "$@" <<'PY' | while read -r name to options; do
import json, sys
plan = {s["name"]: s for s in json.load(open("film/plan.json", encoding="utf8"))["scenes"]}
def of(name, *cues):
    all_ = {"seconds": plan[name]["seconds"]}
    for c in cues:
        v = plan[name]["cues"][c]
        all_ |= {f"{c}{i}": one for i, one in enumerate(v)} if isinstance(v, list) else {c: v}
    return all_
jobs = {
    "photos": of("photos", "one", "aside", "coats", "turns"),
    "worn": of("worn", "back"),
    "hung": of("hung"),
    "waits": of("waits"),
    "drive": of("drive", "big", "free", "bring", "if", "size"),
    "hall": {**of("hall", "shut"), "from": 0.2},
    "sizes": of("sizes", "stop"),
    "door": of("door", "leave"),
    "hole-last": {**of("filled", "from"), "long": round(plan["filled"]["cues"]["there"] - plan["filled"]["cues"]["from"], 3)},
    "hole-both": of("end", "meet"),
    "hole-first": of("hole"),
}
for name in sys.argv[1:] or jobs:
    print(name, round(jobs[name]["seconds"] + 0.4, 3), " ".join(f"--opt {k}={v}" for k, v in jobs[name].items()))
PY
  for try in 1 2 3 4; do
    # shellcheck disable=SC2086
    node film/stage.mjs clip "$name" --out "film/out/new-$name.mp4" --to "$to" --size 1920x1080 --crf 12 $options 2>&1 < /dev/null | grep -v 404 | grep -v "ms each"
    # Whole only if it can be opened: that is what a film without its end cannot.
    ffprobe -v error "film/out/new-$name.mp4" && mv "film/out/new-$name.mp4" "film/out/$name.mp4" && break
    echo "$name: once more ($try)"
  done
done
