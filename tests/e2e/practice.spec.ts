import { CALM, atTheRail, expect, flick, handOn, inFront, seenBefore, slideTo, test } from "./help";

/** The practice closet: open to everybody, nothing in it is real, and it says so. */

test.describe("what happens", () => {
  test.use(CALM);

  test("one coat goes round: taken, a small one comes in, it fits, the other half says so", async ({ page, shoot }) => {
    await atTheRail(page, "/practice");
    await expect(page.getByText("Practice: AI person, 3D coat")).toBeVisible();
    await slideTo(page, "Camel wool overcoat");
    await page.getByRole("button", { name: "Costs a smaller coat. Or nothing." }).click();
    await page.getByRole("button", { name: "I have a small coat" }).click();
    await page.getByLabel(/^Sleeve/).fill("65");
    await expect(page.getByText("The number stays on this device.")).toBeHidden();
    await shoot("practice-measure");
    await page.getByRole("button", { name: "Keep this one for me" }).click();
    await expect(page.getByRole("heading", { name: /^Yours until/ })).toBeVisible();
    await page.getByRole("link", { name: "Open your half" }).click();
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
    await expect(page.getByRole("img", { name: "Your half of tag number 27. This coat costs a smaller one. Sleeve 62 to 68 cm. Or nothing. Just take it." })).toBeVisible();
    await shoot("practice-home");
  });

  test("how a picture is made is one tap from the rail, with every call it takes", async ({ page, shoot }) => {
    await atTheRail(page, "/practice");
    const how = page.getByRole("button", { name: "How was this picture made?" });
    await how.click();
    const turn = page.getByRole("button", { name: "Turn the tag round again" });
    await expect(turn).toBeVisible();
    await expect(page.getByText("An AI-made person in our own 3D coat. On the real rail Clothsy’s AI makes the picture, with these calls:")).toBeVisible();
    await expect(page.getByText("POST /images")).toHaveCount(2);
    await expect(page.getByText("POST /tryons")).toBeVisible();
    await expect(page.getByText("GET /tryons/{id}")).toBeVisible();
    // Nobody held our own render next to a real coat.
    await expect(page.getByText("Checked by hand")).toHaveCount(0);
    await shoot("practice-how");
    await page.getByRole("button", { name: "Back to the rail" }).click();
    await expect(how).toBeFocused();
    // Picked up for what it costs, it has its front towards them again.
    await page.getByRole("button", { name: "Costs a smaller coat. Or nothing." }).click();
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
    const again = page.getByRole("button", { name: /^Dress all \d+ once more$/ });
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
    await expect(page.getByText("Clothsy made none of these.")).toBeVisible();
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
    await expect(front.getByText("Practice: no picture of this one yet")).toBeVisible();
    await check.click();
    // One of them came out in another colour, and the page says that one did. Whoever looks finds it.
    await expect(page.getByText("One of these pictures is wrong on purpose.")).toBeVisible();
    for (let done = 1; done <= parts.length; done += 1) {
      await expect(page.getByText(`${done} of ${parts.length}`, { exact: true })).toBeVisible();
      if ((await page.getByRole("heading", { level: 1 }).textContent())!.startsWith("29")) {
        await shoot("practice-wrong", { whole: true });
        await page.getByRole("button", { name: "Not true" }).click();
        await page.getByRole("button", { name: "The colour" }).click();
      } else await page.getByRole("button", { name: "True", exact: true }).click();
    }
    await expect(page.getByRole("heading", { name: `${parts.length - 1} of ${parts.length} are true` })).toBeVisible();
    await expect(page.getByText("Not true: the colour. That one was wrong on purpose.")).toBeVisible();
    await shoot("practice-checked", { whole: true });
    await front.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(front.getByText("Practice: AI person, 3D coat")).toBeVisible();
    await front.close();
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

test.describe("how it moves", () => {
  test("the page opens inside the tag once, and any key skips that", async ({ page }) => {
    await page.goto("/practice");
    await expect(page.locator("main[data-opening]")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.locator("main[data-open]")).toBeVisible();
    await expect(inFront(page)).toBeVisible();
    await page.reload();
    await expect(page.locator("main[data-open]")).toBeVisible();
    await expect(page.locator("main[data-opening]")).toHaveCount(0);
  });

  test("a coat pushed along the rail is on the person once it has passed", async ({ page }) => {
    await seenBefore(page);
    await atTheRail(page, "/practice");
    const before = (await inFront(page).textContent())!;
    await flick(page, await handOn(page), 1);
    await expect(inFront(page)).not.toHaveText(before);
    const now = (await inFront(page).textContent())!;
    await expect(page.locator("img[data-on]")).toHaveAttribute("alt", new RegExp(now));
  });

  test("a short pull lets go again", async ({ page }) => {
    await seenBefore(page);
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
