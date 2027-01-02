# SameTag

**Take a coat. Bring a small one for a kid, if you have one.**

SameTag is a coat rail for places that give coats away. Every coat on it is free. Its tag asks for one
thing back: a small coat that some kid has outgrown, in a size the closet is missing. The tag tears in
two with the same number on both halves: one leaves with the big coat, the other goes on the small one.
No small coat? Take the big one anyway.

Then the small coats go round, in a **coat pool** that many families share. For each kid somebody types in two
lengths from a tape measure. When a coat gets too small, the app works out which smaller kid it fits, and the
coat moves on. So one coat that comes in can help several kids in a row. A children's home can put up its kids
like any family. [docs/POOL.md](docs/POOL.md) says how it works.

That works only if people want the big coats. So one adult volunteer is photographed once, and the
Clothsy AI try-on API shows every one of them on a person, not on a hanger.

An adult can also see a coat on themselves, with one photo and after a clear yes. The AI is only
meant to see adults who said yes. A child is two numbers and a tape measure: no photo, no name, no
age, and nothing about a child is ever sent to the AI.

Built for HackTheFashion Global '26, track **Fashion for Everyone**.

![The first screen: Take a coat. Bring a small one. Four steps next to the paper tag of coat number 27](docs/screens/how.jpg)

**[Try it in your browser: advaycode.github.io/SameTag](https://advaycode.github.io/SameTag/)**. That is the
practice closet, all of it in your own browser. Nothing you do there is sent anywhere.

**Status.** No live picture has been made yet. The calls to Clothsy are written against its published docs and
tested with scripted answers, and the demo pictures are stand-ins: its try-on API was down for every team in the
last week of December, and is [back since January 1](https://hackthefashion-global-26.devpost.com/updates/48579-we-re-back-online-200-free-api-credits-applications-reopened).
The first live run takes a key and two consenting adults: [docs/SMOKE_TEST.md](docs/SMOKE_TEST.md).

![The coat pool: a man in a camel coat, the yellow coat he brought, and four kids' hooks from big to small, each with a picture over it](docs/screens/pool.jpg)

## Try it yourself

Open [the practice closet](https://advaycode.github.io/SameTag/), or [start it here](#run-it) and open
http://localhost:3000/practice. Its coats are our own, sewn in 3D, and the two people who wear them
[do not exist](art/people/README.md): AI made them. It needs no code, no photo and no key, every visitor
gets a private copy, and every page of it says that it is practice. The first screen says the whole swap in
four steps, and the menu is the same on every page: Coats, Kids' coats, Coat pool, How it works, Volunteers.
You can be everybody:

1. **Coats.** Press "See the coats". The arrows beside the coat bring the next one. You can push the coats too:
   finger, mouse, wheel or arrow keys. The coat you pushed is on the volunteer once it has passed. Tap the
   volunteer and the tag is out of the way for four seconds.
2. **See it on me.** Press it on any coat. Somebody AI-made stands in for you and nothing is sent. The steps
   and the queue are those of a real picture, the seconds are not. Then press "How was this picture made?"
   under its name, only "How?" on a phone: the tag turns over and lists the calls that a live picture takes.
   Picking a photo of your own, and the page that asks before anything is sent, are only in a closet of your
   own: start the app, hang a first coat at http://localhost:3000/counter, and press "See it on me" at
   http://localhost:3000.
3. **The tag.** On number 27 press "Take it", then "I'll take it": the coat is yours, and the tag tears. Now
   the page helps with the small one. Press "Measure a small coat" and type a sleeve of 65 cm: the page
   holds it against the tag, and the number never leaves the device. Then press "Done" and "Open my pickup
   page": it says what to say at the closet, and it has your half of the tag.
4. **The counter.** Now be the volunteer. On your pickup page, "Open the practice counter" opens it in a new
   tab, with number 27 filled in. Pick the yellow puffer coat. "Was this coat already on its way to a charity?"
   keeps the count honest: only a "No" is a coat that the tag brought in. Press "Take it in". It fits a size
   somebody asked for, so two paper tags have to ask for another one now, and the counter says which. Press
   "They are here now", then "It fits".
5. **The other half.** Look at your pickup page again: "The other half went home. It fit." With the two tabs side
   by side you can watch it change.
6. **Kids' coats.** Go back to the coats and press "Kids' coats" in the menu. The way there goes through the
   hole in the tag, and through the coats on the rail. Measure a hoodie or a jacket that fits the child now and type a
   sleeve and a width. With 58 and 44 all three coats fit. With 80 and 60 nothing does: the yarn at each cuff
   shows how much of the arm a coat would leave bare, and the page asks whether the closet should look for one,
   with the size on a tag or not. A coat that is 2 cm too small at most can be kept all the same: 62 and 42
   show that.
7. **The coat pool.** It opens with an example. One coat came in, and four kids wait. Press "Pass them down":
   the yellow coat goes to the biggest one, that one's old coat to the next, and so on. "Let them grow" goes on
   with the same coats, and "Try a smaller coat" shows a shorter line. Then press "Get a coat for a kid" and put
   up a hook of your own: a picture, "None", and a jacket of 58 and 44 cm. A coat is kept for it, with a code for
   the counter. With 52 and 39 the closet has to look for one.
8. **A whole rail.** "Volunteers", in the menu, leads to the same counter. Press "Check the pictures", and
   there "Make all 7 once more": now you see the queue at work, and one picture comes out wrong on purpose.
   Then check them, "It matches" or "It doesn't" for each: until somebody has, the rail shows the volunteer
   without that coat.

| Pick a coat | See it on me |
| --- | --- |
| ![The volunteer, an AI-made person, in a camel overcoat between other coats on the rail](docs/screens/rail.jpg) | ![Somebody else AI-made in the same camel overcoat, on a green wall](docs/screens/on-me.jpg) |

| Kids' coats | Does it match? |
| --- | --- |
| ![Three small coats that fit a sleeve of 58 cm, with mittens at the cuffs](docs/screens/for-a-child.jpg) | ![An olive parka that came out purple, and two buttons: It matches, It doesn't](docs/screens/check.jpg) |

## Run it

Needs Node 24, or 22.18 and later 22.

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:3000. With nothing configured it runs as a simulation, labeled on screen, and no credit
can be spent.

| Command | What it does |
| --- | --- |
| `npm run build`, then `npm run start` | Production build and server. |
| `npm run check` | Types, lint, unit and integration tests, production build. |
| `npm run test:e2e` | Browser tests on a desktop and a phone screen, against a production build in simulation. |
| `npm run balance` | Prints the credits left on your Clothsy key. Free. |
| `npm run trials:summary` | Sums up your hand-kept log of live try-ons ([trials/](trials/README.md)). |
| `npm run print:build` | Redraws the printable tag and the release form in `docs/print/`. |
| `npm run practice:build` | Rebuilds the practice closet from `art/`. |
| `npm run site:build`, then `npm run site:serve` | The copy without a server, as files in `site/out`, and a look at it. |
| `npm run test:site` | Browser tests of that copy. |

Browser tests need a Chromium: run `npx playwright install chromium` once, or use a browser that is
already there with `$env:PW_CHANNEL = "msedge"`. The app has not been tried in Safari or Firefox yet, nor
on a real phone: that is the first page of [docs/SMOKE_TEST.md](docs/SMOKE_TEST.md).

## A real closet

1. Copy `.env.example` to `.env.local` and fill it in yourself, in your editor. It is ignored by
   Git. Set `CLOTHSY_API_KEY`, `SAMETAG_MODE=live`, `SAMETAG_VOLUNTEER_CODE`, `SAMETAG_JUDGE_CODE`
   and `SAMETAG_SESSION_SECRET` (any long random string). Two settings belong to your opening hours:
   `SAMETAG_CLOSET_PICKUP` says where and when people can come, and whoever a coat is kept for reads it on
   their pickup page. `SAMETAG_HOLD_HOURS` is how long it is kept, which has to last until you are open again.
   Every other setting has a default that the file explains.
2. Run `npm run balance`, then start the app and open `/counter`.
3. **The volunteer:** one adult with a signed [release](docs/print/release.pdf) and an end date.
   One button removes their photo and every picture of them.
4. **Hang a coat:** a photo of it on a plain floor from straight above, and three lengths. The app
   cuts it out and hangs it to scale.
5. **Make the pictures:** one try-on per coat. The first goes alone, so a photo the AI cannot use
   costs one try and not twelve.
6. **Check the pictures** against the real coats: color, length, collar, pockets, fastening. If one of
   them is wrong, the picture doesn't match. Nobody but volunteers sees a picture before somebody has said
   that it matches.
7. **We didn't have their size:** a size somebody asked for. It goes on the next free tag, and the counter says
   what to write on the paper one.

Print the [tag](docs/print/tag.pdf) at 100% on stiff white card.

## How it uses the Clothsy API

| When | Call | What the app adds |
| --- | --- | --- |
| A photo of a person, or of a coat | `POST /images` | Each is checked, turned upright, stripped of location and device data, and sent once, also when the page is loaded anew and the same photo is picked again. The id is used until it expires after 24 hours, a coat's by every visitor. |
| One person in one coat | `POST /tryons` | An `Idempotency-Key` that is the same for every retry, so a double tap or a lost answer cannot pay twice. Neither can a reload in the middle of the wait: the same coat on the same photo is the same picture. A rail that was being dressed when the server stopped goes on without paying again. |
| Is it ready? | `GET /tryons/{id}` | The server asks and the browsers wait on the server, so a room full of phones never polls Clothsy. A picture somebody is watching is asked about every 2 seconds, and the coats on the rail take turns. When to look first is learned from the last pictures. |
| Credits | `GET /account` | Shown before and after a rail is dressed. A floor keeps the last ones for whoever they are meant for. |

- **Two lanes, people first.** The account may start 12 try-ons a minute. The app uses 11, and a
  rail that is being dressed may use 8 of them, so somebody with a phone always gets through.
- **The volunteer's pictures are kept byte for byte**, named by their SHA-256, and refused if Clothsy's
  AI label (`compositeWithTrainedAlgorithmicMedia`) is not in the file. A visitor's picture comes
  straight from Clothsy, untouched. No canvas and no image optimizer is used on either.
- **The back of every tag** lists the calls that made its picture. Under a visitor's own picture stands
  the time from tap to picture, with the middle and the slowest of every wait a visitor had.
- **Errors are read by their code.** 429, 500, 502, 503 and lost connections are tried again with the
  same key, after `Retry-After` or a growing pause. 400, 401, 402, 403, 413 and 422 never are.
- A picture is never the start of the next one: every try-on uses the person's own photo.

## What it keeps

| What | Where | How long |
| --- | --- | --- |
| A visitor's photo | In their browser. After a yes it passes through this server to Clothsy, and is never written to disk here. | Until "Remove my photo" or until the page closes. This server remembers only Clothsy's id for it and a checksum of the file, for a day at most. |
| A visitor's picture | On Clothsy's server. This app holds only the link. | The link dies after 24 hours. |
| The volunteer's photo and pictures | `.data/` on this server | Until a volunteer presses one button, or the release ends. |
| Coats, tags and sizes | `.data/` on this server | Until a volunteer removes them. A child's size goes 30 days after it is filled, or after 30 days in which no volunteer read it. A finished swap (its number and the two coats, no name) stays until `.data/` is deleted. |
| A kid's hook in the pool: a picture out of twelve, two lengths, and which coat they wear | `.data/` on this server | The two lengths go when a coat fits. The hook stays until the family takes it down, or until nobody has opened its link for 400 days. |
| Who took what | Nowhere. A tag has a number and a private link, never a name. | |

Clothsy keeps the photo, the coat picture and the result for 90 days, failed tries too. Its staff can see
them to check quality and safety, and it trains its AI on them. The app says so on the consent screen,
before anything is sent, with two buttons of the same size. Earlier deletion: support@fabricvton.com. It
does not undo what the AI has learned.

In memory, for as long as a visit lasts, this server also keeps its last four answers to it. If a
connection drops and somebody presses again, they get the same answer and nothing counts twice.

No accounts, no analytics, no cookies except the session's. Logs hold codes and counts, never a
photo, a link, a title or the key.

## Put it online

It is **one Node process with a folder**. Sessions, the queue and the limits live in memory, and the
closet lives in `.data/`. So use a small server or any host that keeps one instance running with a
disk. A serverless host, or two instances, will not work as it is.

- Set `CLOTHSY_API_KEY`, `SAMETAG_JUDGE_CODE`, `SAMETAG_VOLUNTEER_CODE` and `SAMETAG_SESSION_SECRET` on
  the host. In production, the live try-on stays off without the first two and the counter stays shut
  without the third. A missing key never turns into a simulation.
- Point `SAMETAG_DATA_DIR` at the disk that survives a restart.
- Serve it over HTTPS. Behind a proxy that rewrites the Host header, set `SAMETAG_PUBLIC_ORIGIN`.
- `SAMETAG_CREDIT_FLOOR=50` keeps 50 credits for judging, restarts included. With only 20 credits, use 6.
  When judging opens, set it to 0, and `SAMETAG_GLOBAL_GENERATION_CAP` to at least the credits that are
  left. Its default of 40 counts every try-on since the server started, the rail's coats included.
- Give judges the access code privately, in Devpost's testing notes. Everybody can use `/practice`
  and see the real rail without it. Keep it working through **January 29, 2027**: judging ends that day.

The version with a server has not been put online yet.

### Without a server

[advaycode.github.io/SameTag](https://advaycode.github.io/SameTag/) is made of files, and GitHub Pages serves
them. A place like that can keep no secret, so the key must never go there: it would be everybody's. That is
why the copy is the practice closet and nothing else. It has the same pages, and the code of the server too:
`npm run site:build` packs that into one script, which answers in the browser instead of over the network.
What a visitor does stays in their browser's own storage. Whoever comes back more than a day after the last
change finds everything as it was at the start.

For a copy of your own, set `SAMETAG_SITE_URL` to its address, build, and put `site/out` there. On GitHub
Pages `npm run site:publish` does that: it puts the files on the branch `gh-pages`.

## Tests

`npm run test` runs 815 unit and integration tests, and `npm run test:e2e` runs 345 browser tests
on two screen sizes. `npm run test:site` takes 214 of them and of its own to the copy without a server. The
provider is scripted or simulated in all of them: no test can reach Clothsy or spend a credit. Four things
they hold on to:

- nothing leaves the device before a yes, and one button takes it all away again;
- a double tap, a lost answer, a reload or a restart while the rail is dressed never pays twice;
- no private link, no name and no family's code is in anything public;
- in 4,000 small made-up towns, no possible plan for the coats is better than the one the pool picks.

## The code

```
src/lib/closet/        which coat reaches which child, and who gets which one: pure rules over tape lengths
src/lib/measure/       lengths as whole micrometers, so cm and inches never drift
src/lib/tag/           the tag as one drawing: the paper one and the one on screen
src/lib/client/        what the browser does: the photo, the consent, one try-on at a time
src/lib/server/
  providers/clothsy.ts the only file in the app that talks to Clothsy
  desk.ts              the queue: two lanes, limits, polling
  closet/              coats, tags, sizes, the rail run, the disk
  handlers/            one file per side of the counter
src/components/home/   the rail: WebGL cloth, hangers and a tag on yarn, over ordinary HTML
src/components/passage/ from the rail to the kids' coats, through the hole in the tag
src/components/ui/     the menu, the four steps, and the rest that every page has
src/components/        small/ (kids' coats), pool/ (the coat pool), counter/ (volunteers), half/ (a tag's private page)
art/                   how the practice coats were sewn and rendered in Blender, and who wears them
site/                  the copy without a server: its pages, and stand-ins for what only a server has
film/                  the demo film: its words, its scenes and its sound (film/NOTES.md says how it is made)
```

Without WebGL the coats still hang there, flat. With reduced motion nothing swings, and every link just
opens its page.

## What it does not do

- **It never says a coat fits a grown-up.** The AI picture shows a look. It can get lengths wrong.
- **It never sees a child.** It knows two lengths, and says which coats are long and wide enough to try. Whether
  one really fits, the family says. The rule (sleeve up to 6 cm longer, width up to 12 cm wider) comes from 40
  pairs of published youth jacket sizes and has not been tried on real coats.
- **It promises one coat at a time.** The pool plans a whole line of kids, but it only tells a family about a
  coat that hangs at the closet. No closet, family or children's home uses it yet.
- **It does not check ages.** "I am 18 or older" is somebody's word. There is no face recognition.
- **HEIC photos are refused** with a message. Clothsy takes JPEG and PNG.
- **One closet per server.** Two places need two.

## Whose work

All code, drawings, renders and texts were made for this hackathon, starting December 21, 2026. See
[docs/LICENSES.md](docs/LICENSES.md) for the packages, the font, the two AI-made people and the note on AI
assistance.

All of it is under the [MIT license](LICENSE). The packages and the font keep their own. Photos of real
people and real coats are never part of this repository, and the license does not cover them.

`AGENTS.md` is written by Next.js, not by us.
