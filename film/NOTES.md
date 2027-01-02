# How the film is made

One command per step, from the project folder. Everything it makes lands in `film/out/`.

1. `python film/plan.py`: measures the spoken lines (`voice/*.wav`) and writes `plan.json`, when what happens.
2. `sh film/render.sh`: our own 3D scenes (`hall`, `sizes`, `hole-first`, `drive`, `photos`, `worn`, `door`, `hole-last`,
   `evening`, `lands`, `morning`, `snow`, `next`, `hole-both`), or some of them: `sh film/render.sh hall drive`.
   `node film/stage.mjs still hall 2.6,6` makes pictures to look at.
3. `node film/record.mjs tear --size 2560x1440`: the app, frame by frame, on a clock that stands still in between. The shots
   are in `shots.mjs`: `how` (which goes on into the scene `rail`), `check`, `you`, `tear`, `kids`, `here`, `form`, `pool`.
   `--still 1,4` for pictures. The first picture of `lands` takes over the last one of `pool` (`GREEN` in `render.sh`).
4. `node film/steps.mjs` and `node film/titles.mjs`: the small tags with the number of a step or the name of a place, the
   four coats at the end, and the few words on the picture. Words and places of those are in `titles.json`.
5. `python film/sound.py`: the music, the sounds, the voice, and its own checks. When something was seen comes from
   `cues.json`, which the recorder writes.
6. `python film/cut.py`: `film/out/SameTag.mp4`. `--captions` writes `SameTag.srt`. `--size 1280x720 --crf 18` for a draft.
7. `python film/flashes.py film/out/SameTag.mp4`: looks for single pictures that don't belong between the ones around them.

**With your own voice:** say the lines of `narration.json`, save each as `voice/<id>.wav`, start again at 1. Or speak
over `out/sound/no-voice.wav`. Two lines were changed by hand after they were made: `door2.wav` has a fifth of a second more
silence after "the yellow coat", so that the music's answer comes before "Same tag.", and in `pass1.wav` two pauses are a tenth
of a second shorter.

**What is not in here:** the finished film, and two helpers from another library of ours, the limiter that `sound.py` uses
and what starts the voice for `speak.sh`. `MIXER` and `VOICES` say where they are. Python needs numpy, scipy and
soundfile, and the cut needs ffmpeg 9.

**What runs behind it.** `how`, `check`, `tear`, `kids`, `here`, `form` and `pool` are the copy that is live on
github.io (`site/out`, port 3220: `npm run site:build`, then `npm run site:serve`). `you` needs the version with a server,
in simulation mode, on port 3225:

- `SAMETAG_MODE=simulation`, `SAMETAG_VOLUNTEER_CODE=counter-test-code`, `SAMETAG_DATA_DIR=.data/film`,
  `SAMETAG_SIM_DELAY_MS=13000` and `FILM_SLOW=6`, then
  `node --require ./film/slow.cjs node_modules/next/dist/bin/next start --port 3225`.
- `FILM_SLOW=6 node film/fill.mjs http://localhost:3225` fills its rail once, through the counter, as a volunteer would.
- Start it anew before each take of `you`: it learns how long a picture takes, and then asks for the first time much later.

**What is different from the app as it ships.**

- `slow.cjs` is loaded into that server and slows its clock, because the camera needs longer than the film lasts.
- No picture is ever late. The recorder's clock stands still until every picture on the page is there.
- In `you` the wait is as long as the voice speaks of it, and the seconds the app would show are hidden: a simulation says
  nothing about how long Clothsy takes. The picture itself is let through a moment before "There you are."
- In `how` the headline, the four steps and the button come one after the other. In the app they are there at once.
- Left out of the picture, because the film has no time to read it: in `check` the line about the practice closet and the
  last answers under "What is wrong?", in `tear` everything next to the tag once it tears, and on its phone the small print and
  the button under the headline, in `kids` what is written next to the tag at the beginning and the button for inches, in `kids`
  and `here` the line that says there is nothing to pick up, in `kids` and `form` the blinking cursor, in `form` everything but
  the hook, the headline and the pictures while one of them is picked, and in `pool` what is written next to the hooks, and what
  is written under the coats while the camera is too near for it.
- The practice closet has a yellow raincoat of its own, and a navy duffle coat that is one centimeter too short for her. Before
  `kids` and `here` somebody else has both of them kept, so that there is only one yellow coat in the story, and really none in
  her size.
- Tag 27 asks for a sleeve of 62 to 68 cm in the practice closet from the start. In the story that is so because her mom asked.
  In the app a size that a family puts on a tag goes on the next free one, in the same words.
- Between `kids` and `here` something happens that the film does not show, and it is done in the app before the take begins:
  somebody takes the big coat with that tag, a volunteer puts her size on the list, and the yellow coat comes in under that number.
  These are two takes, and the app makes up a new pickup code for each. The film shows the same one in both, because it is one
  family.
- For two beats in `kids` the girl's gray coat hangs there, as at the start of the film. That is a piece of `hall`, laid over the
  app by `cut.py` (`BETWEEN`), so that nobody has to wonder who "that girl" is.
- In the pool's example one press on "Pass them down" sets everything off, and the coats follow each other after nine tenths of a
  second. In `pool` the press is not seen. Each coat waits for its sentence, and the last one lands with the cut into the hallway.
  How fast a coat slides is the same. In real life each of these moves is one visit to the closet. The page says so above
  its buttons. The film doesn't.
- `pool` begins at the moment the yellow coat is there. What comes before, on the page, is the man it came from.
- The gray coat's way to the star and back is the film's: the app knows without trying. The mittens that shine through the coat there
  are the film's too, and so is "18 cm too long" under it. That is how the app says it in the pool and on the kids' rail
  (`reachLine` in `src/lib/closet/words.ts`), for a sleeve of 56 cm and a reach of 38.
- `form` begins where the two lengths are typed. In the app one scrolls there first.
- "the girl", "a smaller boy", "a smaller girl" and "the kid with the star" over the hooks are the film's words, and the red
  arrows from picture to picture are the film's too. In the app there is only the picture. Nowhere does it say that the star is for
  somebody in a home: nobody but the one who put it up knows whose it is.
- "Fits, 2 cm to grow" under the star's coat in the hallway is the film's, too. In the app those words come up under its hook
  when the coat lands there. In the film that is the cut, so they come after it, made by the same code (`reachLine`) from the
  same two lengths.
- The phones are drawn around the real pages, and so are the finger, the paper with what is asked of Clothsy, and the red lines
  under words that are being said. The camera's moves are the film's. In `tear` the tag tears at half speed, and the
  first beat of the take is left out (`CLIP` in `cut.py`).
- The rest is the app. The purple parka in `check` is what the practice closet shows everybody,
  and there the page adds that it is wrong on purpose. In the film the voice gives it as an example.
- `drive`, `photos` and `worn` are our own scenes, not the app, with the coats and people of the practice closet. In `photos` the
  note in the corner is laid over it, where the app has its own on the page that comes next.
- The children's home (`evening`, `lands`, `morning`, `snow`, `next`) is made up, and built by us in 3D. No home uses SameTag yet. No
  child is in the picture, nobody says why one lives there, and the film asks for no pity. Whoever runs a home should be
  asked before a real one takes part.
- The try-ons are simulated: AI-made people in our own 3D coats, like everywhere in the practice closet.
