import type { PoolResponse } from "../../src/lib/shared/contract";
import { CALM, expect, keepsThePlace, openTheCounter, somebody, test, type Page } from "./help";

/** The coat pool: an example that anybody can press, hooks behind a private link, and what the counter does for them. */

const HEAD = "Hand-me-downs for the whole town.";
const kids = (page: Page) => page.getByRole("list", { name: /^Kids in this example/ }).getByRole("listitem");
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first().click();
const all = (page: Page, count: "four" | "five") => page.getByText(`Now all ${count} kids have one that fits.`, { exact: true }).first();

test.describe("the example", () => {
  test.use(CALM);

  test("gives four kids a coat that fits when one comes in, and does it again when they have grown", async ({ page, shoot }) => {
    await page.goto("/practice/pool");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEAD);
    await expect(kids(page)).toHaveText(["The moon has the gray parka. 6 cm too short", "The boat has the blue fleece coat. 6 cm too short", "The leaf has the mint puffer coat. 6 cm too short", "The star: No coat"]);
    await shoot("pool");

    await press(page, "Pass them down");
    await expect(all(page, "four")).toBeVisible();
    await expect(kids(page)).toHaveText(["The moon has the yellow puffer coat. Fits, 3 cm to grow", "The boat has the gray parka. Fits, 2 cm to grow", "The leaf has the blue fleece coat. Fits, 2 cm to grow", "The star has the mint puffer coat. Fits, 2 cm to grow"]);
    // Nobody who cannot see the row misses what came of it.
    await expect(page.getByRole("status")).toHaveText("Now all four kids have one that fits.");
    // Whoever does not see the man reads that he is not real.
    await expect(page.getByText(/^Practice: these kids are made up, the man is AI-made, and these coats are our own 3D renders\./)).toHaveCount(1);
    await keepsThePlace(page);
    await shoot("pool-passed");

    await press(page, "Let them grow");
    await expect(kids(page)).toHaveCount(5);
    await expect(kids(page).last()).toHaveText("The fish: No coat");
    await shoot("pool-grown");
    await press(page, "Pass them down");
    await expect(all(page, "five")).toBeVisible();
    await expect(kids(page).filter({ hasText: /Fits, / })).toHaveCount(5);
    await expect(kids(page).filter({ hasText: "3rd kid in this coat" })).toHaveCount(3);
    await shoot("pool-passed-again");

    await press(page, "Start again");
    await expect(kids(page)).toHaveCount(4);
    await expect(kids(page).last()).toHaveText("The star: No coat");
  });

  test("helps fewer kids the smaller the coat is, and says what is still missing", async ({ page }) => {
    await page.goto("/practice/pool");
    for (const [helps, said] of [
      [3, "Three kids have one that fits now. One still waits for a bigger one."],
      [2, "Two kids have one that fits now. Two still wait for a bigger one."],
      [1, "One kid has one that fits now. Three still wait for a bigger one."],
    ] as const) {
      await press(page, "Try a smaller coat");
      await press(page, "Pass them down");
      await expect(page.getByText(said, { exact: true }).first()).toBeVisible();
      await expect(kids(page).filter({ hasText: /Fits, / })).toHaveCount(helps);
      await expect(page.getByText(/^Still looking for a sleeve of \d+ to \d+\scm\.$/)).toBeVisible();
    }
    await press(page, "Try the big one");
    await press(page, "Pass them down");
    await expect(all(page, "four")).toBeVisible();
    await expect(page.getByText(/^Still looking for/)).toHaveCount(0);
  });

  test("speaks in the unit of whoever reads it", async ({ page }) => {
    await page.goto("/practice/pool");
    await press(page, "Use inches");
    await expect(page.getByRole("main")).not.toContainText(/\d\s*cm\b/);
    await expect(kids(page).first()).toHaveText(/^The moon has the gray parka\. \d.*\sin too short$/);
    await press(page, "Try a smaller coat");
    await press(page, "Pass them down");
    await expect(page.getByText(/^Still looking for a sleeve of .+\sin\.$/)).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/\d\s*cm\b/);
  });

  for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [1024, 768], [820, 1180], [390, 844], [360, 640], [844, 390]] as const) {
    test(`is whole at ${width} by ${height}, whatever has happened in it`, async ({ page, isMobile, shoot }) => {
      test.skip(isMobile !== (width < 500 || height < 500), "the other kind of screen");
      await page.setViewportSize({ width, height });
      await page.goto("/practice/pool");
      const go = page.getByRole("button", { name: /^(Pass them down|Let them grow|Start again)$/ });
      // A browser counts in parts of a pixel, so a whole thing can be 0.9999999 of itself.
      const whole = { ratio: 0.99 };
      await expect(go).toBeInViewport(whole);
      for (const step of ["start", "passed", "grown", "passed-again"]) {
        if (step !== "start") await go.click();
        await expect(go).toBeEnabled();
        // Every kid, from the picture to the last word under the coat, and the button that goes on.
        for (const one of await kids(page).all()) {
          await expect(one.locator("svg"), step).toBeInViewport(whole);
          // On a phone held sideways the last words come into view with the first press.
          if (step !== "start" || height >= 500) await expect(one.locator("strong"), step).toBeInViewport(whole);
        }
        if (height >= 500) await expect(go, step).toBeInViewport(whole);
        await shoot(`pool-${width}x${height}-${step}`);
        if (height < 500) await page.evaluate(() => window.scrollTo(0, 0));
      }
    });
  }
});

test("the coats go down one after the other, and each ends on the hook of its kid", async ({ page }) => {
  await page.goto("/practice/pool");
  const go = page.getByRole("button", { name: "Pass them down" });
  await go.click();
  // Nobody can start it twice.
  await expect(go).toBeDisabled();
  await expect(all(page, "four")).toBeVisible();
  await page.waitForTimeout(900);
  const off = await page.evaluate(() => {
    const middle = (one: Element) => {
      const { left, right } = one.getBoundingClientRect();
      return (left + right) / 2;
    };
    const kids = [...document.querySelectorAll('ol[aria-label^="Kids in this example"] > li')];
    return ["yellow", "gray", "blue", "mint"].map((coat, index) => Math.abs(middle(document.querySelector(`img[src$="/closet/pool/${coat}.webp"]`)!) - middle(kids[index]!.querySelector("svg")!)));
  });
  for (const by of off) expect(by).toBeLessThan(12);
});

/** What the form asks for. `tag`: a grown-up’s tag may ask for the sleeve, too. */
async function fill(page: Page, { card, sleeve, width, has, tag = false }: { card: string; sleeve: string; width: string; has: boolean; tag?: boolean }): Promise<void> {
  const form = page.getByRole("form", { name: /^(Get a coat|Put up another hook)/ });
  await form.getByRole("radio", { name: card, exact: true }).check({ force: true });
  await form.getByRole("textbox", { name: /^Sleeve/ }).fill(sleeve);
  await form.getByRole("textbox", { name: /^Width/ }).fill(width);
  await form.getByRole("radio", { name: has ? "One that is too small" : "None" }).check({ force: true });
  const ask = form.getByRole("checkbox", { name: /^Ask for this sleeve length on a grown-up’s tag/ });
  await expect(ask).not.toBeChecked();
  if (tag) await ask.check();
}
const code = (page: Page) => page.locator("strong[aria-label]").first();

test.describe("a hook", () => {
  test.use(CALM);

  test("goes up with the keyboard alone, and says what is missing on the way", async ({ page }) => {
    await page.goto("/practice/pool");
    await page.getByRole("button", { name: "Get a coat for a kid" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Get a coat for a kid." })).toBeFocused();
    const put = page.getByRole("button", { name: "Put up the hook" });
    const star = page.getByRole("radio", { name: "star" });
    await put.press("Enter");
    await expect(page.getByText("Pick one first.")).toBeVisible();
    await expect(star).toBeFocused();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "moon" })).toBeChecked();

    await put.press("Enter");
    await expect(page.getByText("Say which. Kids without one come first.")).toBeVisible();
    await expect(page.getByRole("radio", { name: "One that is too small" })).toBeFocused();
    await page.keyboard.press("Space");
    await put.press("Enter");
    await expect(page.getByRole("textbox", { name: /^Sleeve/ })).toBeFocused();
    await page.keyboard.type("50");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: /^Width/ })).toBeFocused();
    await page.keyboard.type("35");
    await put.press("Enter");

    await expect(page.getByRole("heading", { name: "We are looking for the moon’s coat." })).toBeVisible();
    await expect(page).toHaveURL(/\/practice\/pool\/?#k=[\w-]{20,}$/);
    await keepsThePlace(page);
    // Nobody is asked who it is, now or later.
    await expect(page.getByRole("textbox")).toHaveCount(0);
  });

  test("lives from a picture and two lengths to a coat that fits, and the old coat goes on to a smaller kid", async ({ page, context, shoot }) => {
    test.slow();
    await page.goto("/practice/pool");
    await fill(page, { card: "star", sleeve: "50", width: "35", has: true, tag: true });
    await press(page, "Put up the hook");
    await expect(page.getByRole("heading", { name: "We are looking for the star’s coat." })).toBeVisible();
    await expect(page.getByText("The sleeve length goes on the next free tag, with no name. Look here again to see if one has come.")).toBeVisible();
    await shoot("hook-waiting", { whole: true });
    await press(page, "Put up another hook");
    await expect(page.getByRole("heading", { name: "Put up another hook." })).toBeFocused();
    await expect(page.getByRole("radio", { name: "star" })).toBeDisabled();
    await fill(page, { card: "moon", sleeve: "38", width: "29", has: false });
    await shoot("hook-another", { whole: true });
    await press(page, "Put up the hook");
    await expect(page.getByRole("heading", { name: "We are looking for the moon’s coat." })).toBeFocused();
    await expect(page.getByText(/^Sleeve 38\scm, width 29\scm\. Has no coat\.$/)).toBeVisible();
    await expect(page.getByText("It is on no tag. Look here again to see if one has come.")).toBeVisible();
    await shoot("hook-two", { whole: true });

    // The same person as the volunteer. Practice is for that.
    const counter = await context.newPage();
    const at = async (task: string) => {
      await counter.goto("about:blank");
      await counter.goto(`/practice/counter#${task}`);
    };
    await at("small");
    await counter.getByRole("button", { name: /Gray parka/ }).click();
    await press(counter, "Take it in");
    await expect(counter.getByText("It fits someone who asked.")).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "A coat is here for the star." })).toBeVisible();
    await expect(page.getByText(/^Say [A-Z]{3}-\d{3} at the counter before \w{3}, \w{3}\s\d+\. If nobody at home needs the old coat, bring it if you can\. It may fit a smaller kid\. If not, come anyway\.$/)).toBeVisible();
    await shoot("hook-ready", { whole: true });
    const star = (await code(page).textContent())!;
    expect(star).toMatch(/^[A-Z]{3}-\d{3}$/);

    await at(`collect/${star}`);
    await press(counter, "It fits");
    await expect(counter.getByText("Did they leave the old one?")).toBeVisible();
    await shoot("counter-old", { page: counter, whole: true });
    await press(counter, "Yes");
    await expect(counter.getByText("Put the old one in the basket. Check it later, not in front of them.")).toBeFocused();

    // Later, when nobody waits. Nothing was promised to anybody before this.
    await page.reload();
    await expect(page.getByRole("heading", { name: "We are looking for the moon’s coat." })).toBeVisible();
    await at("old");
    await expect(counter.getByText("Are all four true?")).toBeVisible();
    await expect(counter.getByRole("listitem").filter({ hasText: "The zipper works." })).toBeVisible();
    await shoot("counter-check", { page: counter, whole: true });
    await press(counter, "It is fine");
    await counter.getByLabel("What is it?").fill("red wool coat");
    await counter.getByLabel(/^Sleeve/).fill("43");
    await counter.getByLabel(/^Width/).fill("33");
    await shoot("counter-tape", { page: counter, whole: true });
    await press(counter, "Take it in");
    await expect(counter.getByText(/^It fits [A-Z]{3}-\d{3}\. Keep it behind the counter\.$/)).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "The star has a coat that fits." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "A coat is here for the moon." })).toBeVisible();
    // The moon has no old one, so nobody asks for it.
    await expect(page.getByText(/^Say [A-Z]{3}-\d{3} at the counter before [^.]+\.$/)).toBeVisible();
    await at(`collect/${(await code(page).textContent())!}`);
    await press(counter, "They try it on at home");
    await expect(counter.getByText(/^They say on their page whether it fits\. If it doesn’t, they keep their place in line\./)).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Does it fit the moon?" })).toBeVisible();
    await expect(page.getByText(/^Try the red wool coat on at home, and say here if it fits\. On \w{3}, \w{3}\s\d+ it counts as theirs\.$/)).toBeVisible();
    await shoot("hook-tries", { whole: true });
    await press(page, "It fits");
    await expect(page.getByRole("heading", { name: /^The (star|moon) has a coat that fits\.$/ })).toHaveCount(2);
    await keepsThePlace(page);
    await shoot("hook-fits", { whole: true });

    // It gets too small one day. Then the same hook asks again.
    await page.getByRole("button", { name: "It got too small" }).first().press("Enter");
    await expect(page.getByText("Measure a hoodie or a jacket that fits them now.")).toBeVisible();
    const again = page.getByRole("listitem").filter({ hasText: "Measure a hoodie or a jacket that fits them now." });
    await expect(again.getByRole("textbox", { name: /^Sleeve/ })).toBeFocused();
    await again.getByRole("textbox", { name: /^Sleeve/ }).fill("59");
    await again.getByRole("textbox", { name: /^Width/ }).fill("40");
    // They went home with one from here, so that is what they have.
    await expect(again.getByRole("radio", { name: "One that is too small" })).toBeChecked();
    await again.getByRole("button", { name: "Look for one" }).click();
    // There is one on the rail of the practice closet.
    await expect(page.getByRole("heading", { name: "A coat is here for the star." })).toBeVisible();
    await expect(page.getByText(/If nobody at home needs the old coat, bring it if you can/)).toBeVisible();
    await keepsThePlace(page);

    // This time the old one is from here. The counter knows it, and asks nobody to tape it again.
    await at(`collect/${(await code(page).textContent())!}`);
    await press(counter, "It fits");
    await press(counter, "Another day");
    await at("small");
    const back = counter.getByRole("group", { name: "Is it one of these? We are expecting them" }).getByRole("button");
    await expect(back).toHaveText([/Gray parka/]);
    await shoot("counter-back-again", { page: counter, whole: true });
    await back.click();
    // One question at a time.
    await expect(counter.getByLabel("What is it?")).toHaveCount(0);
    await press(counter, "Another coat");
    await expect(counter.getByLabel("What is it?")).toBeVisible();
    await back.click();
    await press(counter, "It is this one");
    await expect(counter.getByText("It is back. Put it in the basket.")).toBeVisible();
    await at("old");
    await expect(counter.getByText("Gray parka").first()).toBeVisible();
    await press(counter, "It is fine");
    await expect(counter.getByText("Hang Gray parka on the rail for kids.")).toBeVisible();
    await counter.close();
  });

  test("has a private link that can be changed, and every hook comes down for good", async ({ page, troubles }) => {
    await page.goto("/practice/pool");
    for (const card of ["fish", "kite"]) {
      if (card === "kite") await press(page, "Put up another hook");
      await fill(page, { card, sleeve: "70", width: "50", has: true, tag: true });
      await press(page, "Put up the hook");
      await expect(page.getByRole("heading", { name: `We are looking for the ${card}’s coat.` })).toBeVisible();
    }
    const old = new URL(page.url()).hash;
    await press(page, "Make a new one");
    await expect(page.getByRole("group", { name: "Make a new link?" })).toBeFocused();
    await press(page, "Yes, the old one stops working");
    await expect.poll(() => new URL(page.url()).hash).not.toBe(old);
    await expect(page.getByText("This page has a new link now. Copy it again.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy this page’s link" })).toBeFocused();
    const now = new URL(page.url()).hash;
    await page.goto("about:blank");
    await page.goto(`/practice/pool${old}`);
    await expect(page.getByRole("heading", { name: "No hook hangs under this link." })).toBeVisible();
    await page.goto("about:blank");
    await page.goto(`/practice/pool${now}`);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["We are looking for the fish’s coat.", "We are looking for the kite’s coat."]);

    const fish = page.getByRole("listitem").filter({ hasText: "the fish’s coat" });
    await fish.getByRole("button", { name: "Take this hook down" }).press("Enter");
    await expect(fish.getByRole("group", { name: "Take the fish down?" })).toBeFocused();
    await fish.getByRole("button", { name: "No, keep it" }).press("Enter");
    await expect(fish.getByRole("button", { name: "Take this hook down" })).toBeFocused();
    await fish.getByRole("button", { name: "Take this hook down" }).press("Enter");
    await fish.getByRole("button", { name: "Yes, take it down" }).press("Enter");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["We are looking for the kite’s coat."]);
    await keepsThePlace(page);
    await page.getByRole("button", { name: "Take this hook down" }).press("Enter");
    await page.getByRole("button", { name: "Yes, take it down" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Taken down. Nothing about it is left here." })).toBeVisible();
    await press(page, "See how the pool works");
    await expect(page.getByRole("heading", { name: HEAD })).toBeVisible();
    // The browser writes down that nothing was there.
    expect(troubles.splice(0).filter((one) => !one.includes("404"))).toEqual([]);
  });

  test("can come from the kids’ page, once a coat from there fits", async ({ page, context, shoot }) => {
    await page.goto("/practice/small");
    await page.getByRole("textbox", { name: /^Sleeve/ }).fill("58");
    await page.getByRole("textbox", { name: /^Width/ }).fill("44");
    await page.getByRole("button", { name: /^Keep the .* for us$/ }).first().click();
    await expect(page.getByRole("heading", { name: "A coat is here for you." })).toBeVisible();
    const old = page.url();
    const counter = await context.newPage();
    await counter.goto(`/practice/counter#collect/${(await code(page).textContent())!}`);
    await press(counter, "It fits");
    await expect(counter.getByText("It fits. It went home.")).toBeVisible();
    // They have no hook, so nobody asks them for an old coat.
    await expect(counter.getByText("Did they leave the old one?")).toHaveCount(0);
    await counter.close();

    await page.reload();
    await expect(page.getByRole("heading", { name: "This one is taken care of." })).toBeVisible();
    await press(page, "Put up the hook");
    await expect(page.getByText("Pick one first.")).toBeVisible();
    await expect(page.getByRole("radio", { name: "star" })).toBeFocused();
    await page.getByRole("radio", { name: "boat" }).check({ force: true });
    await shoot("small-next-hook", { whole: true });
    await press(page, "Put up the hook");
    await expect(page).toHaveURL(/\/practice\/pool\/?#k=/);
    await expect(page.getByRole("heading", { name: "The boat has a coat that fits." })).toBeVisible();
    await shoot("hook-from-small", { whole: true });
    // Their old link is the same one, and knows where it leads by now.
    await page.goto("about:blank");
    await page.goto(old.slice(old.indexOf("/practice")));
    await expect(page).toHaveURL(/\/practice\/pool\/?#k=/);
    await expect(page.getByRole("heading", { name: "The boat has a coat that fits." })).toBeVisible();
  });
});

test.describe("in the real closet", { tag: "@server" }, () => {
  test.use(CALM);

  test("a hook waits for a volunteer to read it, and the coat is for whoever has the link", async ({ page, browser, shoot }, info) => {
    // Sizes that no other test asks for. The phone and the desktop are not given each other's coat.
    const [sleeve, width] = info.project.name === "phone" ? [30, 22] : [38, 27];
    await page.goto("/pool");
    await fill(page, { card: "apple", sleeve: String(sleeve), width: String(width), has: false, tag: true });
    await press(page, "Put up the hook");
    await expect(page.getByRole("heading", { name: "We will look for the apple’s coat." })).toBeVisible();
    await expect(page.getByText("A volunteer reads it first. The sleeve length goes on the next free tag, with no name. Look here again to see if one has come.")).toBeVisible();
    await shoot("hook-asked", { whole: true });

    await somebody(browser, async (staff) => {
      await openTheCounter(staff);
      await staff.goto("/counter#sizes");
      const size = staff.getByRole("listitem").filter({ hasText: `${sleeve} cm` }).filter({ hasText: "Has no coat." });
      await expect(size).toHaveCount(1);
      // Nobody at the counter learns which link it is on, or what is on the picture.
      await expect(staff.getByRole("main")).not.toContainText(/apple/);
      await size.getByRole("button", { name: "Put it on the list" }).click();
      await expect(size.getByRole("button", { name: "Put it on the list" })).toBeHidden();
      await staff.goto("/counter#small");
      await staff.reload();
      await staff.getByLabel("What is it?").fill("Purple snow coat");
      await staff.getByLabel(/^Sleeve/).fill(String(sleeve + 2));
      await staff.getByLabel(/^Width/).fill(String(width + 3));
      await staff.getByRole("button", { name: "Take it in" }).click();
      await expect(staff.getByText("It fits someone who asked.")).toBeVisible();
    });

    const answer = page.waitForResponse("**/pool/hooks");
    await page.reload();
    await expect(page.getByRole("heading", { name: "A coat is here for the apple." })).toBeVisible();
    // Whatever the link tells, it is not a name, an age or a photo.
    const { hooks } = (await (await answer).json()) as PoolResponse;
    expect(Object.keys(hooks[0]!).sort()).toEqual(["back", "card", "coat", "code", "flatWidth", "from", "has", "id", "old", "pickup", "show", "sleeveReach", "status", "until", "wears"]);
    await press(page, "Not this one");
    await expect(page.getByRole("heading", { name: "We are looking for the apple’s coat." })).toBeVisible();
    await press(page, "Take this hook down");
    await press(page, "Yes, take it down");
    await expect(page.getByRole("heading", { name: "Taken down. Nothing about it is left here." })).toBeVisible();
  });
});
