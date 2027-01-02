import { CALM, atTheRail, expect, flick, handOn, inFront, slideTo, test } from "./help";

/** The practice closet: open to everybody, nothing in it is real, and it says so. */

test.describe("what happens", () => {
  test.use(CALM);

  test("one coat goes round: taken, a small one comes in, it fits, the other half says so", async ({ page, shoot }) => {
    await atTheRail(page, "/practice");
    await expect(page.getByText("Practice: AI person, 3D coat")).toBeVisible();
    await slideTo(page, "Camel wool overcoat");
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    // The coat first. Nobody asks for anything before it is theirs.
    const asks = page.getByRole("heading", { name: "Can you bring a small one?" });
    await expect(page.getByRole("heading", { name: "Take it. It’s free." })).toBeVisible();
    await expect(asks).toHaveCount(0);
    await page.getByRole("button", { name: "I’ll take it" }).click();
    const yours = page.getByRole("heading", { name: /^Kept for you until/ });
    await expect(yours).toBeVisible();
    await expect(asks).toBeVisible();
    await page.getByRole("button", { name: "Measure a small coat" }).click();
    await page.getByLabel(/^Sleeve/).fill("65");
    await expect(page.getByText("That is the size this tag asks for. Bring it with you.")).toBeVisible();
    await expect(page.getByText("The number stays on this device.")).toBeHidden();
    await shoot("practice-measure");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(yours).toBeVisible();
    await page.getByRole("link", { name: "Open my pickup page" }).click();
    await expect(page).toHaveURL(/\/practice\/t\//);

    // The counter opens beside it, so their half stays on the screen and says what becomes of the other one.
    const [counter] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Open the practice counter" }).click()]);
    await expect(counter.getByLabel("Number on their half of the tag")).toHaveValue("27");
    await counter.getByRole("button", { name: /Yellow puffer coat/ }).first().click();
    await counter.getByRole("button", { name: "Take it in" }).click();
    await expect(counter.getByText("It fits someone who asked.")).toBeVisible();
    await expect(counter.getByText(/^Tie on the half with number 27\./)).toBeVisible();
    await page.bringToFront();
    const news = page.getByRole("heading", { level: 1 });
    await expect(news).toHaveText("The other half hangs on a small coat now.", { timeout: 20_000 });

    await counter.getByRole("link", { name: "They are here now" }).click();
    await counter.getByRole("button", { name: "It fits" }).click();
    await expect(counter.getByText("It fits. It went home.")).toBeVisible();

    await counter.goto("/practice/counter#over/27");
    await counter.reload();
    await counter.getByRole("button", { name: "They are taking it" }).click();
    await expect(counter.getByText("Camel wool overcoat, number 27, has gone home.")).toBeVisible();
    await counter.getByRole("link", { name: "Done" }).click();
    await expect(counter.getByText("1 big coat went home. 1 small coat came in, 1 went home with a child.")).toBeVisible();
    await shoot("practice-counter", { page: counter, whole: true });

    await expect(news).toHaveText("The other half went home. It fit.", { timeout: 20_000 });
    await expect(page.getByText("Practice: nothing here is real.")).toBeVisible();
    // The paper in their hand still says what it said when it was torn.
    await expect(page.getByRole("img", { name: "Your half of tag number 27. This coat is free. Bring a small one if you have one: sleeve 62 to 68 cm." })).toBeVisible();
    await shoot("practice-home");
  });

  test("how a picture is made is one tap from the rail, with every call it takes", async ({ page, shoot }) => {
    await atTheRail(page, "/practice");
    const how = page.getByRole("button", { name: "How was this picture made?" });
    await how.click();
    const turn = page.getByRole("button", { name: "Turn the tag round again" });
    await expect(turn).toBeVisible();
    await expect(page.getByText("Practice: an AI-made person, our own 3D coat. A live picture takes these calls to Clothsy:")).toBeVisible();
    await expect(page.getByText("POST /images")).toHaveCount(2);
    await expect(page.getByText("POST /tryons")).toBeVisible();
    await expect(page.getByText("GET /tryons/{id}")).toBeVisible();
    // Nobody held our own render next to a real coat.
    await expect(page.getByText("Checked by hand")).toHaveCount(0);
    await shoot("practice-how");
    await page.getByRole("button", { name: "Back to the rail" }).click();
    await expect(how).toBeFocused();
    // Picked up to take the coat, it has its front towards them again.
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await expect(page.getByRole("button", { name: "Back to the rail" })).toBeVisible();
    await expect(turn).toHaveCount(0);
  });

  test("a button stays put while the mouse rests on its edge", async ({ page, isMobile }) => {
    test.skip(isMobile, "there is no mouse");
    await atTheRail(page, "/practice");
    const button = page.getByRole("button", { name: "See it on me" });
    const { x, y, width, height } = (await button.boundingBox())!;
    for (const edge of [y + 0.5, y + height - 0.5]) {
      await page.mouse.move(x + width / 2, edge);
      await expect.poll(async () => (await button.boundingBox())!.y).toBeCloseTo(y - 2, 1);
      const places = await button.evaluate(async (node) => {
        const seen = new Set<number>();
        for (let i = 0; i < 30; i += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          seen.add(Math.round(node.getBoundingClientRect().y * 10));
        }
        return seen.size;
      });
      expect(places).toBe(1);
      await page.mouse.move(2, 2);
      await expect.poll(async () => (await button.boundingBox())!.y).toBeCloseTo(y, 1);
    }
  });

  test("the rail is dressed live, with a real clock and no percentage", { tag: "@server" }, async ({ page, shoot }) => {
    // A slow line, so that a picture is really on its way for a while.
    await page.route("**/api/practice/pictures/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    await page.goto("/practice/counter#dress");
    const again = page.getByRole("button", { name: /^Make all \d+ once more$/ });
    await expect(again).toBeVisible();
    const allThere = () => [...document.querySelectorAll<HTMLImageElement>("ol li img:first-child")].every((one) => one.complete && one.naturalWidth > 0);
    await expect.poll(() => page.evaluate(allThere)).toBe(true);
    await page.evaluate(() => {
      const seen = { looks: 0, empty: 0 };
      Object.assign(window, { seen });
      const look = () => {
        seen.looks += 1;
        if ([...document.querySelectorAll<HTMLImageElement>("ol li img:first-child")].some((one) => !one.complete || one.naturalWidth === 0)) seen.empty += 1;
        requestAnimationFrame(look);
      };
      look();
    });
    await again.click();
    await expect(page.getByRole("heading", { name: /^\d+ being made, \d+ waiting$/ })).toBeVisible();
    await shoot("practice-dressing", { whole: true });
    await expect(page.getByText(/%/)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^(\d+) of \1 made$/ })).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("ol li:not([data-state=done])")).toHaveCount(0);
    // No frame was ever empty: the last picture stays until the next one has come.
    const seen = await page.evaluate(() => (window as unknown as { seen: { looks: number; empty: number } }).seen);
    expect(seen.looks).toBeGreaterThan(50);
    expect(seen.empty).toBe(0);
    await expect(page.getByText("Practice closet: an AI-made person in our own 3D coats.")).toBeVisible();
    // The whole never took less than any of its parts.
    const inSeconds = (words: string) => Number(words.replace(/\ss$/, ""));
    const whole = inSeconds((await page.locator("time").textContent())!);
    const parts = (await page.locator("ol li p span:last-child").allTextContents()).map(inSeconds);
    expect(parts.length).toBeGreaterThan(5);
    expect(Math.max(...parts)).toBeLessThanOrEqual(whole);

    // Nobody sees them before somebody has looked, so that is what comes first.
    const check = page.getByRole("link", { name: "Check the pictures" });
    await expect(check).toBeInViewport({ ratio: 1 });
    expect((await check.boundingBox())!.y).toBeLessThan((await page.locator("ol li").first().boundingBox())!.y);
    const front = await page.context().newPage();
    await atTheRail(front, "/practice");
    await expect(front.getByText("Practice: no picture yet")).toBeVisible();
    await check.click();
    // One of them came out in another colour, and the page says that one did. Whoever looks finds it.
    await expect(page.getByText("One of these pictures is wrong on purpose.")).toBeVisible();
    for (let done = 1; done <= parts.length; done += 1) {
      await expect(page.getByText(`${done} of ${parts.length}`, { exact: true })).toBeVisible();
      if ((await page.getByRole("heading", { level: 1 }).textContent())!.startsWith("No.\u00a029")) {
        await shoot("practice-wrong", { whole: true });
        await page.getByRole("button", { name: "It doesn’t" }).click();
        await page.getByRole("button", { name: "The color" }).click();
      } else await page.getByRole("button", { name: "It matches" }).click();
    }
    await expect(page.getByRole("heading", { name: `${parts.length - 1} of ${parts.length} pictures match the real coat` })).toBeVisible();
    await expect(page.getByText("No match: the color. That one was wrong on purpose.")).toBeVisible();
    await shoot("practice-checked", { whole: true });
    await front.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(front.getByText("Practice: AI person, 3D coat")).toBeVisible();
    await front.close();
  });

  test("whoever comes to check the pictures finds them checked, and a way to try it", async ({ page, shoot }) => {
    await page.goto("/practice/counter");
    await page.getByRole("link", { name: /^Check the pictures/ }).click();
    await expect(page.getByRole("heading", { name: /^(\d+) of \1 pictures match the real coat$/ })).toBeVisible();
    const again = page.getByRole("button", { name: /^Make all \d+ once more$/ });
    await expect(again).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("Try it yourself. Make them once more, and one will be wrong on purpose.")).toBeVisible();
    await shoot("practice-check-again", { whole: true });
    await again.click();
    await expect(page.getByRole("heading", { name: /^\d+ being made, \d+ waiting$/ })).toBeVisible();
    await expect(page).toHaveURL(/#dress$/);
    // While they are being made there is nothing to make again.
    await page.goto("/practice/counter#check");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(again).toHaveCount(0);
  });

  test("kids’ coats answer with the length that is missing or left over", async ({ page, shoot }) => {
    await page.goto("/practice/small");
    await shoot("practice-small", { whole: true });
    await page.getByLabel("Sleeve").fill("58");
    await page.getByLabel("Width").fill("44");
    await expect(page.getByText(/^(Fits, \d+\scm to grow|Just fits)$/).first()).toBeVisible();
    await shoot("practice-small-fits", { whole: true });
    await page.getByRole("button", { name: /^Keep the .* for us$/ }).first().click();
    await expect(page.getByRole("heading", { name: "A coat is here for you." })).toBeVisible();
    await expect(page.getByText("Practice: nothing here is real.")).toBeVisible();
    await shoot("practice-small-kept", { whole: true });
    // The same person can be the volunteer next, and this page hears about it.
    const [counter] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Open the practice counter" }).click()]);
    await counter.getByRole("button", { name: "It fits" }).click();
    await expect(counter.getByText("It fits. It went home.")).toBeVisible();
    await page.bringToFront();
    await expect(page.getByRole("heading", { name: "This one is taken care of." })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText("Practice: nothing here is real.")).toBeVisible();
  });
});

test.describe("how it begins", () => {
  test.use({ firstVisit: true });

  test("the page opens inside the tag once, and any key skips that", async ({ page }) => {
    await page.goto("/practice");
    await expect(page.locator("main[data-opening]")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.locator("main[data-open]")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Take a coat. Bring a small one." })).toBeVisible();
    await page.reload();
    await expect(page.locator("main[data-open]")).toBeVisible();
    await expect(page.locator("main[data-opening]")).toHaveCount(0);
  });
});

test.describe("how it moves", () => {

  test("a coat pushed along the rail is on the person once it has passed", async ({ page }) => {
    await atTheRail(page, "/practice");
    const before = (await inFront(page).textContent())!;
    await flick(page, await handOn(page), 1);
    await expect(inFront(page)).not.toHaveText(before);
    const now = (await inFront(page).textContent())!;
    await expect(page.locator("img[data-on]")).toHaveAttribute("alt", new RegExp(now));
  });

  test("a short pull lets go again", async ({ page }) => {
    await atTheRail(page, "/practice");
    const before = (await inFront(page).textContent())!;
    const { width, height } = page.viewportSize()!;
    await page.mouse.move(width * 0.6, height * 0.3);
    await page.mouse.down();
    await page.mouse.move(width * 0.6 - 30, height * 0.3, { steps: 4 });
    await page.waitForTimeout(250);
    await page.mouse.up();
    await page.waitForTimeout(700);
    await expect(inFront(page)).toHaveText(before);
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
  });
});
