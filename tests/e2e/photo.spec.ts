import { CALM, SOMEBODY, agrees, atRest, atTheRail, betweenTwoWalls, covered, expect, flick, handOn, inFront, inTheDark, keepsThePlace, nobodyWearsThem, picks, place, readable, sideways, slideTo, statement, test, type Page } from "./help";

/** What happens to somebody's own photo: before the yes, on the wall, and when it is removed. */

/** WCAG AA for ordinary words. */
const CLEAR = 4.5;

const gone = (page: Page) => page.getByRole("main").getByText(/^Gone from this page and from this server\./);
/** Whether the big picture is one that only this device has, or was made from it. */
const wall = (page: Page) => page.locator("img[data-on]").getAttribute("src");

test.describe("on the wall of the visitor", () => {
  test.use(CALM);

  test("every word can be read in front of a dark photo, first of all what they agree to", { tag: "@server" }, async ({ page, shoot }) => {
    await atTheRail(page);
    await slideTo(page, "Camel wool overcoat");
    await picks(page, await inTheDark());
    await shoot("dark-consent");
    for (const words of [
      statement(page),
      page.getByText("Optional. You don’t need a photo to get the coat."),
      page.getByText(/^It has to be a photo of you that is yours to use\./),
      page.getByRole("link", { name: "Clothsy’s terms" }),
      page.getByRole("button", { name: "I am 18 or older and I agree" }),
    ]) {
      expect(await readable(words), (await words.textContent())!).toBeGreaterThanOrEqual(CLEAR);
    }

    await agrees(page);
    await shoot("dark-me", { whole: true });
    for (const words of [
      inFront(page),
      page.getByText("Sleeve 89 cm, width 56 cm"),
      page.getByText("Simulation: an AI-made stand-in for you.").first(),
      page.getByRole("button", { name: "Remove my photo" }),
      page.getByRole("button", { name: "Show the volunteer" }),
      page.getByRole("button", { name: "Take it", exact: true }),
    ]) {
      expect(await readable(words), (await words.textContent())!).toBeGreaterThanOrEqual(CLEAR);
    }

    await page.getByRole("button", { name: "Remove my photo" }).click();
    await shoot("dark-removed", { whole: true });
    expect(await readable(gone(page))).toBeGreaterThanOrEqual(CLEAR);
  });

  test("every word can be read in a room with two walls and another floor", { tag: "@server" }, async ({ page, shoot }) => {
    await atTheRail(page);
    await slideTo(page, "Camel wool overcoat");
    await picks(page, await betweenTwoWalls());
    await agrees(page);
    await shoot("two-walls", { whole: true });
    const menu = () => page.getByRole("navigation", { name: "SameTag" }).getByRole("link").all();
    for (const words of [
      ...(await menu()),
      page.getByText(/^See it on you\./).first(),
      inFront(page),
      page.getByText(/^Free\. /),
      page.getByText("Sleeve 89 cm, width 56 cm"),
      page.getByText("Simulation: an AI-made stand-in for you.").first(),
      page.getByRole("button", { name: "Show the volunteer" }),
      page.getByRole("button", { name: "Remove my photo" }),
    ]) {
      expect(await readable(words), (await words.textContent())!).toBeGreaterThanOrEqual(CLEAR);
    }

    // They come closer, and the other wall is behind more of the words.
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    const tag = page.locator("[data-for=tag]");
    await expect(tag.getByRole("button", { name: "I’ll take it" })).toBeVisible();
    await shoot("two-walls-tag", { whole: true });
    for (const words of [...(await menu()), tag.getByRole("heading"), tag.getByText(/^It’s yours to keep/), tag.getByRole("button", { name: "How was this picture made?" }), tag.getByRole("button", { name: "Back to the rail" })]) {
      expect(await readable(words), `closer: ${await words.textContent()}`).toBeGreaterThanOrEqual(CLEAR);
    }
  });

  test("after a reload the server still has the photo, and the page can still have it removed", { tag: "@server" }, async ({ page }) => {
    const again = async () => {
      const look = page.waitForResponse((answer) => new URL(answer.url()).pathname === "/api/closet/rail");
      await page.reload();
      await look;
      await expect(page.locator("main[data-open]")).toBeVisible();
    };
    await atTheRail(page);
    await slideTo(page, "Camel wool overcoat");
    await picks(page);
    await agrees(page);
    await again();
    await expect(page.getByRole("img", { name: /\byou in / })).toHaveCount(0);
    await page.getByRole("button", { name: "Remove my photo" }).click();
    await expect(gone(page)).toBeVisible();
    await again();
    await expect(page.getByRole("button", { name: "See it on me" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove my photo" })).toHaveCount(0);
  });

  test("the keyboard is taken to what they agree to, before the button that does it", { tag: "@server" }, async ({ page }) => {
    await atTheRail(page);
    await picks(page);
    await expect(statement(page)).toBeFocused();
    await expect(statement(page)).toBeInViewport();
    // The statement, then the terms, then the two answers.
    const terms = page.getByRole("link", { name: "Clothsy’s terms" });
    expect((await terms.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Tab");
    await expect(terms).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "I am 18 or older and I agree" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    // The button they came from is gone while the picture is being made. They go on at the coat.
    await expect(inFront(page)).toBeFocused();
  });

  test("a removal that reaches nobody is not called one, and can be sent again", { tag: "@server" }, async ({ page, troubles }) => {
    await atTheRail(page);
    await picks(page);
    await agrees(page);
    await page.route("**/api/closet/clear", (route) => route.abort());
    await page.getByRole("button", { name: "Remove my photo" }).click();
    await expect(page.getByRole("main").getByText("Gone from this page. The server could not be reached, so it may still have it.")).toBeVisible();
    await expect(page.getByRole("img", { name: /you in/i })).toHaveCount(0);
    expect(troubles.splice(0).filter((one) => !one.includes("ERR_FAILED"))).toEqual([]);

    await page.unroute("**/api/closet/clear");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(gone(page)).toBeVisible();
  });

  for (const phone of ["a new phone", "an older one"]) {
    test(`a photo taken sideways stands upright, on ${phone}`, { tag: "@server" }, async ({ page }) => {
      if (phone === "an older one") {
        await page.addInitScript(() => {
          // What it says about a wish it has never heard of.
          window.createImageBitmap = () => Promise.reject(new TypeError("Type error"));
        });
      }
      await atTheRail(page);
      await page.getByRole("button", { name: "See it on me" }).click();
      const [input, photo] = [page.locator("input[type=file]"), page.getByAltText("The photo you picked")];
      const shape = () => photo.evaluate((one: HTMLImageElement) => [one.naturalWidth, one.naturalHeight]);
      // What only calls itself a photo is none.
      await input.setInputFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]) });
      await expect(page.getByText("That photo would not open")).toBeVisible();
      await input.setInputFiles(SOMEBODY);
      await expect(photo).toBeVisible();
      const [upright, before] = [await shape(), await photo.getAttribute("src")];
      await input.setInputFiles(await sideways());
      await expect(photo).not.toHaveAttribute("src", before!);
      expect(await shape()).toEqual(upright);
      expect(upright[1]).toBeGreaterThan(upright[0]!);
      await page.getByRole("button", { name: "Use this one" }).click();
      await expect(statement(page)).toBeVisible();
    });
  }

  test("nothing of a photo stays in the memory of the page", { tag: "@server" }, async ({ page }) => {
    await page.addInitScript(() => {
      const kept = new Set<string>();
      Object.assign(window, { kept });
      const [make, drop] = [URL.createObjectURL.bind(URL), URL.revokeObjectURL.bind(URL)];
      URL.createObjectURL = (what) => {
        const url = make(what);
        kept.add(url);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        kept.delete(url);
        drop(url);
      };
    });
    const kept = () => page.evaluate(() => (window as unknown as { kept: Set<string> }).kept.size);
    await atTheRail(page);

    await test.step("one is picked, and another one instead of it", async () => {
      await page.getByRole("button", { name: "See it on me" }).click();
      const input = page.locator("input[type=file]");
      const second = page.getByRole("button", { name: "Use this one" });
      await input.setInputFiles(SOMEBODY);
      await expect(second).toBeEnabled();
      const before = await page.getByAltText("The photo you picked").getAttribute("src");
      await input.setInputFiles(await inTheDark());
      await expect(page.getByAltText("The photo you picked")).not.toHaveAttribute("src", before!);
      expect(await kept()).toBe(1);
    });
    await test.step("and nobody agrees", async () => {
      await page.getByRole("button", { name: "Skip this" }).click();
      await expect(page.locator("main[data-view=rail]")).toBeVisible();
      await expect.poll(kept).toBe(0);
      await picks(page);
      await page.getByRole("button", { name: "No, skip this" }).click();
      await expect.poll(kept).toBe(0);
    });
    await test.step("or it is used, and removed", async () => {
      await picks(page);
      await agrees(page);
      await page.getByRole("button", { name: "Remove my photo" }).click();
      await expect(gone(page)).toBeVisible();
      await expect.poll(kept).toBe(0);
    });
  });
});

test.describe("while a coat is on its way", () => {

  test("a photo that is removed does not come back with it", { tag: "@server" }, async ({ page }) => {
    await atTheRail(page);
    // Two coats side by side, both of them on the visitor.
    await slideTo(page, "Navy peacoat");
    await atRest(page);
    await picks(page);
    await agrees(page);
    await atRest(page);
    const from = await place(page);
    const by = from > 1 ? -1 : 1;
    const hand = await handOn(page);
    await flick(page, hand, by);
    await atRest(page);
    await page.getByRole("button", { name: "See it on me" }).click();
    // The simulation's picture of a visitor. The volunteer's pictures are the closet's own.
    await expect(page.getByRole("img", { name: /\byou in / })).toBeVisible();
    // It came with the coat, which flew there.
    await atRest(page);
    expect(await wall(page)).toMatch(/^\/closet\/worn\/[a-z-]+\.jpg$/);

    // On the way back, while the coat is still flying.
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find((one) => one.textContent === "Remove my photo")!;
      const main = document.querySelector("main")!;
      new MutationObserver((_, watch) => {
        if (main.dataset.flying === undefined) return;
        watch.disconnect();
        setTimeout(() => button.click(), 250);
      }).observe(main, { attributes: true, attributeFilter: ["data-flying"] });
    });
    await flick(page, hand, by > 0 ? -1 : 1);
    await expect(gone(page)).toBeVisible();
    await atRest(page);
    expect(await place(page)).toBe(from);
    expect(await wall(page)).toMatch(/^\/api\/closet\/pictures\//);
    await expect(page.getByRole("img", { name: /^Your photo|\byou in / })).toHaveCount(0);
  });
});

test.describe("before anybody agrees", () => {
  test.use(CALM);

  for (const [width, height] of [[1440, 900], [1280, 720], [1366, 650], [1024, 768], [800, 700], [390, 664], [390, 844]] as const) {
    test(`at ${width} by ${height} what they agree to is clear of the coat, and the yes is on the same screen`, { tag: "@server" }, async ({ page, isMobile, shoot }) => {
      test.skip(isMobile !== width < 500, "the other kind of screen");
      await page.setViewportSize({ width, height });
      await atTheRail(page, "/practice");
      await slideTo(page, "Navy peacoat");
      await page.goto("/practice#photo");
      await page.locator("input[type=file]").setInputFiles(SOMEBODY);
      await page.getByRole("button", { name: "Use this one" }).click();
      await expect(statement(page)).toBeVisible();
      await shoot(`agree-${width}x${height}`);
      if (height !== 700) await expect(page.getByRole("button", { name: "I am 18 or older and I agree" })).toBeInViewport({ ratio: 1 });
      // As far as the sleeve of the coat, which is as dark as the letters. On a phone the screen covers the coat.
      const past = await page.locator("section[data-for=photo]").evaluate((panel) => {
        const picture = document.querySelector("main img[data-on]")!.getBoundingClientRect();
        const sleeve = picture.left + picture.width / 2 - 0.205 * picture.height;
        const range = document.createRange();
        return [...panel.querySelectorAll("h2, p, a")].flatMap((one) => (range.selectNodeContents(one), [...range.getClientRects()])).reduce((most, { right }) => Math.max(most, right - sleeve), -Infinity);
      });
      if (!isMobile) expect(past).toBeLessThanOrEqual(0);
    });
  }
});

test.describe("the tag of a coat that nobody wears yet", () => {
  test.use(CALM);

  test("is all on the screen when it is held close, and nothing hangs over its buttons", { tag: "@server" }, async ({ page, isMobile, shoot }) => {
    await nobodyWearsThem(page);
    await atTheRail(page, "/practice");
    const sizes = isMobile ? ([[390, 844], [390, 664], [320, 568]] as const) : ([[1440, 900], [1366, 650], [1024, 768], [768, 1024]] as const);
    await expect(page.getByText("Practice: no picture yet").first()).toBeVisible();
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    const tag = page.getByRole("button", { name: "Put the tag back" });
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(tag, `${width} by ${height}`).toBeInViewport({ ratio: 1 });
      await page.getByRole("button", { name: "I’ll take it" }).click({ trial: true });
      await shoot(`tag-nobody-${width}x${height}`);
    }
  });
});

test.describe("an open tag", () => {
  test("stays where it is, with the keyboard on it, while their picture comes", async ({ page }) => {
    await atTheRail(page, "/practice");
    await page.getByRole("button", { name: "See it on me" }).click();
    await page.getByRole("button", { name: /^Tag number / }).focus();
    await page.keyboard.press("Enter");
    const tag = page.getByRole("button", { name: "Put the tag back" });
    await expect(tag).toBeVisible();
    await tag.focus();
    await expect(page.getByRole("img", { name: /stands in for you in / })).toBeVisible({ timeout: 20_000 });
    await atRest(page);
    await expect(tag).toBeFocused();
    await expect.poll(() => tag.evaluate((one) => getComputedStyle(one.parentElement!).opacity), { timeout: 1500 }).toBe("1");
  });
});

test.describe("whoever stands in for the visitor in the practice closet", () => {
  test.use(CALM);

  test("stands in for the visitor in one tap, looks different, and nobody is asked for anything", async ({ page, shoot }) => {
    await atTheRail(page, "/practice");
    const main = page.locator("main");
    const colour = () => main.evaluate((one) => getComputedStyle(one).getPropertyValue("--wall"));
    const before = await colour();
    await page.getByRole("button", { name: "See it on me" }).click();
    await expect(page.getByRole("img", { name: /stands in for you in / })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Practice: an AI-made stand-in for you.").first()).toBeVisible();
    await expect(page.locator("input[type=file]")).toHaveCount(0);
    expect(await wall(page)).toContain("/closet/you/");
    expect(await colour()).not.toBe(before);
    await shoot("practice-you");
    await page.getByRole("button", { name: "Remove my picture" }).click();
    await expect(page.getByText("Practice: AI person, 3D coat").first()).toBeVisible();
    await expect(page.getByRole("main").getByText("The picture is gone.")).toBeVisible();
    expect(await colour()).toBe(before);
    await keepsThePlace(page);

    // And it is: the next one is made again, and takes as long as the first.
    await page.getByRole("button", { name: "See it on me" }).click();
    const tapped = Date.now();
    await expect(page.locator("[data-clock]")).toBeVisible();
    await expect(page.getByRole("img", { name: /stands in for you in / })).toBeVisible({ timeout: 20_000 });
    expect(Date.now() - tapped).toBeGreaterThan(1000);
  });

  test("a tap is answered at once, and the clock runs from it", { tag: "@server" }, async ({ page }) => {
    await atTheRail(page, "/practice");
    await page.route("**/closet/you/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    const see = page.getByRole("button", { name: "See it on me" });
    await see.click();
    await expect(page.getByText("Fetching somebody to stand in for you", { exact: true })).toBeVisible({ timeout: 700 });
    await expect(see).toHaveCount(0);
    // Once it is really being made, the clock knows how long they have been waiting already.
    await expect(page.getByText("Making the picture", { exact: true })).toBeVisible();
    expect(parseFloat((await page.locator("[data-clock]").textContent())!)).toBeGreaterThanOrEqual(1);
    await expect(page.getByRole("img", { name: /stands in for you in / })).toBeVisible();
  });

  test("what happens to it is said on the first screen, also when nothing comes of it", { tag: "@server" }, async ({ page, isMobile, shoot, troubles }) => {
    // Nobody hears from the picture again, so the clock goes on.
    await page.route("**/api/practice/tryons/**", () => {});
    const see = page.getByRole("button", { name: "See it on me" });
    for (const [width, height] of isMobile ? ([[390, 844], [390, 664], [320, 568]] as const) : ([[1440, 900], [1280, 640], [640, 700]] as const)) {
      const where = `${width} by ${height}`;
      await page.setViewportSize({ width, height });
      await atTheRail(page, "/practice");
      await see.click();
      const step = page.getByText("Making the picture", { exact: true });
      await expect(step).toBeVisible();
      for (const words of [page.locator("[data-clock]"), step]) await expect(words, where).toBeInViewport({ ratio: 1 });
      await shoot(`waiting-${width}x${height}`);

      await page.route("**/api/practice/tryons", (route) => route.fulfill({ status: 503, json: { code: "UNAVAILABLE", error: "Not now." } }));
      await page.reload();
      await expect(page.locator("main[data-open]")).toBeVisible();
      await see.click();
      for (const it of [page.getByRole("main").getByRole("alert").filter({ hasText: "Clothsy is not working right now." }), page.getByRole("button", { name: "Try again" })]) await expect(it, where).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY), where).toBe(0);
      await shoot(`refused-${width}x${height}`);
      expect(troubles.splice(0).filter((one) => !one.includes("503"))).toEqual([]);
      await page.unroute("**/api/practice/tryons");
    }
  });

  test("a coat that nobody wears hangs beside the words, never over them", { tag: "@server" }, async ({ page, shoot }) => {
    // Nothing more is heard of the picture, so everybody stays in the middle of the wait.
    await page.route("**/api/practice/tryons/**", () => {});
    await atTheRail(page, "/practice");
    for (const title of ["Camel wool overcoat", "Long black puffer"]) {
      await slideTo(page, title);
      await page.getByRole("button", { name: "See it on me" }).click();
      await expect(page.getByText("Making the picture", { exact: true })).toBeVisible();
      await atRest(page);
      await shoot(`beside-${title.split(" ")[0]!.toLowerCase()}`);
      expect(await covered(page), title).toEqual([]);
    }
  });

  test("says when it cannot come, and comes with the next tap", { tag: "@server" }, async ({ page, troubles }) => {
    await atTheRail(page, "/practice");
    await page.route("**/closet/you/**", (route) => route.abort());
    await page.getByRole("button", { name: "See it on me" }).click();
    const trouble = page.getByRole("main").getByRole("alert").filter({ hasText: /\w/ });
    await expect(trouble).toHaveCount(1);
    expect(troubles.splice(0).filter((one) => !one.includes("ERR_FAILED"))).toEqual([]);
    await page.unroute("**/closet/you/**");
    await page.getByRole("button", { name: "See it on me" }).click();
    await expect(page.getByText("Practice: an AI-made stand-in for you.").first()).toBeVisible();
    await expect(trouble).toHaveCount(0);
  });
});
