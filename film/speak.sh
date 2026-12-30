#!/bin/sh
# The voice, line by line, on this computer. Needs power: python hwq … -- sh film/speak.sh
cd "$(dirname "$0")/.." || exit 1
mkdir -p film/voice
python - <<'PY'
import json
from pathlib import Path
d = json.loads(Path("film/narration.json").read_text("utf8"))
jobs = [{"text": l["text"], "voice": l.get("voice", d["voice"]), "speed": l.get("speed", 0.95), "out": str(Path("film/voice").resolve() / f"{l['id']}.wav")} for l in d["lines"]]
Path("film/voice/jobs.json").write_text(json.dumps(jobs), "utf8")
PY
# The helper that starts the voice is from another library, which is not in here. VOICES says where.
python "${VOICES:-../mograph/audio/voices/voices.py}" batch film/voice/jobs.json
