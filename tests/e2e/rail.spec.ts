import { CALM, atRest, atTheRail, covered, expect, flick, handOn, inFront, nobodyWearsThem, notTheFirstVisit, oneCoat, place, placed, slideTo, slider, test, touching, type Page } from "./help";

/** The rail in impatient hands. Whatever they do, the page never mixes up two coats. */

const RAIL = "/practice";
const theTag = (page: Page) => page.getByRole("button", { name: /^Tag number/ });
const nextCoat = (page: Page) => page.getByRole("button", { name: /^(See the|No) next coat/ });
const previousCoat = (page: Page) => page.getByRole("button", { name: /^(See the|No) previous coat/ });

/** Words on the wall that lie on the coat in the picture, or on its tag. */
const onTheCoat = (page: Page) =>
  page.evaluate(() => {
    const picture = document.querySelector("main img[data-on]")!.getBoundingClientRect();
    const middle = picture.x + picture.width / 2;
    // From shoulder to shoulder, and most of the way down.
    const coat = { left: middle - picture.height * 0.19, right: middle + picture.height * 0.19, top: picture.y, bottom: picture.y + picture.height * 0.8 };
    const tag = document.querySelector("button[aria-label^='Tag number']")!.getBoundingClientRect();
    const found: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("section[data-words]")!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode as Text;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const { left, right, top, bottom } of range.getClientRects()) {
        if ([coat, tag].some((it) => right > it.left && left < it.right && bottom > it.top && top < it.bottom)) found.push(text.data);
      }
    }
    return found;
  });

/** What stops before the end of the page, or goes on past it. On an upright screen the coats stop where the floor begins. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const room = document.querySelector("main")!;
    const end = room.getBoundingClientRect().bottom;
    // The other ones are walls.
    const rail = [...room.querySelectorAll("canvas")].at(-1)!;
    const short = end - rail.getBoundingClientRect().bottom;
    const found: string[] = [];
    if (short > 1 && getComputedStyle(room).getPropertyValue("--upright").trim() !== "1") found.push(`coats, ${Math.round(short)} px before the end`);
    if (Math.abs(rail.height / rail.width - rail.clientHeight / rail.clientWidth) > 0.01) found.push("coats, out of shape");
    for (const mitten of room.querySelectorAll("section[data-words] [data-side] img")) if (mitten.getBoundingClientRect().bottom > end) found.push("a mitten");
    return found;
  });

/** What the two arrows lie on: words, buttons, the menu, the tag, or whoever stands there. Or the edge of the screen. */
const underTheArrows = (page: Page) =>
  page.evaluate(() => {
    const arrows = [...document.querySelectorAll("main > button")].map((one) => one.getBoundingClientRect());
    const things: [string, DOMRect][] = [];
    for (const root of document.querySelectorAll("section[data-words], header")) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode as Text;
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const line of range.getClientRects()) if (line.width > 2) things.push([text.data.trim().slice(0, 30), line]);
      }
    }
    for (const one of document.querySelectorAll("section[data-words] button, nav, button[aria-label^='Tag number']")) things.push([one.getAttribute("aria-label") ?? one.textContent!, one.getBoundingClientRect()]);
    const picture = document.querySelector("main img[data-on]")!.getBoundingClientRect();
    const middle = picture.x + picture.width / 2;
    things.push(["the person", new DOMRect(middle - picture.height * 0.19, picture.y, picture.height * 0.38, picture.height * 0.8)]);
    const found = arrows.length === 2 ? [] : [`${arrows.length} arrows`];
    for (const one of arrows) {
      if (Math.min(one.width, one.height) < 44) found.push("too small for a finger");
      if (one.left < 0 || one.top < 0 || one.right > innerWidth || one.bottom > innerHeight) found.push("off the screen");
      for (const [name, it] of [...things, ...arrows.filter((other) => other !== one).map((other) => ["the other one", other] as const)]) {
        if (Math.min(one.right, it.right) - Math.max(one.left, it.left) > 0.5 && Math.min(one.bottom, it.bottom) - Math.max(one.top, it.top) > 0.5) found.push(name);
      }
    }
    return [...new Set(found)];
  });

/** The tag gets to its place a moment after the slider has the new number, on a busy computer later than that. */
const clearArrows = (page: Page, where: string) => expect.poll(() => underTheArrows(page), where).toEqual([]);

test.describe("the arrows beside the coats", () => {
  test("bring the next coat and the one before, say which one that is, and count", async ({ page }) => {
    await atTheRail(page, RAIL);
    const [start, last] = [await place(page), Number(await slider(page).getAttribute("max"))];
    const first = (await inFront(page).textContent())!;
    await expect(page.locator("section[data-words]").getByText(`Coat ${start} of ${last}`)).toBeVisible();

    const other = (await nextCoat(page).getAttribute("aria-label"))!.replace("See the next coat: ", "");
    await nextCoat(page).click();
    await expect(inFront(page)).toHaveText(other);
    await atRest(page);
    expect(await place(page)).toBe(start + 1);
    await oneCoat(page);
    await expect(page.locator("section[data-words]").getByText(`Coat ${start + 1} of ${last}`)).toBeVisible();

    await expect(previousCoat(page)).toHaveAttribute("aria-label", `See the previous coat: ${first}`);
    await previousCoat(page).click();
    await expect(inFront(page)).toHaveText(first);
    await atRest(page);
    expect(await place(page)).toBe(start);
    await oneCoat(page);
  });

  test("count every press, and a swipe that begins on one of them is a swipe and no press", async ({ page }) => {
    await atTheRail(page, RAIL);
    const start = await place(page);
    await previousCoat(page).click();
    await previousCoat(page).click();
    await atRest(page);
    expect(await place(page)).toBe(start - 2);
    await oneCoat(page);

    const hand = await handOn(page);
    const { x, y, width, height } = (await nextCoat(page).boundingBox())!;
    const [from, across] = [{ x: x + width / 2, y: y + height / 2 }, page.viewportSize()!.width * 0.4];
    await hand.down(from.x, from.y);
    for (let i = 1; i <= 5; i += 1) await hand.move(from.x - (across * i) / 5, from.y);
    await hand.up();
    await atRest(page);
    expect(await place(page)).toBe(start - 1);
    await oneCoat(page);
  });

  test("end at the first coat, however quickly they are pressed", async ({ page }) => {
    await atTheRail(page, RAIL);
    await previousCoat(page).evaluate((arrow: HTMLElement) => {
      for (let press = 0; press < 12; press += 1) arrow.click();
    });
    await atRest(page);
    // Before it there is only the empty hanger.
    expect(await place(page)).toBe(1);
    await expect(previousCoat(page)).toHaveAccessibleName("No previous coat");
    await oneCoat(page);
  });
});

test.describe("hands that change their mind", () => {
  test("two quick flicks are two coats, and one there and one back are none", async ({ page }) => {
    await atTheRail(page, RAIL);
    const [start, hand] = [await place(page), await handOn(page)];
    await flick(page, hand, 1);
    await page.waitForTimeout(80);
    await flick(page, hand, 1);
    await atRest(page);
    expect(await place(page)).toBe(start + 2);
    await oneCoat(page);

    await flick(page, hand, -1);
    await page.waitForTimeout(80);
    await flick(page, hand, 1);
    await atRest(page);
    expect(await place(page)).toBe(start + 2);
    await oneCoat(page);
  });

  test("a flick that a busy page gets in one piece is still a flick", async ({ page }) => {
    await atTheRail(page, RAIL);
    const [start, hand] = [await place(page), await handOn(page)];
    const { width, height } = page.viewportSize()!;
    const y = height * 0.3;
    // Nobody waits for an answer in between: the page hears of all of it when it is done with something else.
    await Promise.all([
      page.evaluate(() => {
        for (const until = performance.now() + 400; performance.now() < until; );
      }),
      hand.down(width * 0.62, y),
      ...[0.55, 0.48, 0.41, 0.34, 0.3].map((x) => hand.move(width * x, y)),
      hand.up(),
    ]);
    await atRest(page);
    expect(await place(page)).toBe(start + 1);
    await oneCoat(page);
  });

  test("so do the arrow keys", async ({ page }) => {
    await atTheRail(page, RAIL);
    const start = await place(page);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(120);
    await page.keyboard.press("ArrowLeft");
    await atRest(page);
    expect(await place(page)).toBe(start);
    await oneCoat(page);
  });

  test("a coat that is pulled back right after it was let go", async ({ page }) => {
    await atTheRail(page, RAIL);
    const hand = await handOn(page);
    const { width, height } = page.viewportSize()!;
    for (const wait of [0, 60, 160, 320]) {
      await flick(page, hand, 1);
      await page.waitForTimeout(wait);
      await hand.down(width * 0.4, height * 0.3);
      await hand.move(width * 0.4 + 14, height * 0.3);
      await hand.move(width * 0.4 + 28, height * 0.3);
      await hand.up();
      await atRest(page);
      await oneCoat(page);
      await page.keyboard.press("Home");
      await atRest(page);
    }
  });

  test("a window that changes its size, or a phone that is turned, in the middle of a slide", async ({ page }, info) => {
    await atTheRail(page, RAIL);
    const { width, height } = page.viewportSize()!;
    for (const wait of [180, 300, 420]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(wait);
      await page.setViewportSize(info.project.name === "phone" ? { width: height, height: width } : { width: 1200, height: 800 });
      await atRest(page);
      await oneCoat(page);
      // And the rail is where the page thinks it is.
      const before = await place(page);
      await page.keyboard.press("ArrowLeft");
      await atRest(page);
      expect(await place(page)).toBe(before - 1);
      await oneCoat(page);
    }
  });

  test("a button that is pressed while the rail still rolls is about the coat whose name stands above it", async ({ page }) => {
    await atTheRail(page, RAIL);
    for (const wait of [500, 1300]) {
      await slider(page).focus();
      await page.keyboard.press("Home");
      await expect(slider(page)).toHaveValue("0");
      await atRest(page);
      await page.keyboard.press("End");
      await page.waitForTimeout(wait);
      // Read and pressed in one go: the rail does not wait for the test.
      const name = await page.evaluate(() => {
        const words = document.querySelector("section[data-words]")!;
        const take = [...words.querySelectorAll("button")].find((one) => one.textContent === "Take it");
        take?.click();
        return take ? words.querySelector("h2")!.textContent : null;
      });
      expect(name).not.toBeNull();
      await expect(page.getByRole("button", { name: "Put the tag back" })).toBeVisible();
      await atRest(page);
      await expect(slider(page)).toHaveAttribute("aria-valuetext", new RegExp(`, ${name}$`));
      await page.keyboard.press("Escape");
      expect(await oneCoat(page)).not.toBe("");
      await expect(inFront(page)).toHaveText(name!);
    }
  });

  test("a key press after a swipe is not taken for the end of the swipe", async ({ page }) => {
    await atTheRail(page, RAIL);
    const hand = await handOn(page);
    await flick(page, hand, 1);
    await atRest(page);
    await theTag(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Back to the rail" })).toBeVisible();
  });
});

for (const calm of [false, true]) {
  test.describe(calm ? "the whole coat, without motion" : "the whole coat", () => {
    test.use(calm ? CALM : {});

    test("is behind the tag, and a tap on it takes the tag away for a while", async ({ page, isMobile }) => {
      await atTheRail(page, RAIL);
      const picture = (await page.locator("img[data-on]").boundingBox())!;
      const [x, y] = [picture.x + picture.width * 0.4, picture.y + picture.height * 0.42];
      // A finger that rests on a picture for a moment would get the phone's menu for pictures.
      if (isMobile) expect(await page.evaluate(([left, top]) => document.elementFromPoint(left!, top!)!.tagName, [x, y])).not.toBe("IMG");
      const tag = theTag(page);
      const tap = async () => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      const tapTheCoat = async () => {
        // The tag swings in, and a tap on it while it passes by would open it. Two looks are half a second
        // apart: the second tap of a double one does nothing, so this one has to be a new one.
        let last = "";
        await expect
          .poll(async () => {
            const { x: left, y: top } = (await tag.boundingBox()) ?? { x: NaN, y: NaN };
            const [now, before] = [`${left.toFixed(0)} ${top.toFixed(0)}`, last];
            last = now;
            return now === before;
          }, { intervals: [500], timeout: 15_000 })
          .toBe(true);
        await tap();
        await expect(tag).toBeHidden();
        await expect(page.locator("main[data-view=rail]")).toBeVisible();
      };

      await tapTheCoat();
      // Long enough to look, and nobody has to bring it back.
      await page.waitForTimeout(2000);
      await expect(tag).toBeHidden({ timeout: 1 });
      await expect(tag).toBeVisible();

      // A second tap brings it before its time.
      await tapTheCoat();
      await page.waitForTimeout(600);
      await tap();
      await expect(tag).toBeVisible({ timeout: 1500 });

      // So does the keyboard, which cannot go to what is not there.
      await tapTheCoat();
      await page.keyboard.press("Tab");
      await expect(tag).toBeVisible({ timeout: 500 });

      // And whoever asks for the tag reads it.
      await tapTheCoat();
      await page.getByRole("button", { name: "Take it", exact: true }).click();
      await expect(page.getByRole("button", { name: "Put the tag back" })).toBeVisible({ timeout: 1500 });
      await expect(page.locator("main[data-view=tag]")).toBeVisible();
    });
  });
}

test.describe("without motion", () => {
  test.use(CALM);

  test("the arrows end where the coats end, and whoever got there with the keyboard stays on them", async ({ page }) => {
    await atTheRail(page, RAIL);
    const last = Number(await slider(page).getAttribute("max"));
    await slider(page).focus();
    await page.keyboard.press("Home");
    await expect(slider(page)).toHaveValue("0");
    // The volunteer without a coat. There is one after them, and none before.
    await expect(previousCoat(page)).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator("section[data-words]").getByText(`${last} coats`)).toBeVisible();
    await nextCoat(page).focus();
    for (let at = 1; at <= last; at += 1) {
      await page.keyboard.press("Enter");
      await expect(slider(page)).toHaveValue(String(at));
      await oneCoat(page);
    }
    for (const [end, value] of [[nextCoat(page), String(last)], [previousCoat(page), "1"]] as const) {
      await expect(end).toHaveAttribute("aria-disabled", "true");
      await expect(end).toHaveAccessibleName(/^No (next|previous) coat$/);
      await expect(end).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(slider(page)).toHaveValue(value);
      if (value === "1") break;
      await previousCoat(page).focus();
      for (let at = last - 1; at >= 1; at -= 1) {
        await page.keyboard.press("Enter");
        await expect(slider(page)).toHaveValue(String(at));
      }
    }
  });

  test("the arrows are away while something else is open", async ({ page }) => {
    await atTheRail(page, RAIL);
    const arrows = page.locator("main > button");
    await expect(arrows).toHaveCount(2);
    const away = async () => {
      for (const one of await arrows.all()) await expect(one).toBeHidden();
    };
    const back = async () => {
      for (const one of await arrows.all()) await expect(one).toBeVisible();
    };
    await back();
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await expect(page.locator("main[data-view=tag]")).toBeVisible();
    await away();
    await page.keyboard.press("Escape");
    await back();
    await page.goto(`${RAIL}#photo`);
    await expect(page.locator("main[data-view=photo]")).toBeVisible();
    await away();
    await page.goBack();
    await back();
    await page.getByRole("link", { name: "How it works" }).click();
    await expect(page.locator("main[data-view=how]")).toBeVisible();
    await away();
    await page.getByRole("button", { name: "See the coats" }).click();
    await back();
  });

  test("the arrows lie on nothing that somebody wants to see, in any window", async ({ page, isMobile }) => {
    // Every coat in every one of these windows.
    test.slow();
    const windows = isMobile
      ? ([[390, 844], [390, 664], [360, 640], [320, 568], [844, 390], [667, 375]] as const)
      : ([[1920, 1080], [1366, 768], [1366, 640], [1024, 768], [900, 600], [800, 780], [760, 740], [720, 700], [700, 560], [640, 360], [900, 900], [600, 600], [768, 1024], [320, 256]] as const);
    await atTheRail(page, RAIL);
    const last = Number(await slider(page).getAttribute("max"));
    for (const [width, height] of windows) {
      await page.setViewportSize({ width, height });
      await atRest(page);
      await slider(page).focus();
      await page.keyboard.press("Home");
      for (let at = 1; at <= last; at += 1) {
        await page.keyboard.press("ArrowRight");
        await expect(slider(page)).toHaveValue(String(at));
        await clearArrows(page, `${await inFront(page).textContent()}, ${width} by ${height}`);
      }
    }
  });

  test("on a phone the arrow to the next coat never moves, so no tag comes up under the thumb, and the buttons stay above the menu", { tag: "@server" }, async ({ page, isMobile }) => {
    test.skip(!isMobile, "beside a person there is room for the arrow and the tag");
    test.slow();
    // Pictures of some coats are still missing, and then of all of them.
    for (const places of [[2, 5], undefined]) {
      await page.unrouteAll();
      await nobodyWearsThem(page, places);
      for (const [width, height] of [[430, 932], [390, 844], [390, 664], [360, 640], [320, 568]] as const) {
        await page.setViewportSize({ width, height });
        await atTheRail(page, RAIL);
        await slideTo(page, "Charcoal herringbone coat");
        await expect(page.getByText("Practice: no picture yet").first()).toBeVisible();
        const menu = (await page.getByRole("navigation", { name: "SameTag" }).boundingBox())!;
        const spots = new Set<string>();
        await slider(page).focus();
        await page.keyboard.press("Home");
        for (let at = 1; at <= Number(await slider(page).getAttribute("max")); at += 1) {
          await page.keyboard.press("ArrowRight");
          await expect(slider(page)).toHaveValue(String(at));
          const where = `${await inFront(page).textContent()}, ${width} by ${height}`;
          await clearArrows(page, where);
          const { x, y } = (await nextCoat(page).boundingBox())!;
          spots.add(`${Math.round(x)}, ${Math.round(y)}`);
          for (const way of ["See it on me", "Take it"]) {
            const button = (await page.getByRole("button", { name: way, exact: true }).boundingBox())!;
            expect(button.y + button.height, `${way}, ${where}`).toBeLessThanOrEqual(menu.y);
          }
        }
        expect([...spots], `${width} by ${height}`).toHaveLength(1);
      }
    }
  });

  test("the arrows stay clear of a coat that hangs beside whoever has not tried it", { tag: "@server" }, async ({ page, isMobile }) => {
    // Nothing more is heard of the picture, so it stays there.
    await page.route("**/api/practice/tryons/**", () => {});
    await atTheRail(page, RAIL);
    await page.getByRole("button", { name: "See it on me" }).click();
    await expect(page.getByText("Making the picture", { exact: true })).toBeVisible();
    for (const [width, height] of isMobile
      ? ([[390, 844], [430, 932], [375, 667], [390, 664], [360, 640], [320, 568], [844, 390]] as const)
      : ([[1920, 1080], [1366, 768], [1366, 640], [1024, 768], [900, 600], [800, 780], [700, 560], [900, 900], [768, 1024]] as const)) {
      await page.setViewportSize({ width, height });
      await atRest(page);
      await clearArrows(page, `${width} by ${height}`);
      // The words are wider than what they say. They do not catch the finger either.
      for (const arrow of [previousCoat(page), nextCoat(page)]) await arrow.click({ trial: true });
    }
  });

  test("both ways on are on the first screen of a low phone and of a square window, whatever the coat is called", async ({ page, isMobile }) => {
    // Low and wide windows are looked at in bars.spec.ts.
    for (const [width, height] of isMobile ? ([[390, 664], [360, 640], [320, 568]] as const) : ([[600, 600], [700, 700], [900, 900]] as const)) {
      await page.setViewportSize({ width, height });
      await atTheRail(page, RAIL);
      const rail = slider(page);
      await rail.focus();
      await page.keyboard.press("Home");
      await expect(rail).toHaveValue("0");
      const last = Number(await rail.getAttribute("max"));
      expect(last).toBeGreaterThan(5);
      for (let at = 1; at <= last; at += 1) {
        await page.keyboard.press("ArrowRight");
        await expect(rail).toHaveValue(String(at));
        const where = `${await inFront(page).textContent()}, ${width} by ${height}`;
        for (const way of [page.getByRole("button", { name: "See it on me" }), page.getByRole("button", { name: "Take it", exact: true })]) await expect(way, where).toBeInViewport({ ratio: 1 });
      }
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
  });

  test("they stay there under a picture of Clothsy's, which has more to say about itself", { tag: "@server" }, async ({ page, isMobile }) => {
    test.skip(!isMobile, "beside a person there is room for it");
    await page.route("**/api/closet/rail", async (route) => {
      const answer = await route.fetch();
      const closet = (await answer.json()) as { coats: { worn: { ai: boolean; checked: boolean | null } | null }[] };
      for (const { worn } of closet.coats) if (worn) Object.assign(worn, { ai: true, checked: null });
      await route.fulfill({ response: answer, json: closet });
    });
    for (const [width, height] of [[390, 800], [390, 664], [360, 640]] as const) {
      await page.setViewportSize({ width, height });
      await atTheRail(page);
      await slideTo(page, "Camel wool overcoat");
      const where = `${width} by ${height}`;
      await expect(page.getByText(/^AI-generated by Clothsy, not checked yet/).first(), where).toBeInViewport({ ratio: 1 });
      for (const way of [page.getByRole("button", { name: "See it on me" }), page.getByRole("button", { name: "Take it", exact: true })]) await expect(way, where).toBeInViewport({ ratio: 1 });
    }
  });

  test("on a phone the next coat on the rail never hangs over the words", async ({ page, isMobile }) => {
    test.skip(!isMobile, "beside the words there is a person, not a coat");
    for (const [width, height] of [[353, 745], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await atTheRail(page, RAIL);
      const rail = slider(page);
      await rail.focus();
      await page.keyboard.press("Home");
      await expect(rail).toHaveValue("0");
      for (let at = 1; at <= Number(await rail.getAttribute("max")); at += 1) {
        await page.keyboard.press("ArrowRight");
        await expect(rail).toHaveValue(String(at));
        await atRest(page);
        expect(await covered(page), `${await inFront(page).textContent()}, ${width} by ${height}`).toEqual([]);
      }
    }
  });

  test("on a narrow phone it does not with the longest button either, and the two stay side by side", async ({ page, isMobile }) => {
    test.skip(!isMobile, "a wide screen has room for both");
    await page.setViewportSize({ width: 360, height: 740 });
    await atTheRail(page, RAIL);
    await page.getByRole("button", { name: "See it on me" }).click();
    await page.getByRole("button", { name: "Show the volunteer" }).click({ timeout: 20_000 });
    const [again, take] = [page.getByRole("button", { name: "Show me again" }), page.getByRole("button", { name: "Take it", exact: true })];
    await expect(again).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await atRest(page);
    expect(await covered(page)).toEqual([]);
    const [left, right] = [(await again.boundingBox())!, (await take.boundingBox())!];
    expect(Math.abs(left.y - right.y)).toBeLessThan(1);
    // As much room beside them as on the other side.
    expect(360 - right.x - right.width).toBeGreaterThanOrEqual(left.x - 1);
  });

  test("in a low or a zoomed window the words keep clear of the coat, and can all be pressed", async ({ page, isMobile }) => {
    // Phones on their side. A tablet on its side, and a laptop zoomed to 200 and to 400 percent.
    const windows = isMobile ? ([[844, 390], [667, 375]] as const) : ([[1024, 768], [640, 360], [320, 256]] as const);
    const clear = async (when: string) => {
      for (const [width, height] of windows) {
        await page.setViewportSize({ width, height });
        await atRest(page);
        expect(await touching(page), `${when}, ${width} by ${height}`).toEqual([]);
        expect(await onTheCoat(page), `${when}, ${width} by ${height}`).toEqual([]);
        // Down at the end of the page the coats go on, and the mittens are whole.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect.poll(() => cutOff(page), { message: `${when}, ${width} by ${height}` }).toEqual([]);
        await page.evaluate(() => window.scrollTo(0, 0));
      }
    };
    const back = page.getByRole("button", { name: "Back to the rail" });
    await atTheRail(page, RAIL);
    await clear("the volunteer");
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await back.click();
    await page.getByRole("button", { name: "See it on me" }).click();
    const take = page.getByRole("button", { name: "Take it", exact: true });
    await expect(take).toBeAttached({ timeout: 20_000 });
    await clear("their own picture");
    await take.click();
    await expect(back).toBeVisible();
  });

  test("nothing jumps when the code takes over from the stylesheet", async ({ browser, isMobile }) => {
    test.slow();
    const windows = isMobile ? ([[390, 844], [390, 664], [844, 390]] as const) : ([[1440, 900], [1024, 768], [640, 360], [320, 256]] as const);
    for (const [width, height] of windows) {
      const [before, after] = await Promise.all(
        [false, true].map(async (javaScriptEnabled) => {
          const context = await browser.newContext({ viewport: { width, height }, isMobile, javaScriptEnabled, ...CALM.contextOptions });
          await notTheFirstVisit(context);
          const page = await context.newPage();
          await page.goto(placed(RAIL));
          if (javaScriptEnabled) await page.locator("main[data-open]").waitFor();
          // Both with the letters that belong there: another font is wider or narrower.
          await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe("loaded");
          const places = await page.evaluate(() =>
            ["main img[data-on]", "section[data-words]", "header a", "main"].flatMap((one) => {
              const { x, y, width, height } = document.querySelector(one)!.getBoundingClientRect();
              return [x, y, width, height];
            }),
          );
          await context.close();
          return places;
        }),
      );
      after!.forEach((value, i) => expect(Math.abs(value - before![i]!), `${width} by ${height}, number ${i}`).toBeLessThan(1));
    }
  });

  test("without WebGL coats still hang on both sides, and never over what is open", { tag: "@server" }, async ({ page, shoot }) => {
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind === "webgl2" ? null : Reflect.apply(real, this, [kind, ...rest]);
      } as typeof real;
    });
    let nobody = false;
    await page.route("**/api/practice/rail", async (route) => {
      const answer = await route.fetch();
      const closet = (await answer.json()) as { coats: { worn: unknown }[] };
      if (nobody) for (const coat of closet.coats) coat.worn = null;
      await route.fulfill({ response: answer, json: closet });
    });
    const sides = page.locator("main[data-flat] img[data-side=left][src*=coats], main[data-flat] img[data-side=right][src*=coats]");
    const right = page.locator("main[data-flat] img[data-side=right][src*=coats]");
    for (nobody of [false, true]) {
      await page.goto("/practice");
      await expect(page.locator("main[data-open]")).toBeVisible();
      await expect(sides).toHaveCount(2);
      const own = await page.evaluate(() => document.querySelector("main h2")!.textContent!.split(" ")[0]!.toLowerCase());
      // In front, a coat hangs there itself for as long as nobody wears it.
      if (nobody) await expect(right).toHaveAttribute("src", new RegExp(own));
      else await expect(right).not.toHaveAttribute("src", new RegExp(own));
      await shoot(nobody ? "flat-nobody" : "flat");
      for (const open of ["tag", "photo"]) {
        await page.goto(`/practice#${open}`);
        await expect(page.locator(`section[data-for=${open}]`)).toBeVisible();
        for (const coat of await sides.all()) await expect(coat).toBeHidden();
        await shoot(`flat-${open}`);
        await page.goBack();
        await expect(page.locator("section[data-for]")).toHaveCount(0);
      }
    }
  });

  test("a swipe still brings the next coat, at once", async ({ page }) => {
    await atTheRail(page, RAIL);
    const [start, hand] = [await place(page), await handOn(page)];
    await flick(page, hand, 1);
    await expect(slider(page)).toHaveValue(String(start + 1));
    await oneCoat(page);
    await flick(page, hand, -1);
    await expect(slider(page)).toHaveValue(String(start));
    await oneCoat(page);
  });

  test("a rail whose drawing board was taken away is drawn again", async ({ page, troubles }) => {
    await atTheRail(page, RAIL);
    // The other ones are walls.
    const canvas = page.locator("main canvas").last();
    const { width, height } = page.viewportSize()!;
    // The bank on the right: steel, wood and cloth, all of it drawn.
    const bank = { x: Math.round(width * 0.8), y: Math.round(height * 0.05), width: Math.round(width * 0.2), height: Math.round(height * 0.4) };
    const look = () => page.screenshot({ clip: bank });
    // The same place with nothing drawn on it. On a busy computer the first drawing takes a while.
    await canvas.evaluate((one: HTMLCanvasElement) => void (one.style.visibility = "hidden"));
    const bare = await look();
    await canvas.evaluate((one: HTMLCanvasElement) => void (one.style.visibility = ""));
    await page.waitForLoadState("networkidle");
    let before = bare;
    await expect.poll(async () => {
      const was = before;
      before = await look();
      return before.equals(was) && !before.equals(bare);
    }, { timeout: 15_000, intervals: [600] }).toBe(true);
    await canvas.evaluate((one: HTMLCanvasElement) => {
      const lose = one.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
      lose.loseContext();
      return new Promise<void>((resolve) => {
        one.addEventListener("webglcontextrestored", () => resolve(), { once: true });
        setTimeout(() => lose.restoreContext(), 200);
      });
    });
    await expect.poll(async () => (await look()).equals(before), { timeout: 15_000 }).toBe(true);
    // The browser says so itself when a board is gone.
    expect(troubles.splice(0).filter((one) => !/context/i.test(one))).toEqual([]);
  });

  test("the name of a coat never lies on top of the name of the closet", async ({ page }) => {
    // 200% zoom on a laptop, and a phone on its side.
    for (const size of [
      { width: 720, height: 450 },
      { width: 844, height: 390 },
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size);
      await atTheRail(page, RAIL);
      await slider(page).focus();
      await page.keyboard.press("Home");
      const last = Number(await slider(page).getAttribute("max"));
      for (let at = 0; at <= last; at += 1) {
        await expect(slider(page)).toHaveValue(String(at));
        const [brand, name] = [(await page.getByRole("heading", { level: 1, name: "SameTag" }).boundingBox())!, (await inFront(page).boundingBox())!];
        expect(name.y, `${size.width}×${size.height}, place ${at}`).toBeGreaterThanOrEqual(brand.y + brand.height - 1);
        await page.keyboard.press("ArrowRight");
      }
    }
  });
});

test.describe("a tag in the hand", () => {
  test.use(CALM);

  test("is torn once, and is still the right one after a reload", async ({ page }) => {
    await atTheRail(page, RAIL);
    // Not the coat the page opens with.
    await page.keyboard.press("ArrowRight");
    const mine = await oneCoat(page);
    await theTag(page).click();
    await page.getByRole("button", { name: "I’ll take it" }).click();
    await expect(page.getByRole("heading", { name: /^Kept for you until/ })).toBeVisible();
    await expect(page.getByText("In a real closet, a kid this size is waiting for a coat.")).toBeVisible();
    await expect(page.locator("[data-torn]").first()).toBeAttached();

    await page.reload();
    await expect(page.locator("main[data-open]")).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Kept for you until/ })).toBeVisible();
    await expect(page.getByText(new RegExp(`^When you pick it up, say ${mine}\\.`))).toBeVisible();
    await expect(page.getByRole("link", { name: "Open my pickup page" })).toBeVisible();

    await page.getByRole("button", { name: "Back to the rail" }).click();
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    expect(await oneCoat(page)).toBe(mine);
    await page.keyboard.press("ArrowRight");
    await expect(slider(page)).not.toHaveAttribute("aria-valuetext", new RegExp(`^Number ${mine},`));
    await page.keyboard.press("ArrowLeft");
    expect(await oneCoat(page)).toBe(mine);
    await expect(page.locator("[data-torn]")).toHaveCount(0);
  });

  test("lies clear of what is written below it, on a phone and on every tablet held upright", async ({ page, isMobile }) => {
    for (const [width, height] of isMobile ? ([[390, 844], [360, 640]] as const) : ([[768, 1024], [820, 1180], [1024, 1366]] as const)) {
      await page.setViewportSize({ width, height });
      await atTheRail(page, RAIL);
      await theTag(page).click();
      await page.getByRole("button", { name: "I’ll take it" }).click();
      const head = page.getByRole("heading", { name: /^Kept for you until/ });
      await expect(head).toBeVisible();
      const [half, words] = [await page.locator("[data-torn]").last().boundingBox(), await head.boundingBox()];
      expect(half!.y + half!.height, `${width} by ${height}`).toBeLessThanOrEqual(words!.y);
      await page.getByRole("button", { name: "Change my mind" }).click();
      await expect(page.getByRole("button", { name: "I’ll take it" })).toBeVisible();
    }
  });

  test("goes back to the rail, and not to another website, when the page was opened with it", async ({ page }) => {
    await page.goto("about:blank");
    await atTheRail(page, `${RAIL}#tag`);
    await page.getByRole("button", { name: "Back to the rail" }).click();
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    await expect(page).toHaveURL(/\/practice\/?$/);
    await expect(inFront(page)).toBeVisible();
  });

  test("is put down when its coat goes home with somebody else, and the page says so", async ({ page, context }) => {
    await atTheRail(page, RAIL);
    await slideTo(page, "Navy peacoat");
    const no = await oneCoat(page);
    await theTag(page).click();
    await expect(page.getByRole("button", { name: "I’ll take it" })).toBeVisible();

    // The practice closet belongs to this visit, so its counter is one tab further.
    const counter = await context.newPage();
    await counter.goto(`/practice/counter#over/${no}`);
    await counter.getByRole("button", { name: "They are taking it" }).click();
    await expect(counter.getByText(`Navy peacoat, number ${no}, has gone home.`)).toBeVisible();
    await counter.close();

    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText(`Number ${no} has just left the rail. This is the next one.`)).toBeVisible();
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    expect(await oneCoat(page)).not.toBe(no);
  });

  test("keeps its trouble to itself, and an answer that was overtaken changes nothing", { tag: "@server" }, async ({ page, troubles }) => {
    // The very first look at the rail takes far too long.
    let first = true;
    await page.route("**/api/practice/rail", async (route) => {
      if (!first) return route.continue();
      first = false;
      const old = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 3500));
      await route.fulfill({ response: old }).catch(() => undefined);
    });
    await atTheRail(page, RAIL);
    await page.route("**/api/practice/coats/*/take", (route) => route.abort());
    await theTag(page).click();
    await page.getByRole("button", { name: "I’ll take it" }).click();
    const trouble = page.getByRole("main").getByRole("alert").filter({ hasText: /\w/ });
    await expect(trouble).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    await expect(trouble).toHaveCount(0);
    expect(troubles.splice(0).filter((one) => !one.includes("ERR_FAILED"))).toEqual([]);

    await page.unroute("**/api/practice/coats/*/take");
    await theTag(page).click();
    await page.getByRole("button", { name: "I’ll take it" }).click();
    const yours = page.getByRole("heading", { name: /^Kept for you until/ });
    await expect(yours).toBeVisible();
    // Now the old answer arrives. In it, the coat was still on the rail.
    await page.waitForTimeout(4000);
    await expect(yours).toBeVisible();
  });
});

test.describe("on a first visit", () => {
  test.use({ firstVisit: true });

  test("a closet where no child is waiting does not begin inside a tag without a hole", async ({ page }) => {
    await page.goto("/practice/counter#sizes");
    const sizes = page.getByRole("button", { name: "Not needed any more" });
    await expect(sizes).toHaveCount(3);
    for (const left of [2, 1, 0]) {
      await sizes.first().click();
      await page.getByRole("button", { name: "Yes, take it off" }).click();
      await expect(sizes).toHaveCount(left);
    }
    await expect(page.getByText("Nobody is waiting.")).toBeVisible();

    await page.addInitScript(() => {
      const seen = window as unknown as { began?: boolean };
      new MutationObserver(() => {
        if (document.querySelector("main[data-opening]")) seen.began = true;
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-opening"] });
    });
    await atTheRail(page, RAIL);
    await expect(page.getByRole("heading", { name: "Take a coat. Bring a small one." })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { began?: boolean }).began ?? false)).toBe(false);
    await page.getByRole("button", { name: "See the coats" }).click();
    await expect(page.getByText("Free. Just take it.", { exact: true })).toBeVisible();
  });
});
