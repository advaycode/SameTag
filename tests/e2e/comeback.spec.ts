import type { ClosetResponse } from "../../src/lib/shared/contract";
import { CALM, SOMEBODY, atTheRail, expect, inFront, keepsThePlace, noted, oneCoat, picks, slideTo, slider, statement, test, type Page } from "./help";

/** Somebody looks at something else for a moment, and comes back: by the page's own links, by Back, and with the keyboard. */

test.use(CALM);

const photoScreen = (page: Page) => page.locator("[data-for=photo]");
const theTag = (page: Page) => page.getByRole("button", { name: /^Tag number / });
const agree = (page: Page) => page.getByRole("button", { name: "I am 18 or older and I agree" });
const making = (page: Page) => page.getByText("Making the picture", { exact: true });

/** Whether there is a rail on the wall: the picture with it and without it are not the same. */
async function drawn(page: Page): Promise<boolean> {
  const { width, height } = page.viewportSize()!;
  const look = () => page.screenshot({ clip: { x: 0, y: 0, width, height: height / 2 } });
  const withIt = await look();
  const hidden = await page.addStyleTag({ content: "main canvas { visibility: hidden !important }" });
  const without = await look();
  await hidden.evaluate((style) => (style as Element).remove());
  return !withIt.equals(without);
}

/** The closet's next look at itself comes when the page is looked at again. */
const lookAgain = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test.describe("a picture that is being made", () => {
  for (const way of ["the link", "Back"]) {
    test(`is there for whoever looked at something else and comes back by ${way}`, { tag: "@server" }, async ({ page }) => {
      const sent: string[] = [];
      page.on("request", (request) => request.method() === "POST" && sent.push(new URL(request.url()).pathname));
      // It takes as long as this test wants it to.
      let done = false;
      await page.route(/\/api\/closet\/tryons\/[\w-]+$/, async (route) => {
        const response = await route.fetch();
        const answer = await response.json();
        await route.fulfill({ response, json: done ? answer : { ...answer, status: "pending", stage: "making", resultUrl: null } });
      });

      await atTheRail(page);
      await slideTo(page, "Navy peacoat");
      await picks(page);
      await agree(page).click();
      await expect(making(page)).toBeVisible();
      await page.getByRole("link", { name: "Kids’ coats" }).click();
      await expect(page).toHaveURL(/\/small$/);
      await expect(making(page)).toHaveCount(0);

      if (way === "Back") await page.goBack();
      else await page.getByRole("link", { name: "Coats", exact: true }).click();
      await expect(inFront(page)).toHaveText("Navy peacoat");
      await expect(making(page)).toBeVisible();
      done = true;
      await expect(page.getByRole("img", { name: /\byou in Navy peacoat/ })).toBeVisible();
      expect(sent.filter((path) => path === "/api/closet/photo")).toHaveLength(1);
      expect(sent.filter((path) => path === "/api/closet/tryons")).toHaveLength(1);
    });
  }

  test("is not made twice when the page was loaded anew meanwhile", { tag: "@server" }, async ({ page }) => {
    const jobs = new Set<string>();
    page.on("response", async (answer) => {
      if (answer.request().method() === "POST" && new URL(answer.url()).pathname === "/api/closet/tryons") jobs.add(((await answer.json()) as { job: string }).job);
    });
    page.on("dialog", (dialog) => void dialog.accept());
    await atTheRail(page);
    for (const _ of ["the first time", "after a reload"]) {
      await slideTo(page, "Navy peacoat");
      await picks(page);
      await agree(page).click();
      await expect.poll(() => jobs.size).toBeGreaterThan(0);
      if (_ === "the first time") {
        await page.reload();
        await expect(page.locator("main[data-open]")).toBeVisible();
      }
    }
    await expect(page.getByRole("img", { name: /\byou in Navy peacoat/ })).toBeVisible();
    expect(jobs.size).toBe(1);
  });
});

test.describe("Back", () => {
  for (const other of ["Kids’ coats", "Volunteers"]) {
    test(`from ${other} finds the real closet again, with the screen that was open`, { tag: "@server" }, async ({ page, troubles }) => {
      await atTheRail(page);
      await slideTo(page, "Camel wool overcoat");
      await page.getByRole("button", { name: "See it on me" }).click();
      await expect(page).toHaveURL(/\/#photo$/);
      await expect(photoScreen(page)).toBeVisible();

      await page.getByRole("link", { name: other }).click();
      await expect(page).toHaveURL(other === "Volunteers" ? /\/counter$/ : /\/small$/);
      await expect(photoScreen(page)).toHaveCount(0);

      await page.goBack();
      await expect(page).toHaveURL(/\/#photo$/);
      await expect(photoScreen(page)).toBeVisible();
      await page.goBack();
      await expect(photoScreen(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/$/);
      await expect(inFront(page)).toHaveText("Camel wool overcoat");
      // The counter asks who is there. Nobody who may open it, and the browser writes that down.
      if (other === "Volunteers") expect(troubles.splice(0)).toEqual([expect.stringContaining("401")]);
    });
  }

  test("from the practice closet finds the real one again, where the way to it is", { tag: "@server" }, async ({ page }) => {
    await atTheRail(page);
    await slideTo(page, "Camel wool overcoat");
    await page.getByRole("link", { name: "How it works" }).click();
    await page.getByRole("link", { name: "Try it in the practice closet" }).click();
    await expect(page).toHaveURL(/\/practice\/?$/);
    await expect(page.getByText("Practice: AI person, 3D coat").first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/#how$/);
    await expect(page.getByRole("link", { name: "Try it in the practice closet" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(inFront(page)).toHaveText("Camel wool overcoat");
  });

  test("finds the coat again that was hung after the page had come", async ({ page, context }) => {
    await atTheRail(page, "/practice");
    const before = Number(await slider(page).getAttribute("max"));
    const counter = await context.newPage();
    await counter.goto("/practice/counter#hang");
    await counter.getByRole("button", { name: /Rust puffer jacket/ }).click();
    await counter.getByRole("button", { name: "Hang it up" }).click();
    await expect(counter.getByText(/^Rust puffer jacket is number \d+\.$/)).toBeVisible();
    await counter.close();
    await lookAgain(page);
    await expect(slider(page)).toHaveAttribute("max", String(before + 1));
    await slideTo(page, "Rust puffer jacket");
    await page.getByRole("link", { name: "Kids’ coats" }).click();
    await expect(page).toHaveURL(/\/practice\/small\/?$/);
    await page.goBack();
    // The page that comes back is the one from before that coat hung there.
    await expect(inFront(page)).toHaveText("Rust puffer jacket");
    await expect(slider(page)).toHaveAttribute("max", String(before + 1));
    // Its tag hangs there too. Nobody has been photographed in it yet, and the page says that.
    await expect(theTag(page)).toHaveAccessibleName(/^Tag number 31\./);
    await expect(page.getByText("Practice: no picture yet")).toBeVisible();
  });

  test("into a practice closet that was started again works at the first tap", async ({ page, troubles }) => {
    const onThem = (title: string) => page.getByRole("img", { name: `Practice picture: the AI-made person who stands in for you in ${title}` });
    await atTheRail(page, "/practice");
    await slideTo(page, "Camel wool overcoat");
    await page.getByRole("button", { name: "See it on me" }).click();
    await expect(onThem("Camel wool overcoat")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("link", { name: "Volunteers" }).click();
    await page.getByRole("link", { name: /^The volunteer/ }).click();
    await page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ }).click();
    await page.getByRole("button", { name: "Yes, remove them" }).click();
    await page.getByRole("button", { name: "Start the practice closet again" }).click();
    await expect(page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
    await page.goBack();
    await expect(page.locator("main[data-open]")).toBeVisible();

    // The server has forgotten the photo, and this page does not know that.
    await slideTo(page, "Navy peacoat");
    await page.getByRole("button", { name: "See it on me" }).click();
    await expect(onThem("Navy peacoat")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("main").getByRole("alert").filter({ hasText: /\w/ })).toHaveCount(0);
    // The server said once that it does not know the photo. The browser writes that down, and nobody else hears of it.
    expect(troubles.splice(0)).toEqual(noted(400));
  });

  test("closes what is open without asking the server for the page again", { tag: "@server" }, async ({ page }) => {
    await atTheRail(page, "/practice");
    await page.waitForLoadState("networkidle");
    const pages: string[] = [];
    // Not the ones behind its links, which Next fetches ahead.
    page.on("request", (request) => request.headers().rsc && new URL(request.url()).pathname === "/practice" && pages.push(request.url()));
    for (let i = 0; i < 3; i += 1) {
      await theTag(page).click();
      await expect(page.locator("main[data-view=tag]")).toBeVisible();
      await page.goBack();
      await expect(page.locator("main[data-view=rail]")).toBeVisible();
    }
    expect(pages).toEqual([]);
  });

  test("and forth as often as somebody likes, the rail is always drawn", async ({ page }) => {
    test.setTimeout(120_000);
    await atTheRail(page, "/practice");
    // A browser gives a page some sixteen drawing boards and then takes the oldest away, with a warning.
    for (let i = 0; i < 18; i += 1) {
      await page.getByRole("link", { name: "Kids’ coats" }).click();
      await expect(page).toHaveURL(/\/practice\/small\/?$/);
      await page.getByRole("link", { name: "Coats", exact: true }).click();
      await expect(page).toHaveURL(/\/practice\/?$/);
      await expect(page.locator("main[data-open]")).toBeVisible();
    }
    await expect(page.locator("main[data-flat]")).toHaveCount(0);
    await expect.poll(() => drawn(page)).toBe(true);
  });
});

test.describe("a coat that was theirs", () => {
  test("is given back on its half, and Back does not keep it again", { tag: "@server" }, async ({ page }) => {
    const kept: string[] = [];
    page.on("request", (request) => new URL(request.url()).pathname.endsWith("/take") && kept.push(request.url()));
    await atTheRail(page, "/practice");
    await slideTo(page, "Navy peacoat");
    await theTag(page).click();
    await page.getByRole("button", { name: "I’ll take it" }).click();
    await page.getByRole("link", { name: "Open my pickup page" }).click();
    // The rail has a button with the same words, and stays until the other page has come.
    await expect(page).toHaveURL(/\/practice\/t\//);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Kept for you until/);
    await page.getByRole("button", { name: "Change my mind" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Back on the rail.");

    await page.goBack();
    await expect(page).toHaveURL(/\/practice\/?#tag$/);
    await expect(page.getByRole("button", { name: "I’ll take it" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Kept for you/ })).toHaveCount(0);
    expect(kept).toHaveLength(1);
    const { coats } = (await (await page.request.get("/api/practice/rail")).json()) as ClosetResponse;
    expect(coats.filter(({ state }) => state !== "rail")).toEqual([]);
  });

  for (const way of ["the page was loaded anew", "they looked at the children’s coats"]) {
    test(`has gone home with them, and is still theirs after ${way}`, async ({ page, context }) => {
      await atTheRail(page, "/practice");
      // The one that is in front when nobody has been here yet.
      await expect(inFront(page)).toHaveText("Camel wool overcoat");
      const no = await oneCoat(page);
      await theTag(page).click();
      await page.getByRole("button", { name: "I’ll take it" }).click();
      await expect(page.getByRole("link", { name: "Open my pickup page" })).toBeVisible();
      await page.getByRole("button", { name: "Back to the rail" }).click();
      if (way.startsWith("the page")) await page.reload();
      else {
        await page.getByRole("link", { name: "Kids’ coats" }).click();
        await expect(page).toHaveURL(/\/practice\/small\/?$/);
        await page.getByRole("link", { name: "Coats", exact: true }).click();
      }
      await expect(page.locator("main[data-open]")).toBeVisible();
      await expect(page.getByText(/^Kept for you until /).first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Your tag" })).toBeVisible();

      const counter = await context.newPage();
      await counter.goto(`/practice/counter#over/${no}`);
      await counter.getByRole("button", { name: "They are taking it" }).click();
      await expect(counter.getByText(`Camel wool overcoat, number ${no}, has gone home.`)).toBeVisible();
      await counter.close();
      await lookAgain(page);
      const news = page.getByText(`Number ${no} has gone home with you.`);
      await expect(news).toBeVisible();
      await news.getByRole("link", { name: "See your half of its tag" }).click();
      await expect(page).toHaveURL(/\/practice\/t\//);
    });
  }

  test("has gone home with them, and the way to their half is still there", async ({ page, context }) => {
    await atTheRail(page, "/practice");
    await slideTo(page, "Navy peacoat");
    const no = await oneCoat(page);
    await theTag(page).click();
    await page.getByRole("button", { name: "I’ll take it" }).click();
    await expect(page.getByRole("link", { name: "Open my pickup page" })).toBeVisible();

    const counter = await context.newPage();
    await counter.goto(`/practice/counter#over/${no}`);
    await counter.getByRole("button", { name: "They are taking it" }).click();
    await expect(counter.getByText(`Navy peacoat, number ${no}, has gone home.`)).toBeVisible();
    await counter.close();

    await lookAgain(page);
    const news = page.getByText(`Number ${no} has gone home with you.`);
    await expect(news).toBeVisible();
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    await keepsThePlace(page);
    await news.getByRole("link", { name: "See your half of its tag" }).click();
    await expect(page).toHaveURL(/\/practice\/t\//);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});

test.describe("the keyboard’s place", () => {
  test.skip(({ isMobile }) => isMobile, "a phone has no keyboard");

  test("is never lost while screens come and go", { tag: "@server" }, async ({ page, troubles }) => {
    await test.step("a tag that was open when the page was loaded", async () => {
      await atTheRail(page, "/practice#tag");
      await page.getByRole("button", { name: "Back to the rail" }).press("Enter");
      await expect(page.locator("main[data-view=rail]")).toBeVisible();
      await expect(inFront(page)).toBeFocused();
    });

    await test.step("a button that belongs to the coat before", async () => {
      await slideTo(page, "Navy peacoat");
      await page.getByRole("button", { name: "See it on me" }).press("Enter");
      await page.getByRole("button", { name: "Show the volunteer" }).focus();
      await page.keyboard.press("ArrowLeft");
      await expect(page.getByRole("button", { name: "Show the volunteer" })).toHaveCount(0);
      await page.waitForTimeout(200);
      await keepsThePlace(page);
    });

    await atTheRail(page);
    await slideTo(page, "Camel wool overcoat");
    const start = page.getByRole("button", { name: "See it on me" });
    await test.step("the photo screen, twice", async () => {
      await start.press("Enter");
      await page.locator("input[type=file]").setInputFiles(SOMEBODY);
      await expect(page.getByRole("button", { name: "Use this one" })).toBeEnabled();
      await page.getByRole("button", { name: "Use this one" }).press("Enter");
      await expect(statement(page)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(start).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(statement(page)).toBeFocused();
      await page.waitForTimeout(200);
      await expect(statement(page)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(start).toBeFocused();
    });

    await test.step("a removal that has to be sent again", async () => {
      await start.press("Enter");
      await agree(page).press("Enter");
      await expect(page.getByRole("img", { name: /\byou in / })).toBeVisible();
      await page.route("**/api/closet/clear", (route) => route.abort());
      await page.getByRole("button", { name: "Remove my photo" }).press("Enter");
      await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
      await keepsThePlace(page);
      troubles.splice(0);
      await page.unroute("**/api/closet/clear");
      await page.getByRole("button", { name: "Try again" }).press("Enter");
      await expect(page.getByRole("main").getByText(/^Gone from this page and from this server\./)).toBeVisible();
      await page.waitForTimeout(200);
      await keepsThePlace(page);
    });
  });

  test("goes on to the photo when the access code was right", { tag: "@server" }, async ({ page }) => {
    let locked = true;
    await page.route("**/api/closet/rail", async (route) => {
      const response = await route.fetch();
      const closet = await response.json();
      await route.fulfill({ response, json: { ...closet, tryOn: { ...closet.tryOn, locked } } });
    });
    await page.route("**/api/judge", (route) => ((locked = false), route.fulfill({ json: { unlocked: true } })));
    const look = page.waitForResponse("**/api/closet/rail");
    await atTheRail(page);
    await look;
    await slideTo(page, "Camel wool overcoat");
    await page.getByRole("button", { name: "See it on me" }).press("Enter");
    await page.getByLabel("Access code").fill("a-code");
    await page.keyboard.press("Enter");
    await expect(page.locator("input[type=file]")).toBeAttached();
    await page.waitForTimeout(200);
    await keepsThePlace(page);
    expect(await page.evaluate(() => document.activeElement!.closest("[data-for=photo]") !== null)).toBe(true);
  });
});

test("on a phone, nobody says that the visitor’s own photo was made by something", { tag: "@server" }, async ({ page, isMobile }) => {
  const line = photoScreen(page).getByText(/^Simulation: |^AI-generated by Clothsy/);
  await atTheRail(page);
  await slideTo(page, "Camel wool overcoat");
  await page.getByRole("button", { name: "See it on me" }).click();
  await page.locator("input[type=file]").setInputFiles(SOMEBODY);
  await expect(page.getByRole("img", { name: "The photo you picked" })).toBeVisible();
  // Next to a wide window's photo screen the volunteer's picture is still there, and so is what it is.
  await expect(line.filter({ visible: true })).toHaveCount(isMobile ? 0 : 1);
  await page.getByRole("button", { name: "Use this one" }).click();
  await expect(statement(page)).toBeVisible();
  await expect(line.filter({ visible: true })).toHaveCount(isMobile ? 0 : 1);
});
