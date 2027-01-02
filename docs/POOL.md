# The coat pool: architecture

Too small for one kid. Right for the next.

SameTag is a free closet for coats, run by volunteers at a counter. A grown-up takes a free coat and, if they can, brings a small one for a kid. A paper tag in two halves ties the two together. That is the coat swap. The pool is what happens to the small coat after that. Try it on the site under `/practice/pool`.

Many families share one pool of coats. For each kid somebody types in two lengths from a tape measure. When a coat gets too small, the app works out which smaller kid it fits, and the coat moves on. It can do that for years, from the biggest kids down to the smallest.

This is an addition to the coat swap, not a second app. It uses the same closet, the same counter, the same tags and the same tape measure.

## An example

These are the made-up kids on the pool's page. Three of them have a coat that got too small. The star has none at all.

| Kid | Needs (sleeve / width) | Wears | | After one coat came in | |
| --- | --- | --- | --- | --- | --- |
| moon | 62 / 41 cm | gray parka, 56 cm | 6 cm too short | the yellow puffer, 65.7 cm | 3 cm to grow |
| boat | 54 / 37 cm | blue fleece, 48 cm | 6 cm too short | gray parka, 56 cm | 2 cm to grow |
| leaf | 46 / 33 cm | mint puffer, 40 cm | 6 cm too short | blue fleece, 48 cm | 2 cm to grow |
| star | 38 / 29 cm | nothing | | mint puffer, 40 cm | 2 cm to grow |

The sleeve is taped from the middle of the back of the neck, over the shoulder, to the end of the sleeve. The width is from armpit to armpit, zipped up and flat. For the coats the table names only the sleeve.

A grown-up sees himself in a coat, takes it, and brings a yellow kids' coat. It is far too long for the star. But it fits the moon, the moon's old coat fits the boat, and so on. One coat came in, and four kids have one that fits.

Then they grow, and there is a new kid, the fish, who has none. One more coat comes in, and all five get one that fits. By then three of the coats are on their third kid.

Four in a row is a good case, not the usual one. A line ends where a coat is not brought back or fits nobody. On the page anybody can try a smaller coat and see how many kids it helps: three, two or one.

## Who does what

| | Does | Sees |
| --- | --- | --- |
| **Grown-up** | Sees themselves in a coat, takes it, brings a small one | How many kids got a coat that fits because of it. Never who |
| **Whoever looks after a kid** | Puts up a hook: a picture, two lengths, and whether there is a coat now. Says when it gets too small. A whole family, or a home with up to 12 kids, fits on one link | Their own hooks, behind that private link |
| **Volunteer** | Takes coats in, hands them out, checks old ones in a quiet hour | Codes, sizes, who has no coat, and who did not come. Never the pictures, and never which hooks belong together |
| **Engine** | Decides which coat goes to whom | Two lengths, days waited, which coat they wear, which ones were no good, and a word that is the same for every kid in one home |
| **Clothsy** | Makes the picture that lets a grown-up want the coat | One adult who agreed, and one coat. Never a kid, and never a kid's size |

## Where Clothsy comes in

It starts the line. Coat drives are often short of kids' sizes while grown-ups' coats are there ([Chicago, November 2025](https://www.cbsnews.com/chicago/news/mr-dads-fathers-club-coat-drive-december/)). So a grown-up gets a coat they want, and its tag asks for the small one that is missing. They take it once they have seen themselves in it. That is the try-on, and with the small coat they bring, a whole line of kids can move.

```mermaid
sequenceDiagram
    actor G as Grown-up
    participant A as SameTag
    participant C as Clothsy API
    actor V as Volunteer
    participant E as Engine
    actor F as Families

    F->>A: one of twelve little drawings, two lengths, too small or none
    V->>A: has read it, the sleeve may go on a tag
    A->>E: who waits, what is here, what is worn
    Note over A,E: these old coats once came from here, so their lengths are known
    E-->>V: one coat with a sleeve of 62 to 68 cm could help up to 4 kids
    A-->>G: a tag: this coat is free, bring a small one if you have one
    G->>A: see it on me (adult, agreed, their own photo)
    A->>C: POST /images, POST /tryons, GET /tryons/{id}
    C-->>G: their picture in the coat
    G->>V: takes it, brings a yellow kids' coat
    V->>E: 65.7 cm, 45.7 cm
    E-->>V: keep it behind the counter for KDT-417
    F->>V: the moon gets it and leaves the gray parka
    V->>E: the gray parka is clean and whole
    E-->>V: it fits MRA-208
    Note over V,F: and so on, down to the star
```

Clothsy is for adults, so the kids' side has no camera and no way to a try-on, and no text here says that a picture measured or matched anything. Kids are matched by a tape measure only. The server code for the pool never calls the try-on: [`handlers/pool.ts`](../src/lib/server/handlers/pool.ts) does not import it, and a test holds it to that.

## The rule

The engine is [`src/lib/closet/pool.ts`](../src/lib/closet/pool.ts). It looks at all kids and all coats at once, and goes by these rules, in this order:

1. **Nobody gives up a coat before there is another one for them.** No trade, no deposit, no "first bring yours".
2. **In the same home first.** What one kid has outgrown goes to a smaller one there. The pool gets what nobody in that home can wear, or needs. It may also leave the house if each kid there who could wear it is getting one that hangs at the closet already, and one more kid is helped that way.
3. **Kids without any coat come first.** As few as possible are left with none. If a coat that hangs at the closet fits one of them, they wait for nobody else.
4. **Then as many kids as possible.** Every week that somebody has waited counts like one more kid, for up to a year. Kids without any coat still come before that.
5. **Between plans that are as good:** whoever came first, then coats that are here already, then the closest fit, so that the big ones stay for the big kids.
6. **Every line begins with a coat that is really here.** Kids never trade in a ring, so two families never have to come at the same minute.

A coat fits if neither the sleeve nor the width is too small, and if the sleeve is at most 6 cm and the width at most 12 cm bigger ([`match.ts`](../src/lib/closet/match.ts)). It is the same rule that the closet has used from the start.

### Only the first step is a promise

The engine plans the whole line, but the closet only keeps and announces a coat that hangs there. The next one is planned again when it has really come back. So a plan changes when a family does not come, when it keeps the old coat, or when a kid without a coat can wear what has just come back. No promise is broken. Nobody reads "a coat is coming" and waits for something that is still on another kid.

It can only plan with coats it has measured. An old coat from home has no lengths until it is taped at the counter, so such a line is found one coat at a time.

### What should come in next

For each kid who is left, the engine also answers: if somebody brought a coat in this size, how many kids could get one, at most? In the example a sleeve of 38 to 44 cm helps one kid. A sleeve of 62 to 68 cm helps four. The volunteers see the best one on their list of sizes, for whoever asks what to look out for. One that also fits a kid without any coat goes to them first, and then it helps fewer.

The tags on the coats stay as simple as they were. Each asks for the sleeve of one kid: first those who have no coat, then those who have waited longest.

### How it is worked out

It is an assignment problem. Rows are the kids who need a coat. Columns are the coats at the closet, the coats that kids in line will leave, and "stay as you are". Each pair is worth two whole numbers, and the first one counts more than all second ones together:

| | |
| --- | --- |
| First number | has no coat at all (by far the most); for those, the coat is at the closet already; then one kid and the days they have waited |
| Second number | the place in line, at the closet already, how close it fits |

[`assign.ts`](../src/lib/closet/assign.ts) finds the best plan of all with the [Hungarian method](https://en.wikipedia.org/wiki/Hungarian_algorithm) from 1955, not a good guess. That matters here: giving each coat to the first kid it fits can use up the one coat that would have moved a whole line.

400 kids and 381 coats take a fraction of a second. The same kids and coats always get the same plan.

## The life of a hook

Nobody in the pool has a name. Each kid is a hook with a picture over it, like the coat hooks in a school hallway. Only the people with the link know who the star is.

```mermaid
stateDiagram-v2
    [*] --> asked: put up from home
    asked --> waiting: a volunteer has read it
    waiting --> ready: a coat that fits is kept for a week
    ready --> fits: It fits, at the counter
    ready --> tries: They try it on at home
    waiting --> tries: a bigger kid on the link has outgrown one
    tries --> fits: It fits
    tries --> waiting: It does not fit
    ready --> waiting: Not this one, or nobody came
    fits --> waiting: It got too small, with two new lengths
```

If nobody says a word for two weeks, a coat they took home from the closet counts as theirs. One that a bigger kid there has outgrown does not, and the closet goes on looking.

A size from the kids' page without a hook is deleted 30 days after a coat was found. A hook stays, and that is what makes it a pool: when the coat gets too small, the closet hears of it, and the coat has somewhere to go. Whoever got a coat on the kids' page can turn that into a hook with one picture. It stays on the same link. If a volunteer wrote that size down and handed the link over, two presses make a new one that only the family knows.

### The old coat

**At home.** If a smaller kid on the same link can wear it, their page offers it there: "The gray parka got too small for the moon. Try it on, and say here if it fits." It never comes to the closet, and the counter is not told.

**At the counter** it takes two presses. **It fits**, and then **Did they leave the old one?**

- **Yes:** it goes into a basket. Nobody looks it over while its family stands there.
- **Another day:** it stays on the list of coats that are expected back. A volunteer finds it there by its photo, or by the kid's code.
- **No, they keep it:** that is fine, and nobody asks again.

In a quiet hour a volunteer goes through the basket: the zipper works, no cord in the hood or the neck, no name inside, clean, pockets empty. A coat from here has its lengths already. One from home is taped now. Only then does the engine hear of it.

## What is kept

| For each kid | For each coat |
| --- | --- |
| a picture out of twelve | its lengths, its name, its color, its photo |
| two lengths, until a coat fits. Then they are deleted | how many kids went home in it |
| whether the sleeve may go on a tag | which coat set it free, to count what one of them did |
| which coat they wear, and the old one until it is back | whether it was on its way to a charity anyway |
| whether they have one that is not from here | |
| which coats were no good, and which ones nobody came for | |
| since when they wait | |
| when the link was last opened, and how often nobody came | |
| a short code for the counter | |
| a long random link, the same for all kids of one home | |

Not kept: no name, no age, no photo of a child, no address, no phone number, no e-mail. A tag that went home with a coat keeps the sleeve it asked for, as a range in whole centimeters and with nothing else about the kid.

A family that loses its link puts up new hooks. If somebody else has the link, two presses make a new one, and the old one opens nothing. A hook that nobody has opened for about 13 months comes down by itself, and one that no volunteer has read does so 30 days after the link was last opened.

Nobody outside sees real hooks. If the family agrees, the sleeve alone goes on a tag. The public page shows the example, with made-up kids.

## In the code

One engine runs the whole closet. Families that only want one coat, the swap tags and the pool are all in the same line. A size from the kids' page does not say whether there is a coat, so it counts as a kid without one.

```mermaid
flowchart TB
    subgraph browser [Browser]
        X["Wall: the example, with the real engine"]
        P["Hooks, Join: your hooks, one more"]
        K["Counter: take in, hand out, check old coats"]
    end
    subgraph server [Server]
        H["handlers/pool.ts, counter.ts: limits, checks, sessions"]
        S["ClosetStore: pieces, hangers, tags"]
        V["view.ts: everything that may leave"]
        D[("closet.json")]
    end
    subgraph pure [Pure functions]
        E["pool.ts: passDown"]
        A["assign.ts: the best plan"]
        M["match.ts: does it fit"]
    end
    P --> H
    K --> H
    H --> S
    S --> E --> A
    X --> E
    E --> M
    S --> D
    S --> V --> P
    V --> K
```

On the public site there is no server. There the middle box runs inside the browser, with a practice closet for each visitor. The pure functions know no clock and no network, so the example on the pool's page uses the very same engine.

Every change goes the same way: clear out what has run out, change one thing, call `passDown`, keep the first coat of every line for its kid, let the tags ask for what is missing, save. What nobody in line needs hangs on the rail for kids, and there a family can pick one itself. Everything else goes through this plan.

| Address | For | Does |
| --- | --- | --- |
| `POST /api/{where}/pool/join` | a family | Puts up a hook, on a new link or on theirs |
| `POST /api/{where}/pool/hooks` | whoever has the link | `look`, `measure`, `it-fits`, `not-this-one`, `show`, `keep-private`, `take-down`, `new-link` |
| `POST /api/{where}/small/family` | the kids' page | `keep-hook`: a coat from there fits, and the same link gets a hook |
| `POST /api/{where}/counter/act` | volunteers | `collected` (it fits, it does not, or they try it on at home), then `old-back` or `old-stays`, and later `wearable` |
| `POST /api/{where}/counter/small` | volunteers | An old coat that is not from here, with its two lengths |

`{where}` is `closet`, or `practice` for the closet where nothing is real. The link's key is behind the `#` and travels in the body, so it is in no address, no server log and no referrer.

## When something goes wrong

| | |
| --- | --- |
| Nobody comes for the coat | After 7 days it goes to the next kid. The place in line stays. If nobody else needs it, it is kept for them once more when somebody opens the link. After two coats that nobody came for, no more are kept until then |
| It does not fit, or the kid does not like it | "Not this one". It is never offered to them again, and their place in line stays. Whoever tried it on at home says so on their page, and brings it back when they can |
| The old coat does not come back | Nobody was promised it. It can come in any other day |
| The old coat is dirty or broken | It leaves the basket and is not passed on. Once it is clean or mended, it comes in like any other coat |
| Two people press at once | The first press wins, and the plan is made again. Every press names its coat, so one that comes too late changes nothing. A press that is sent twice counts once |
| The answer to "Make a new link" gets lost | The page stays as it is, and the same press again brings the same new link |
| Somebody makes up kids | Nothing is kept for a hook before a volunteer has read it. A coat only leaves over the counter. Nobody has to sign in, so a program could still fill the 100 places for sizes that nobody has read yet. Then families cannot put up new hooks until a volunteer takes those off, or for 30 days. The counter can always write down a size |
| A whole home needs coats | Up to 12 hooks on one link, one for each picture |

## How it is tested

- The plan against every possible plan, in 4,000 small made-up towns. It is never worse than the best one, and it never breaks a rule.
- "What would help the most" against planning everything again, in 1,500 made-up towns where every kid is on a link of their own. With several kids in one home that number is a good guess.
- The store: whole lines over the counter, no-shows, coats that do not come back, several kids in one home, coats that are tried on at home, old data files from before the pool.
- The addresses: no picture and no link at the counter, limits, a press that is sent twice.
- The pages, in a browser, on a desktop and on a phone: the example on eight sizes of screen, a hook from start to end, with the keyboard alone, in inches, without motion, and with answers that get lost. All but the lost answers again in the copy without a server.

## What it does not do

- It is for coats. The engine takes any clothes that are measured in two lengths, but the tape guide and the pictures here are made for coats.
- It sends no messages, because it has no way to reach anybody. Families open their link, or ask at the counter.
- It does not guess how fast a kid grows, or how long a coat lasts.
- No closet, family or children's home uses it yet. The kids in the example are made up.

## Where the idea comes from

In July 2007 one person gave a kidney to a stranger, and over eight months that set off ten transplants, because people close to each patient gave one to the next ([Rees and others, 2009](https://stanford.edu/~alroth/papers/Rees%20etal%20NEJM%202009.pdf)). One gift can move a whole line, and not everybody has to come on the same day.

In 1999 two economists described a way to share out homes in which nobody has to give up the one they have before there is one they like at least as well ([Abdulkadiroğlu and Sönmez](https://scholars.duke.edu/publication/756540)). That is rule 1.

Others pass kids' clothes on, too. [FreeSchoolClothes.com](https://freeschoolclothes.com/) is a notice board where families find each other. [Netcycler](https://en.wikipedia.org/wiki/Netcycler) built trading rings by computer, in which everybody had to give. We found no other free coat pool that plans, from a tape measure, which outgrown coat goes to which smaller kid.
