# How the film is made

One command per step, from the project folder. Everything it makes lands in `film/out/`.

1. `python film/plan.py`: measures the spoken lines (`voice/*.wav`) and writes `plan.json`, when what happens.
2. `sh film/render.sh`: our own 3D scenes (`hall`, `sizes`, `hole-first`, `drive`, `photos`, `worn`, `waits`, `door`,
   `hole-last`, `hung`, `hole-both`), or some of them: `sh film/render.sh hall drive`. `node film/stage.mjs still hall 2.6,6` makes
   pictures to look at.
3. `node film/record.mjs tear --size 2560x1440`: the app, frame by frame, on a clock that stands still in between. The shots
   are in `shots.mjs`: `how` (which goes on into the scene `rail`), `check`, `you`, `tear`, `kids`, `fit`. `--still 1,4` for
   pictures.
4. `node film/steps.mjs` and `node film/titles.mjs`: the small tags with the number of a step or the name of a place, and
   the few words on the picture. Words and places of those are in `titles.json`.
5. `python film/sound.py`: the music, the sounds, the voice, and its own checks. When something was seen comes from
   `cues.json`, which the recorder writes.
6. `python film/cut.py`: `film/out/SameTag.mp4`. `--captions` writes `SameTag.srt`. `--size 1280x720 --crf 18` for a draft.
7. `python film/flashes.py film/out/SameTag.mp4`: looks for single pictures that don't belong between the ones around them.

**With your own voice:** say the lines of `narration.json`, save each as `voice/<id>.wav`, start again at 1. Or speak
over `out/sound/no-voice.wav`.

**What is not in here:** the finished film, and two helpers from another library of ours, the limiter that `sound.py` uses
and what starts the voice for `speak.sh`. `MIXER` and `VOICES` say where they are. Python needs numpy, scipy and
soundfile, and the cut needs ffmpeg 9.

**What runs behind it.** `how`, `check`, `tear`, `kids` and `fit` are the copy that is live on github.io (`site/out`, port
3220: `npm run site:build`, then `npm run site:serve`). `you` needs the version with a server, in simulation mode, on port
3225:

- `SAMETAG_MODE=simulation`, `SAMETAG_VOLUNTEER_CODE=counter-test-code`, `SAMETAG_DATA_DIR=.data/film`,
  `SAMETAG_SIM_DELAY_MS=13000` and `FILM_SLOW=6`, then
  `node --require ./film/slow.cjs node_modules/next/dist/bin/next start --port 3225`.
- `FILM_SLOW=6 node film/fill.mjs http://localhost:3225` fills its rail once, through the counter, as a volunteer would.
- Start it anew before each take of `you`: it learns how long a picture takes, and then asks for the first time much later.

**What is different from the app as it ships.**

- `slow.cjs` is loaded into that server and slows its clock, because the camera needs longer than the film lasts.
- No picture is ever late. The recorder's clock stands still until every picture on the page is there.
- In `you` the wait is as long as the voice speaks of it, and the seconds the app would show are hidden: a simulation says
  nothing about how long Clothsy takes. The picture itself is let through on the word.
- Left out of the picture, because the film has no time to read it: in `check` the lines about the practice closet and the
  last answers under "What is wrong?", in `tear` everything next to the tag once it tears, on the phones the small print and
  the button under the headline, in `kids` the blinking cursor, the line that says there is nothing to
  pick up, and what hangs next to the yellow coat while the voice speaks of it. `kids` ends with the press on "Keep it for
  us", before the page that comes then.
- The phones are drawn around the real pages, and so are the finger, the paper with what is asked of Clothsy, and the red lines
  under words that are being said. The camera's moves are the film's. In `tear` the tag tears at half speed.
- The rest is the app. The purple parka in `check` is what the practice closet shows everybody,
  and there the page adds that it is wrong on purpose. In the film the voice gives it as an example.
- `drive`, `photos`, `worn`, `waits` and `hung` are our own scenes, not the app, with the coats and people of the practice
  closet.
- The try-ons are simulated: AI-made people in our own 3D coats, like everywhere in the practice closet.
