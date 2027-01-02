import { CALM, atTheRail, expect, inFront, slideTo, test, type Page } from "./help";

/**
 * The server does what it is asked, and the connection breaks before anybody
 * hears of it. The page says that trying again sends the same request, so
 * nothing counts twice. That has to be true for every button there is, and
 * the button has to be there still.
 */

test.use(CALM);

const PRESS = "x-sametag-press";

/** From now on the next answers to a press get lost. What only asks how things are gets through. */
async function loses(page: Page): Promise<(answers?: number) => void> {
  let left = 0;
  await page.route("**/api/practice/**", async (route) => {
    if (left === 0 || !(PRESS in route.request().headers())) return route.fallback();
    left -= 1;
    await route.fetch();
    await route.abort("connectionreset");
  });
  return (answers = 1) => (left = answers);
}

const dropped = (page: Page) => page.getByRole("main").getByText(/^The connection dropped\. Trying again sends the same request, so nothing counts twice\.$/);

/** The browser writes down that it lost them. Nothing else went wrong. */
const onlyLost = (troubles: string[], also = /^$/) => expect(troubles.splice(0).filter((one) => !one.includes("ERR_CONNECTION_RESET") && !also.test(one))).toEqual([]);
test.afterEach(({ troubles }) => onlyLost(troubles));

test.describe("at the counter", () => {
  /** Presses, hears nothing, looks at what is still there, and presses again. */
  async function pressesTwice(page: Page, lose: (answers?: number) => void, name: string, still: () => Promise<void>): Promise<void> {
    const button = page.getByRole("button", { name, exact: true });
    lose();
    await button.click();
    await expect(dropped(page)).toBeVisible();
    // The page has asked how things are by now, and that got through.
    await page.waitForTimeout(400);
    await still();
    await button.click();
    await expect(dropped(page)).toHaveCount(0);
  }
  const at = (page: Page, task: string) => page.goto(`/practice/counter#${task}`);
  const names = (page: Page, text: string) => async () => expect(page.getByRole("main").getByText(text).first()).toBeVisible();

  test("a small coat is taken in once, however often nobody heard of it", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "small");
    await page.getByRole("button", { name: /Yellow puffer coat/ }).click();
    lose(2);
    const takeIn = page.getByRole("button", { name: "Take it in" });
    for (let i = 0; i < 2; i += 1) {
      await takeIn.click();
      await expect(dropped(page)).toBeVisible();
      await page.waitForTimeout(400);
      await expect(page.getByText("Yellow puffer coat")).toBeVisible();
    }
    await takeIn.click();
    await expect(page.getByText("It fits someone who asked.")).toBeVisible();
    await page.getByRole("link", { name: "Back to the counter" }).click();
    await expect(page.getByText("0 big coats went home. 1 small coat came in, 0 went home with a child.")).toBeVisible();
  });

  test("a coat goes home once, and is back once", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "over/28");
    await pressesTwice(page, lose, "They are taking it", names(page, "Navy peacoat"));
    await expect(page.getByText("Navy peacoat, number 28, has gone home.")).toBeVisible();
    // The way to their half was in the answer that got lost.
    await expect(page.getByRole("link", { name: "Open their page" })).toHaveAttribute("href", /\/practice\/t\/\w+/);
    await pressesTwice(page, lose, "Wrong coat? Put number 28 back", names(page, "Navy peacoat, number 28, has gone home."));
    await expect(page.getByText("Number 28 is back.")).toBeVisible();
    await page.getByRole("link", { name: "Back to the counter" }).click();
    await expect(page.getByText(/ went home\. /)).toHaveCount(0);
  });

  test("a child’s coat goes home once", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "collect");
    await page.getByRole("group", { name: "Or off the rail for kids" }).getByRole("button", { name: /Yellow raincoat/ }).click();
    await pressesTwice(page, lose, "It fits", names(page, "On the rail for kids, kept for nobody."));
    await expect(page.getByText("It fits. It went home.")).toBeVisible();
    await page.getByRole("link", { name: "Done" }).click();
    await expect(page.getByText("0 big coats went home. 0 small coats came in, 1 went home with a child.")).toBeVisible();
  });

  test("a size is written down once, and taken off once", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "sizes");
    const sizes = page.getByRole("listitem");
    await expect(sizes.first()).toBeVisible();
    const before = await sizes.count();
    await at(page, "missing");
    await page.getByLabel(/^Sleeve/).fill("92");
    await page.getByLabel(/^Width/).fill("59");
    await pressesTwice(page, lose, "Put the size on a tag", async () => expect(page.getByLabel(/^Sleeve/)).toHaveValue("92"));
    const said = page.getByText(/^We are looking for it\. Their code is [A-Z]{3}-\d{3}\.$/);
    await expect(said).toBeVisible();
    const code = /[A-Z]{3}-\d{3}/.exec((await said.textContent())!)![0];
    await at(page, "sizes");
    await expect(sizes).toHaveCount(before + 1);

    const theirs = sizes.filter({ hasText: code });
    const takeOff = async () => {
      await theirs.getByRole("button", { name: "Not needed anymore" }).click();
      await theirs.getByRole("button", { name: "Yes, take it off" }).click();
    };
    lose();
    await takeOff();
    await expect(dropped(page)).toBeVisible();
    await page.waitForTimeout(400);
    await takeOff();
    await expect(theirs).toHaveCount(0);
    await expect(sizes).toHaveCount(before);
    await expect(dropped(page)).toHaveCount(0);
  });

  test("a coat is hung once, and taken off a rail once", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "hang");
    const ours = page.getByRole("group", { name: "No coat at hand? Take one of ours" }).getByRole("button").first();
    const name = (await ours.textContent())!.trim();
    await ours.click();
    await pressesTwice(page, lose, "Hang it up", names(page, name));
    await expect(page.getByText(`${name} is number 31.`)).toBeVisible();
    await at(page, "off");
    const coats = page.getByRole("group", { name: "Coats", exact: true }).getByRole("button");
    const hung = coats.filter({ hasText: name });
    await expect(hung).toHaveCount(1);
    await hung.click();
    await pressesTwice(page, lose, "Take it off", names(page, name));
    await expect(coats.first()).toBeVisible();
    await expect(hung).toHaveCount(0);

    // Whoever leaves it after all sees how it is now, and not how it was.
    const other = page.getByRole("button", { name: /Olive parka/ });
    await other.click();
    lose();
    await page.getByRole("button", { name: "Take it off" }).click();
    await expect(dropped(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Leave it" }).click();
    await expect(dropped(page)).toHaveCount(0);
    await expect(coats.first()).toBeVisible();
    await expect(other).toHaveCount(0);
  });

  test("the photo of the volunteer goes once, and the practice closet starts again once", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "volunteer");
    await page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ }).click();
    await pressesTwice(page, lose, "Yes, remove them", async () => expect(page.getByText(/^Remove the photo and \d+ pictures\?$/)).toBeVisible());
    await expect(page.getByText(/^The volunteer and their pictures are gone, /)).toBeVisible();
    await pressesTwice(page, lose, "Start the practice closet again", async () => undefined);
    await expect(page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ })).toBeVisible();
  });

  test("whoever answers no after that sees how it is now", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "volunteer");
    await page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ }).click();
    lose();
    await page.getByRole("button", { name: "Yes, remove them" }).click();
    await expect(dropped(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "No, keep them" }).click();
    await expect(page.getByText(/^The volunteer and their pictures are gone, /)).toBeVisible();
    await expect(dropped(page)).toHaveCount(0);

    await at(page, "sizes");
    const sizes = page.getByRole("listitem");
    await expect(sizes.first()).toBeVisible();
    const before = await sizes.count();
    const first = sizes.first();
    await first.getByRole("button", { name: "Filled another way" }).click();
    lose();
    await first.getByRole("button", { name: "Yes, it is filled" }).click();
    await expect(dropped(page)).toBeVisible();
    await page.waitForTimeout(400);
    // The question has gone. They ask it again, and think better of it.
    await expect(sizes).toHaveCount(before);
    await first.getByRole("button", { name: "Filled another way" }).click();
    await first.getByRole("button", { name: "No, keep it on the list" }).click();
    await expect(sizes).toHaveCount(before - 1);
    await expect(dropped(page)).toHaveCount(0);
  });

  test("the rail is dressed once, and nobody says of a picture they have not looked at that it matches", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await at(page, "dress");
    await pressesTwice(page, lose, (await page.getByRole("button", { name: /^Make all \d+ once more$/ }).textContent())!, async () => undefined);
    // Whoever watches the pictures come goes on watching them, also when nobody answers.
    const stop = page.getByRole("button", { name: "Stop after the ones being made" });
    lose();
    await stop.click();
    await expect(dropped(page)).toBeVisible();
    const check = page.getByRole("link", { name: "Check the pictures" });
    await expect(check.first()).toBeVisible({ timeout: 40_000 });
    await expect(stop).toHaveCount(0);
    await expect(dropped(page)).toHaveCount(0);

    await check.first().click();
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveText(/^No\.\s\d\d /);
    const first = (await title.textContent())!;
    await pressesTwice(page, lose, "It matches", async () => expect(title).toHaveText(first));
    await expect(title).not.toHaveText(first);
    await expect(page.getByRole("button", { name: "It matches" })).toBeVisible();
    await expect(page.getByText(/^2 of \d$/)).toBeVisible();
  });
});

test.describe("for a child", () => {
  test("a coat that is kept for them still brings its link", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await page.goto("/practice/small");
    await page.getByLabel("Sleeve").fill("58");
    await page.getByLabel("Width").fill("44");
    const keep = page.getByRole("button", { name: "Keep the Yellow raincoat for us" });
    lose();
    await keep.click();
    await expect(dropped(page)).toBeVisible();
    // The rail as it is now has no yellow raincoat. They still see what they pressed on.
    await page.waitForTimeout(400);
    await keep.click();
    await expect(page.getByRole("heading", { name: "A coat is here for you." })).toBeVisible();
    await expect(page).toHaveURL(/\/practice\/small\/?#k=/);
    const code = await page.locator("strong[aria-label]").textContent();
    await page.goto("/practice/counter#collect");
    await expect(page.getByRole("group", { name: "Kept for a child" }).getByRole("button", { name: new RegExp(code!) })).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Yellow raincoat/ })).toHaveCount(1);
  });

  test("another size is another question", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await page.goto("/practice/small");
    await page.getByLabel("Sleeve").fill("58");
    await page.getByLabel("Width").fill("44");
    lose();
    await page.getByRole("button", { name: "Keep the Yellow raincoat for us" }).click();
    await expect(dropped(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByLabel("Width").fill("43");
    await expect(dropped(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Keep the Yellow raincoat for us" })).toHaveCount(0);
  });

  test("a size is looked for once, and the page says by itself what has worked", { tag: "@server" }, async ({ page, troubles }) => {
    const lose = await loses(page);
    await page.goto("/practice/small");
    await page.getByLabel("Sleeve").fill("80");
    await page.getByLabel("Width").fill("60");
    const show = page.getByRole("button", { name: "Yes, put the size on a tag" });
    lose();
    await show.click();
    await expect(dropped(page)).toBeVisible();
    await show.click();
    await expect(page.getByRole("heading", { name: "We will look for this one." })).toBeVisible();

    lose();
    await page.getByRole("button", { name: "Keep the size off the tags" }).click();
    await expect(page.getByText(/ It is on no tag\. Only the volunteers see it\.$/)).toBeVisible();
    await expect(dropped(page)).toHaveCount(0);

    await page.getByRole("button", { name: "Stop looking" }).click();
    lose();
    await page.getByRole("button", { name: "Yes, stop looking" }).click();
    await expect(page.getByRole("heading", { name: "Taken down. Nothing about it is left here." })).toBeVisible();
    await expect(dropped(page)).toHaveCount(0);
    // The page has asked, and there is nothing under this link any more.
    onlyLost(troubles, /status of 404/);
  });
});

test.describe("in the coat pool", () => {
  const head = (page: Page, text: string) => page.getByRole("heading", { level: 2, name: text, exact: true });

  test("a hook goes up once, and a new link is not lost with its answer", { tag: "@server" }, async ({ page, troubles }) => {
    const lose = await loses(page);
    await page.goto("/practice/pool");
    await page.getByRole("radio", { name: "star" }).check({ force: true });
    await page.getByRole("textbox", { name: /^Sleeve/ }).fill("80");
    await page.getByRole("textbox", { name: /^Width/ }).fill("60");
    await page.getByRole("radio", { name: "None" }).check({ force: true });
    const put = page.getByRole("button", { name: "Put up the hook" });
    lose(2);
    for (let i = 0; i < 2; i += 1) {
      await put.click();
      await expect(dropped(page)).toBeVisible();
      await page.waitForTimeout(400);
    }
    await put.click();
    await expect(head(page, "We are looking for the star’s coat.")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(1);
    // At the counter there is one kid, too, although this was the first thing that anybody ever asked here.
    const counter = await page.context().newPage();
    await counter.goto("/practice/counter#sizes");
    await expect(counter.getByRole("listitem").filter({ hasText: /80\scm/ })).toHaveCount(1);
    await counter.close();

    // The old link opens nothing by now, and nobody has heard of the new one. Only the same press brings it.
    const before = page.url();
    await page.getByRole("button", { name: "Make a new one" }).click();
    const yes = page.getByRole("button", { name: "Yes, the old one stops working" });
    lose();
    await yes.click();
    await expect(dropped(page)).toBeVisible();
    await page.waitForTimeout(400);
    await expect(head(page, "We are looking for the star’s coat.")).toBeVisible();
    await yes.click();
    await expect.poll(() => page.url()).not.toBe(before);
    await expect(head(page, "We are looking for the star’s coat.")).toBeVisible();
    await page.reload();
    await expect(head(page, "We are looking for the star’s coat.")).toBeVisible();

    await page.getByRole("button", { name: "Take this hook down" }).click();
    lose();
    await page.getByRole("button", { name: "Yes, take it down" }).click();
    await expect(page.getByRole("heading", { name: "Taken down. Nothing about it is left here." })).toBeVisible();
    onlyLost(troubles, /status of 404/);
  });

  test("an old coat goes into the basket once, and out of it once", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await page.goto("/practice/pool");
    await page.getByRole("radio", { name: "star" }).check({ force: true });
    await page.getByRole("textbox", { name: /^Sleeve/ }).fill("58");
    await page.getByRole("textbox", { name: /^Width/ }).fill("44");
    await page.getByRole("radio", { name: "One that is too small" }).check({ force: true });
    await page.getByRole("button", { name: "Put up the hook" }).click();
    await expect(head(page, "A coat is here for the star.")).toBeVisible();
    await page.goto(`/practice/counter#collect/${(await page.locator("strong[aria-label]").first().textContent())!}`);
    const again = async (name: string) => {
      const button = page.getByRole("button", { name, exact: true });
      lose();
      await button.click();
      await expect(dropped(page)).toBeVisible();
      await page.waitForTimeout(400);
      await button.click();
      await expect(dropped(page)).toHaveCount(0);
    };
    await again("It fits");
    await again("Yes");
    await expect(page.getByText("Put the old one in the basket. Check it later, not in front of them.")).toBeVisible();
    await page.getByRole("link", { name: "Back to the counter" }).click();
    await expect(page.getByRole("link", { name: /^Check old coats/ })).toContainText("1 in the basket");
    await page.getByRole("link", { name: /^Check old coats/ }).click();
    await again("Not fit to wear");
    await expect(page.getByText("A coat from home is out of the basket.")).toBeVisible();
  });
});

test.describe("for a grown-up", () => {
  test("a coat that is kept for them says so by itself, and so does one that is not any more", { tag: "@server" }, async ({ page, troubles }) => {
    const lose = await loses(page);
    await atTheRail(page, "/practice");
    await slideTo(page, "Navy peacoat");
    const offer = page.getByRole("button", { name: "Take it", exact: true });
    await offer.click();
    const take = page.getByRole("button", { name: "I’ll take it" });
    /** What the page reads aloud. */
    const news = page.getByRole("status");
    lose();
    await take.click();
    await expect(page.getByRole("heading", { name: /^Kept for you until/ })).toBeVisible();
    await expect(dropped(page)).toHaveCount(0);
    await expect(news).toHaveText(/^Number 28 is kept for you until .+\.$/);
    lose();
    await page.getByRole("button", { name: "Change my mind" }).click();
    await expect(take).toBeVisible();
    await expect(dropped(page)).toHaveCount(0);
    await expect(news).toHaveText("Back on the rail.");

    // And on the page of their half.
    await take.click();
    await page.getByRole("link", { name: "Open my pickup page" }).click();
    await expect(page).toHaveURL(/\/practice\/t\//);
    lose();
    await page.getByRole("button", { name: "Change my mind" }).click();
    await expect(page.getByRole("heading", { name: "Back on the rail." })).toBeVisible();
    await expect(dropped(page)).toHaveCount(0);
    onlyLost(troubles, /status of 404/);
    await page.getByRole("link", { name: "Back to the coats" }).click();
    await expect(inFront(page)).toHaveText("Navy peacoat");
    await expect(offer).toBeVisible();
  });

  test("a coat that was given back on the page of its half can be taken again, and is really kept", { tag: "@server" }, async ({ page }) => {
    const lose = await loses(page);
    await atTheRail(page, "/practice");
    await slideTo(page, "Navy peacoat");
    const take = page.getByRole("button", { name: "I’ll take it" });
    const yours = page.getByRole("heading", { name: /^Kept for you until/ });
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    lose();
    await take.click();
    await expect(yours).toBeVisible();
    await page.getByRole("link", { name: "Open my pickup page" }).click();
    await expect(page).toHaveURL(/\/practice\/t\//);
    await page.getByRole("button", { name: "Change my mind" }).click();
    await expect(page.getByRole("heading", { name: "Back on the rail." })).toBeVisible();
    await page.getByRole("link", { name: "Back to the coats" }).click();
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await take.click();
    await expect(yours).toBeVisible();
    const kept = await page.evaluate(async () => ((await (await fetch("/api/practice/rail")).json()) as { yours: unknown[] }).yours.length);
    expect(kept).toBe(1);
  });

  test("going back from their half shows what is theirs at once, also when the line is slow", { tag: "@server" }, async ({ page }) => {
    await atTheRail(page, "/practice");
    await slideTo(page, "Navy peacoat");
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await page.getByRole("button", { name: "I’ll take it" }).click();
    const yours = page.getByRole("heading", { name: /^Kept for you until/ });
    await expect(yours).toBeVisible();
    await page.getByRole("link", { name: "Open my pickup page" }).click();
    await expect(page).toHaveURL(/\/practice\/t\//);
    // From here on nobody tells the rail anything.
    await page.route("**/api/practice/rail", () => undefined);
    await page.goBack();
    await expect(page).toHaveURL(/\/practice\/?#tag$/);
    await expect(yours).toBeVisible();
    await expect(page.getByRole("button", { name: "I’ll take it" })).toHaveCount(0);
  });

  test("when it did not work either, the button is still there and does it", { tag: "@server" }, async ({ page }) => {
    await atTheRail(page, "/practice");
    await slideTo(page, "Navy peacoat");
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    const take = page.getByRole("button", { name: "I’ll take it" });
    // This time the server has heard nothing at all.
    await page.route("**/api/practice/coats/*/take", (route) => route.abort("connectionreset"), { times: 1 });
    await take.click();
    await expect(dropped(page)).toBeVisible();
    await page.waitForTimeout(400);
    await expect(dropped(page)).toBeVisible();
    await take.click();
    await expect(page.getByRole("heading", { name: /^Kept for you until/ })).toBeVisible();
    await expect(dropped(page)).toHaveCount(0);
  });
});
