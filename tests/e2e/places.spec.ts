import { CALM, atTheRail, expect, inFront, noted, openTheCounter, slideTo, test, type Page } from "./help";

/** Finding one's way: the same five places on every page, and one screen that says what this is. */

const PLACES = ["Coats", "Kids’ coats", "Coat pool", "How it works", "Volunteers"];
const menu = (page: Page) => page.getByRole("navigation", { name: "SameTag" });
const what = (page: Page) => page.getByRole("heading", { name: "Take a coat. Bring a small one." });

test.describe("the menu", () => {
  test.use(CALM);

  test("is the same on every page, and says which place is open", async ({ page, shoot }) => {
    for (const [at, here] of [
      ["/practice", "Coats"],
      ["/practice#how", "How it works"],
      ["/practice/small", "Kids’ coats"],
      ["/practice/pool", "Coat pool"],
      ["/practice/counter", "Volunteers"],
      ["/practice/counter#over", "Volunteers"],
      ["/practice/t/nothing-is-under-this-key-0000000", "Coats"],
    ] as const) {
      await page.goto("about:blank");
      await page.goto(at);
      await expect(menu(page).getByRole("link"), at).toHaveText(PLACES);
      await expect(menu(page).locator("[aria-current]"), at).toHaveText([here]);
      for (const link of await menu(page).getByRole("link").all()) await expect(link, at).toBeInViewport({ ratio: 1 });
    }
    await shoot("places-half");
  });

  test("leads from each place to each other one, and Back retraces the way", async ({ page }) => {
    await atTheRail(page, "/practice");
    const signs: Record<string, () => Promise<void>> = {
      Coats: () => expect(page.getByRole("slider", { name: "Coats on the rail" })).toBeVisible(),
      "Kids’ coats": () => expect(page.getByRole("heading", { name: "Kids’ coats are free, always." })).toBeVisible(),
      "Coat pool": () => expect(page.getByRole("heading", { name: "Hand-me-downs for the whole town." })).toBeVisible(),
      "How it works": () => expect(what(page)).toBeVisible(),
      Volunteers: () => expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible(),
    };
    const go = async (name: string) => {
      await menu(page).getByRole("link", { name, exact: true }).click();
      await signs[name]!();
      await expect(menu(page).locator("[aria-current]")).toHaveText([name]);
    };
    const way = ["How it works", "Kids’ coats", "Coat pool", "Volunteers", "Coat pool", "How it works", "Volunteers", "Kids’ coats", "Coats", "Coat pool", "Coats"];
    for (const name of way) await go(name);
    for (const name of ["Coat pool", "Coats", "Kids’ coats", "Volunteers", "How it works", "Coat pool", "Volunteers", "Coat pool", "Kids’ coats", "How it works", "Coats"]) {
      await page.goBack();
      await signs[name]!();
    }
  });

  test("closes what is open when its own place is pressed", async ({ page }) => {
    await atTheRail(page, "/practice");
    await slideTo(page, "Navy peacoat");
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await expect(page).toHaveURL(/#tag$/);
    await menu(page).getByRole("link", { name: "Coats", exact: true }).click();
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    await expect(inFront(page)).toHaveText("Navy peacoat");
    await expect(page).toHaveURL(/\/practice\/?$/);
  });

  test("lies over nothing at the end of any page, and stays where it is", async ({ page, isMobile }) => {
    test.skip(!isMobile, "on a wide screen it is the first line of the page");
    for (const at of ["/practice", "/practice#how", "/practice#tag", "/practice/small", "/practice/pool", "/practice/counter", "/practice/counter#hang", "/practice/counter#sizes", "/practice/counter#old"]) {
      await page.goto("about:blank");
      await page.goto(at);
      await expect(menu(page)).toBeVisible();
      const top = (await menu(page).boundingBox())!.y;
      // What comes from the server makes a page longer. So: to the end, until there is no more of it.
      await expect(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(200);
        const lowest = await page.evaluate(() => {
          const nav = document.querySelector("nav[aria-label=SameTag]")!;
          return Math.max(...[...document.querySelectorAll("main a, main button, main input, main p")].filter((one) => !nav.contains(one) && !one.closest("[inert], .sr") && one.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((one) => one.getBoundingClientRect().bottom));
        });
        expect(lowest, at).toBeLessThanOrEqual(top + 1);
      }).toPass({ timeout: 10_000 });
      expect((await menu(page).boundingBox())!.y, at).toBeCloseTo(top, 0);
    }
  });
});

test.describe("somebody who comes for the first time", () => {
  test.use({ ...CALM, firstVisit: true });

  test("reads what this is before anything else, on one screen, and once", async ({ page, shoot }) => {
    await page.goto("/practice");
    await expect(page.locator("main[data-open]")).toBeVisible();
    await expect(what(page)).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: /^\d/ })).toHaveText([/^1Pick a coat\./, /^2See it on you\./, /^3Take it\./, /^4Bring a small one/]);
    const see = page.getByRole("button", { name: "See the coats" });
    await expect(see).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await shoot("how");
    await see.click();
    await expect(page.getByRole("slider", { name: "Coats on the rail" })).toBeVisible();
    await expect(page).toHaveURL(/\/practice\/?$/);
    await expect(what(page)).toHaveCount(0);

    await page.reload();
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    await expect(what(page)).toHaveCount(0);
    // And it is always there for whoever wants it again.
    await menu(page).getByRole("link", { name: "How it works" }).click();
    await expect(what(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
  });

  test("who comes for a coat, a half or the counter gets that", async ({ page }) => {
    await page.goto("/practice#tag");
    await expect(page.getByRole("heading", { name: "Take it. It’s free." })).toBeVisible();
    await page.goto("/practice/small");
    await expect(page.getByRole("heading", { name: "Kids’ coats are free, always." })).toBeVisible();
    await page.goto("/practice/pool");
    await expect(page.getByRole("heading", { name: "Hand-me-downs for the whole town." })).toBeVisible();
    await page.goto("/practice/counter");
    await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
  });

  test("the real closet says it too, and shows the way to one where nothing is real", { tag: "@server" }, async ({ page, shoot, troubles }) => {
    await page.goto("/");
    await expect(what(page)).toBeVisible();
    await expect(page.getByRole("link", { name: "Try it in the practice closet" })).toHaveAttribute("href", "/practice");
    await shoot("how-real");
    await openTheCounter(page);
    // Before the code, the counter says no.
    expect(troubles.splice(0)).toEqual(noted(401));
    await menu(page).getByRole("link", { name: "Coats", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
