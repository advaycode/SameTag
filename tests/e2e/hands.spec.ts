import { CALM, SOMEBODY, atTheRail, expect, inFront, openTheCounter, slideTo, statement, test, type Locator, type Page } from "./help";

/** Hands as they are: they press everything twice, and a finger is 44 pixels wide. */

/** Two presses on the same spot. What the first one brings may lie right under the second. */
async function twice(page: Page, button: Locator, gap = 150): Promise<void> {
  // Until it can really be pressed.
  await button.click({ trial: true });
  const { x, y, width, height } = (await button.boundingBox())!;
  const at = [x + width / 2, y + height / 2] as const;
  // Not what the page says: a laptop with a touch screen says so too.
  const touches = test.info().project.use.hasTouch === true;
  for (const clickCount of [1, 2]) {
    if (touches) await page.touchscreen.tap(...at);
    else {
      await page.mouse.move(...at);
      await page.mouse.down({ clickCount });
      await page.mouse.up({ clickCount });
    }
    if (clickCount === 1) await page.waitForTimeout(gap);
  }
}

test.describe("a double press does once what it says, and nothing else:", () => {
  test.use(CALM);
  // On a busy computer more than half a second can pass between the two. Then they are two presses, and nothing is said about a double one.
  test.describe.configure({ retries: 2 });

  test("See it on me", async ({ page }) => {
    await atTheRail(page, "/practice");
    await twice(page, page.getByRole("button", { name: "See it on me" }));
    // "Take it" moves to where that button was.
    await expect(page.getByText("Practice: an AI-made stand-in for you.").first()).toBeVisible();
    await expect(page).toHaveURL(/\/practice\/?$/);
    await expect(page.getByRole("button", { name: "Remove my picture" })).toBeVisible();
  });

  test("Take it, and then the coat", async ({ page, isMobile }) => {
    // Held sideways, "I’ll take it" comes up where that button was.
    for (const size of isMobile ? [{ width: 390, height: 844 }, { width: 844, height: 390 }] : [{ width: 1440, height: 900 }, { width: 1366, height: 650 }]) {
      await page.setViewportSize(size);
      await atTheRail(page, "/practice");
      const taken = page.waitForRequest((request) => request.url().endsWith("/take"), { timeout: 1500 }).then(() => "taken", () => "not taken");
      await twice(page, page.getByRole("button", { name: "Take it", exact: true }));
      const tag = page.locator("[data-for=tag]");
      await expect(tag.getByRole("button", { name: "I’ll take it" })).toBeVisible();
      expect(await taken, `${size.width}x${size.height}`).toBe("not taken");
    }

    await twice(page, page.getByRole("button", { name: "I’ll take it" }));
    const kept = page.getByText(/^Kept for you until/).first();
    await expect(kept).toBeVisible();
    await page.waitForTimeout(700);
    await expect(kept).toBeVisible();

    // The half opens, and is not given back by the same hand.
    await twice(page, page.getByRole("link", { name: "Open my pickup page" }));
    await expect(page).toHaveURL(/\/practice\/t\//);
    await expect(page.getByRole("button", { name: "Change my mind" })).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.getByText(/^Kept for you until/).first()).toBeVisible();
  });

  test("Use this one", { tag: "@server" }, async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(new URL(request.url()).pathname));
    await atTheRail(page);
    await slideTo(page, "Camel wool overcoat");
    await twice(page, page.getByRole("button", { name: "See it on me" }));
    await expect(page.getByRole("heading", { name: "A photo of you, standing" })).toBeVisible();
    await page.locator("input[type=file]").setInputFiles(SOMEBODY);
    await twice(page, page.getByRole("button", { name: "Use this one" }));
    await expect(statement(page)).toBeVisible();
    await page.waitForTimeout(700);
    // Still there, unanswered.
    await expect(statement(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "I am 18 or older and I agree" })).toBeVisible();
    expect(sent).toEqual([]);
  });

  test("Kids’ coats, and back", async ({ page }) => {
    await atTheRail(page, "/practice");
    const coat = await inFront(page).textContent();
    await twice(page, page.getByRole("link", { name: "Kids’ coats" }));
    await expect(page).toHaveURL(/\/practice\/small\/?$/);
    await expect(page.getByRole("heading", { name: "Kids’ coats are free, always." })).toBeVisible();
    await page.goBack();
    await expect(inFront(page)).toHaveText(coat!);
  });

  test("back from the tag, on a page that was opened with it", async ({ page }) => {
    await page.goto("/practice/small");
    await page.goto("/practice#tag");
    await twice(page, page.getByRole("button", { name: "Back to the rail" }));
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page).toHaveURL(/\/practice\/?$/);
  });

  test("back from a tag that was opened here", async ({ page }) => {
    await page.goto("/practice/small");
    await atTheRail(page, "/practice");
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await twice(page, page.getByRole("button", { name: "Back to the rail" }), 60);
    await expect(page.locator("main[data-view=rail]")).toBeVisible();
    await page.waitForTimeout(700);
    // One step back, not two.
    await expect(page).toHaveURL(/\/practice\/?$/);
  });

  test("Make the pictures, in the counter’s menu", { tag: "@server" }, async ({ page }) => {
    const orders: string[] = [];
    page.on("request", (request) => request.method() === "POST" && orders.push(request.postData() ?? ""));
    await page.goto("/practice/counter");
    await twice(page, page.getByRole("link", { name: "Make the pictures" }));
    await expect(page).toHaveURL(/#dress$/);
    await page.waitForTimeout(700);
    expect(orders).toEqual([]);
  });

  test("the last word of a task at the counter, and the way back from it", { tag: "@server" }, async ({ page }) => {
    const pressed: string[] = [];
    page.on("request", (request) => request.method() === "POST" && pressed.push(request.postData() ?? ""));
    /** What it says after one press is what it still says after the second, and it was sent once. */
    const once = async (name: string, then: () => Promise<void>) => {
      pressed.length = 0;
      await twice(page, page.getByRole("button", { name, exact: true }));
      await then();
      await page.waitForTimeout(700);
      await then();
      expect(pressed, name).toHaveLength(1);
    };

    // "Start the practice closet again" comes up where that button was, and at the real counter the volunteer's signature.
    await page.goto("/practice/counter#volunteer");
    await page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ }).click();
    await once("Yes, remove them", () => expect(page.getByText(/^The volunteer and their pictures are gone, /)).toBeVisible());

    await page.goto("/practice/counter#collect");
    await page.getByRole("group", { name: "Or off the rail for kids" }).getByRole("button", { name: /Yellow raincoat/ }).click();
    await once("It fits", () => expect(page.getByText("It fits. It went home.")).toBeVisible());

    await page.goto("/practice/counter#off");
    await page.getByRole("button", { name: /Olive parka/ }).click();
    // The list again, and no other coat of it picked.
    await once("Take it off", async () => {
      await expect(page.getByRole("group", { name: "Coats", exact: true }).getByRole("button").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Take it off" })).toHaveCount(0);
    });

    await page.goto("/practice/counter#over");
    // The last screen had such a link too, further up or down.
    await expect(page.getByRole("heading", { name: "Someone is taking a coat" })).toBeVisible();
    await twice(page, page.getByRole("link", { name: "Back to the counter" }));
    await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
    await expect(page).toHaveURL(/\/practice\/counter\/?#?$/);
  });

  test("Keep the size off the tags", async ({ page }) => {
    await page.goto("/practice/small");
    await page.getByLabel("Sleeve").fill("80");
    await page.getByLabel("Width").fill("60");
    await page.getByRole("button", { name: "Yes, put the size on a tag" }).click();
    await expect(page.getByRole("heading", { name: "We will look for this one." })).toBeVisible();
    // The button that takes it back comes up in the same place.
    await twice(page, page.getByRole("button", { name: "Keep the size off the tags" }));
    const between = page.getByText(/ It is on no tag\. Only the volunteers see it\.$/);
    await expect(between).toBeVisible();
    await page.waitForTimeout(700);
    await expect(between).toBeVisible();
  });

  test("everything on a hook that asks back", async ({ page }) => {
    await page.goto("/practice/pool");
    await page.getByRole("radio", { name: "star" }).check({ force: true });
    await page.getByRole("textbox", { name: /^Sleeve/ }).fill("80");
    await page.getByRole("textbox", { name: /^Width/ }).fill("60");
    await page.getByRole("radio", { name: "None" }).check({ force: true });
    await page.getByRole("checkbox", { name: /^Ask for this sleeve length on a grown-up’s tag/ }).check();
    await twice(page, page.getByRole("button", { name: "Put up the hook" }));
    await expect(page.getByRole("heading", { name: "We are looking for the star’s coat." })).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(1);
    for (const [name, yes, no] of [
      ["Take this hook down", "Yes, take it down", "No, keep it"],
      ["Make a new one", "Yes, the old one stops working", "No, keep this one"],
    ] as const) {
      const before = page.url();
      await twice(page, page.getByRole("button", { name }));
      await page.waitForTimeout(700);
      await expect(page.getByRole("button", { name: yes })).toBeVisible();
      expect(page.url()).toBe(before);
      await page.getByRole("button", { name: no }).click();
    }
    await twice(page, page.getByRole("button", { name: "Keep the size off the tags" }));
    await page.waitForTimeout(700);
    await expect(page.getByText(/^It is on no tag\./)).toBeVisible();
  });

  test("Pass them down, and the coats have a moment to get there", async ({ page }) => {
    await page.goto("/practice/pool");
    await twice(page, page.getByRole("button", { name: "Pass them down" }));
    await page.waitForTimeout(700);
    await expect(page.getByRole("button", { name: "Let them grow" })).toBeVisible();
  });

  test("what opens or changes where it stands", async ({ page }) => {
    await page.goto("/practice/small");
    await twice(page, page.getByRole("button", { name: "Use inches" }));
    await page.waitForTimeout(700);
    await expect(page.getByRole("button", { name: "Use centimeters" })).toBeVisible();

    await page.goto("/practice/counter#sizes");
    await twice(page, page.getByRole("button", { name: "Filled another way" }).first());
    await page.waitForTimeout(700);
    await expect(page.getByRole("button", { name: "Yes, it is filled" })).toBeVisible();

    await atTheRail(page, "/practice");
    await page.getByRole("button", { name: "Take it", exact: true }).click();
    await twice(page, page.locator("[data-for=tag]").getByRole("button", { name: "How was this picture made?" }));
    await page.waitForTimeout(700);
    await expect(page.getByRole("button", { name: "Turn the tag round again" })).toBeVisible();
  });
});

test("everything that can be pressed is as tall as a finger", { tag: "@server" }, async ({ page, troubles }) => {
  const low = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("a, button, summary, select, label:has([type=radio]), input:not([type=file], [type=range], [type=checkbox], [type=radio])")]
        .filter((it) => it.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !it.closest("[inert]"))
        .map((it) => ({ says: (it.getAttribute("aria-label") ?? it.textContent ?? "").trim().slice(0, 40), height: Math.round(it.getBoundingClientRect().height) }))
        .filter(({ height }) => height > 0 && height < 44),
    );
  for (const at of ["/", "/practice", "/practice/small", "/practice/pool", "/pool", "/practice/counter", "/practice/counter#sizes", "/practice/counter#dress", "/practice/counter#small", "/practice/counter#old"]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.waitForTimeout(300);
    expect(await low(), at).toEqual([]);
  }
  await openTheCounter(page);
  expect(await low(), "/counter").toEqual([]);
  // The counter asks for its code with a refusal, which the browser writes down.
  expect(troubles.splice(0).filter((one) => !one.includes("401"))).toEqual([]);
});
