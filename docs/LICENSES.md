# Whose work this is

## Ours

Made for HackTheFashion Global '26, starting December 21, 2026. Nothing here existed before. Everything in
this repository is under the [MIT license](../LICENSE), except what stands under "Somebody else's".

- All code under `src/`, `scripts/`, `tests/` and `art/`, and the texts in `docs/`, `trials/` and the README.
- **The coats, the hanger, the rail, the tag, the yarn and the mittens** in `public/closet/`. They are
  3D renders of our own patterns, sewn and lit in Blender by the scripts in `art/`. No photograph, no
  downloaded model, texture or light, and no image AI was used for them.
- **The two people** who wear the coats in `public/closet/worn/` and `public/closet/you/`. They do not
  exist: an image model made their portraits, without a photo of anybody. Our own scripts put them into
  our own 3D coats. [art/people](../art/people/README.md) has the words it was asked with, and every step.
- **The printed tag and the release form** in `docs/print/`, drawn by `scripts/build-print.ts`.
- **The test pictures** in `tests/fixtures/`, drawn by `scripts/build-test-fixtures.ts`. Nobody is
  in them.
- The practice closet's sizes and codes. They are made up, and the pages say so.

## Somebody else's

Direct dependencies as installed on December 24, 2026. `package-lock.json` pins the whole tree. To
list every license in it: `npx license-checker --summary`.

| Package | Version | License | For |
| --- | --- | --- | --- |
| next | 16.5.3 | MIT | Pages and server |
| react, react-dom | 19.3.1 | MIT | Pages |
| zod | 4.6.7 | MIT | Checks every request and every answer from Clothsy |
| sharp | 0.35.6 | Apache-2.0; its libvips binary LGPL-3.0-or-later | Checks and prepares photos before they are sent, and cuts out coats. Never touches an AI picture |
| qrcode | 1.5.4 | MIT | The private link as a code to scan |
| server-only | 0.0.1 | MIT | Keeps server code out of the browser |
| @fontsource-variable/archivo | 5.3.1 | OFL-1.1 | The typeface, Archivo by Omnibus-Type, served from this app |

Only while building and testing: typescript 6.0.3 and @playwright/test 1.66.1 (Apache-2.0); vitest
5.1.2, eslint 10.17.0, eslint-config-next 16.5.3, tsx 4.23.16, esbuild 0.28.2 and the @types packages
(MIT). The practice coats were made with Blender 5.3 and Python with NumPy, SciPy, Numba, OpenCV, Pillow
and Matplotlib. None of that is part of the app. `AGENTS.md` is written by Next.js (MIT).

The two portraits in `art/people/` were made with **Z-Image-Turbo** by Tongyi-MAI (Apache-2.0), on 26
December 2026. The model is not part of the app, and the app never asks it for anything.

The voice in the film is a computer's: **Kokoro-82M** by hexgrad (Apache-2.0), run on our own computer. The
film's music and sounds come out of a script of our own, without a recording by anybody.

**Clothsy AI try-on API** (Celeby Private Limited, the company behind FabricVTON), under
https://clothsyai.fabricvton.com/tos. Called from the server only. The name says what makes the
pictures. No logo is used.

Not used: analytics, trackers, stock photos, icon or CSS libraries, music, any other AI service while
the app runs.

## Pictures of real people and real coats

None are in this repository. A volunteer's photo is covered by the release they signed, a photo of a
coat belongs to whoever took it, and neither falls under the MIT license. The app keeps them
in `.data/`, which Git ignores.

## AI assistance

SameTag was made with an AI assistant: Claude, by Anthropic, in Claude Code. The assistant wrote the
code, the tests, the scripts that render the practice coats, and first drafts of the texts. A person
chose the problem, set the rules for privacy, consent and spending, turned down the first version and
asked for one built around donated clothes for kids. The coat swap came out of that brief.

The assistant has made no picture with Clothsy. A simulation, or a picture from the practice closet, is
never shown as one. The two people of the practice closet were made with another image model, and every
page that shows them says that they are AI-made.
