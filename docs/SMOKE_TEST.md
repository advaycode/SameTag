# The first real run

This turns "works in simulation" into "works with Clothsy". You do it, with the key. It costs **three
credits** if every picture arrives, and sends four photos to Clothsy.

Nobody has done this yet. Until you have, don't say the Clothsy part works.

## Before that: five minutes on a real phone, no key

So far the app has only run in Edge and Chromium, on a computer that pretends to be a phone. Nobody has
opened it in Safari or Firefox. The practice closet needs no key and sends nothing to Clothsy, so try that
first, on an iPhone and on an Android phone if you can get both.

1. Put the phone in the same Wi-Fi as this computer. Then build and start it here:

   ```powershell
   npm run build
   ```

   ```powershell
   npm run start
   ```

2. `ipconfig` shows this computer's address, under "Wi-Fi", "IPv4 Address". On the phone open
   `http://<that address>:3000/practice`. If nothing comes, Windows is keeping the phone out: let Node.js
   through its firewall, for private networks only.

- [ ] The rail follows the finger, also when it rests on the coat first. The tag swings.
- [ ] "See the coats", "See it on me", "Take it", "I'll take it", then "Measure a small coat": type 65. The keyboard
      goes away again, and nothing stays pushed out of place.
- [ ] "Kids' coats", in the bar at the bottom: the way there goes through the hole in the tag. Type 58, "next", 44, "done".
- [ ] "Volunteers", in the same bar, then "A small coat came in": the keyboard's "next" key goes from box to box.

## Have ready

- [ ] Clothsy is running. In the last week of December 2026 it took photos but no orders. Its team says that it is
      [back since January 1, 2027](https://hackthefashion-global-26.devpost.com/updates/48579-we-re-back-online-200-free-api-credits-applications-reopened).
- [ ] The `CLOTHSY_API_KEY`. Whoever holds it is 18 or older.
- [ ] [Clothsy's terms](https://clothsyai.fabricvton.com/tos) still say "Last updated January 1, 2027". They
      changed three times in two weeks. If the date is newer, read them first: the app and the release say what the
      terms of that day say. The date is in `src/lib/shared/contract.ts`, the release in `scripts/build-print.ts`.
- [ ] **One adult** who signed [the release](print/release.pdf). They know that Clothsy keeps their
      photo and the pictures for 90 days and trains its AI on them. Second best: do it with yourself,
      if you are 18 or older.
- [ ] Their photo: alone, head to knees, facing the camera, arms a little away from the body, plain
      wall, no coat on. JPEG or PNG, up to 4 MB.
- [ ] Photos of two real grown-ups' coats, zipped up, flat on a plain floor, from straight above. Take two
      that look different, like a dark puffer and a long wool coat.
- [ ] A tape measure.
- [ ] The photos are **not** in this folder.

## Set up

1. Copy the settings file and fill it in yourself. The key goes nowhere else: no chat, no screenshot.

   ```powershell
   Copy-Item .env.example .env.local
   ```

   ```
   CLOTHSY_API_KEY=<your key>
   SAMETAG_MODE=live
   SAMETAG_VOLUNTEER_CODE=<any word>
   SAMETAG_JUDGE_CODE=<another word>
   SAMETAG_SESSION_SECRET=<any long random string>
   SAMETAG_CREDIT_FLOOR=50
   ```

   On an account with only 20 credits, use a floor of 6.

2. See what is on the key. This is free. Write the number down.

   ```powershell
   npm run balance
   ```

3. Build it and start it. This is what judges will get, and only here the seconds are real: the
   development server is slower.

   ```powershell
   npm run build
   ```

   ```powershell
   npm run start
   ```

## 1. The volunteer in two coats (two credits)

1. Open http://localhost:3000/counter and type the volunteer code.
2. **The volunteer:** tick "I have their signed release on paper", set the day it ends, pick the photo and
   press "This is our volunteer".
3. **Hang a coat**, twice: pick the photo of the coat, say what it is, type the three lengths.
4. **Make the pictures.** The coats hang there cut out: is all of each one there, and none of the floor? Then
   press "Make 2 pictures" once. The first one goes alone, "1 being made, 1 waiting", with a running clock.
   The second starts when that one has worked.
5. When both are done, write down the seconds and the credits before and after.

"Clothsy is not working right now" above the coats means that it is still down. Nothing was charged. Press
"Make 2 pictures" again another day.

- [ ] Both pictures arrived. They are this person, in these coats.
- [ ] Two credits fewer than before.
- [ ] **Check the pictures:** hold each real coat next to its picture. Colour, length, collar, pockets,
      fastening. Press "It matches", or "It doesn't" and what is wrong.
- [ ] In a private window, http://localhost:3000 shows a picture only after "It matches".

## 2. A visitor in one of them (one credit)

Do this as the visitor, on the front page. Use this computer, with the window as narrow as a phone. A real
phone needs a web address that starts with https: see "Put it online" in [the README](../README.md).

1. Open the browser's developer tools on the Network tab first: it only records while it is open.
2. Press **See it on me**, type the judge code and pick the photo. Until you agree, no `photo` may turn up
   in the list. `judge` may, for the code, `rail`, every 20 seconds, and `icon.svg`. So may a row that
   starts with `blob:` and has 0 B: that is your photo, shown from this browser's own memory.
3. Read the consent screen. Press "I am 18 or older and I agree".
4. Wait. Cross-check the clock on the page with a stopwatch.

- [ ] The waiting line names real steps, and never a percentage.
- [ ] The picture lands with "AI-generated picture of you. From tap to picture N s." Note N.
- [ ] Network tab: one `photo`, one `tryons`, a few rows named after the job that ask whether it is ready,
      then the picture straight from a Clothsy address, and one `seen`, which sends only how many
      milliseconds it took. The word `clothsy_` is nowhere in it.
- [ ] Press "How was this picture made?" under its name, only "How?" on a phone. The tag turns over: photo
      sent once, coat photo "sent earlier", started, asked, ready.
- [ ] **Remove my photo** brings the volunteer back.

**If the picture is refused because of where it comes from,** add its host to `SAMETAG_RESULT_HOSTS`, then
build and start it again as above. The setting adds to Clothsy's own hosts and does not replace them. Then
dress the rail again: its picture is fetched for nothing. A visitor's is lost with the restart, and is a
new try-on.
You see one of these:

- On the rail: "The finished picture could not be fetched." The server log says `result-not-saved` with
  the host.
- On the phone: "The picture came from a place we don't know." The log says `result-host-not-allowed`
  with the host.
- "The picture would not load": the browser blocked it, and its console names the address.

## 3. The AI label is still inside

The app refuses a volunteer's picture without the label, so step 1 has shown that it was there. To
see it yourself, open `.data/pictures/`, take the newest file, and with ExifTool installed:

```powershell
exiftool -XMP-iptcExt:DigitalSourceType <file>
```

It ends in `compositeWithTrainedAlgorithmicMedia`.

## Write it down

One line per try-on in `trials/trials.csv`, failures too ([how](../trials/README.md)). The app adds up
every wait a visitor had by itself. The log is for what only you can see: is the picture right?

## If something fails

Read the message before you press anything again.

- **On the rail,** a message with "Making it again" means that the next press is a new try-on. After any
  other message it sends the same key, and that is never charged twice.
- A coat "was not sent" when the one before it did not work. Nobody has ordered its picture yet, so it
  costs its credit when you dress the rail again.
- **On the phone,** "Try again" and "Ask again" send the same key. "Try once more" is a new try-on. If the
  page is loaded anew during the wait, pick the same photo for the same coat: it is the same picture, and
  costs nothing more.
- **After a restart** the rail's own pictures are collected, and a run that was stopped stays stopped. A
  picture that a visitor was waiting for is lost.
- A photo that Clothsy refused is not sent again. Take another one.

"The file came without Clothsy's AI label" means the picture is there, and we did not keep it. Pressing
again fetches the same file for nothing. If it still has no label, `SAMETAG_REQUIRE_LABEL=off` lets it
through. Ask Clothsy first why it is missing: the contest counts on it.

## Afterwards

- Counter, **The volunteer**: the button there removes their photo and every picture of them here.
- What Clothsy has stays there for 90 days. Earlier: support@fabricvton.com. That does not undo what
  its AI has learned.
