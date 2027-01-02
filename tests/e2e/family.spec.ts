import { PICKUP } from "../../playwright.config";
import { CALM, atTheRail, expect, keepsThePlace, onTheFloor, openTheCounter, slider, somebody, test, type Page } from "./help";

/** A child's coat, from "we don't have it" to "a coat is here for you". */

test.use(CALM);

test("a size nobody has is looked for without a name, and the family is told when it comes", { tag: "@server" }, async ({ page, browser, shoot }, info) => {
  // The phone and the desktop look for different sizes, so neither is given the other's coat.
  const [sleeve, width, small] = info.project.name === "phone" ? ["48", "35", "50"] : ["66", "44", "69"];

  await page.goto("/small");
  await expect(page.getByRole("heading", { name: "Kids’ coats are free, always." })).toBeVisible();
  await page.getByLabel("Sleeve").fill(sleeve!);
  await page.getByLabel("Width").fill(width!);
  await expect(page.getByRole("heading", { name: "Not today. Shall we look for it?" })).toBeVisible();
  // Nobody is asked who it is for.
  await expect(page.getByRole("textbox")).toHaveCount(2);
  await shoot("small-none", { whole: true });
  await page.getByRole("button", { name: "Yes, put the size on a tag" }).click();
  await expect(page.getByRole("heading", { name: "We will look for this one." })).toBeVisible();
  // Nobody can call them, so the page says how they hear of it.
  await expect(page.getByText("Open this page again to see if it has come.")).toBeVisible();
  const code = (await page.locator("strong").first().textContent())!;
  expect(code).toMatch(/^[A-Z]{3}-\d{3}$/);
  await shoot("small-looking", { whole: true });

  await somebody(browser, async (staff) => {
    await openTheCounter(staff);
    await staff.getByRole("link", { name: /^Sizes we are looking for/ }).click();
    const size = staff.getByRole("listitem").filter({ hasText: code });
    await size.getByRole("button", { name: "Put it on the list" }).click();
    await expect(size.getByRole("button", { name: "Put it on the list" })).toBeHidden();

    await staff.goto("/counter#small");
    await staff.reload();
    await staff.getByLabel("What is it?").fill("Red parka");
    await staff.getByLabel(/^Sleeve/).fill(small!);
    await staff.getByLabel(/^Width/).fill(String(Number(width) + 3));
    await staff.locator("input[type=file]").setInputFiles(await onTheFloor("navy-peacoat"));
    await shoot("counter-small", { page: staff, whole: true });
    await staff.getByRole("button", { name: "Take it in" }).click();
    await expect(staff.getByText("It fits someone who asked.")).toBeVisible();
    await expect(staff.getByText(`Pin a note with ${code} to it, and keep it behind the counter.`)).toBeVisible();
    await shoot("counter-small-in", { page: staff, whole: true });
  });

  await page.reload();
  await expect(page.getByRole("heading", { name: "A coat is here for you." })).toBeVisible();
  await expect(page.getByText(code)).toBeVisible();
  // Where and when to come is all there to read, however long it is.
  const place = (await page.getByText(PICKUP).boundingBox())!;
  expect(place.x + place.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await shoot("small-ready", { whole: true });

  await somebody(browser, async (staff) => {
    await openTheCounter(staff);
    await staff.goto(`/counter#collect/${code}`);
    await staff.getByRole("button", { name: "It fits" }).click();
    await expect(staff.getByText("It fits. It went home.")).toBeVisible();
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "This one is taken care of." })).toBeVisible();
});

test("a private link that is over says so, and shows nothing", { tag: "@server" }, async ({ page, troubles }) => {
  await page.goto("/small#k=nothing-is-under-this-key-0000000");
  await expect(page.getByRole("heading", { name: "Nothing is waiting under this link." })).toBeVisible();
  // The browser writes down every 404. This one is the right answer.
  expect(troubles.splice(0)).toEqual([expect.stringContaining("404")]);
  await page.goto("/t/nothing-is-under-this-key-0000000");
  await expect(page.getByRole("heading", { name: "Nothing is being kept under this link." })).toBeVisible();
});

test("Back finds the private page again, with the words to say at the counter", async ({ page, shoot }) => {
  await page.goto("/practice/small");
  await page.getByLabel("Sleeve").fill("58");
  await page.getByLabel("Width").fill("44");
  await page.getByRole("button", { name: /^Keep the .* for us$/ }).first().press("Enter");
  const here = page.getByRole("heading", { name: "A coat is here for you." });
  await expect(here).toBeVisible();
  await keepsThePlace(page);
  const code = (await page.locator("strong").first().textContent())!;
  expect(code).toMatch(/^[A-Z]{3}-\d{3}$/);
  await expect(page.getByText("Save this page. In this demo its link opens only in this browser.")).toBeVisible();
  await shoot("small-private", { whole: true });
  // Without https a browser lets no page copy anything. A button that does nothing would be worse than none.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }));
  await page.getByRole("button", { name: "Copy this page’s link" }).click();
  await expect(page.getByRole("button", { name: "Copy it from the address bar" })).toBeVisible();

  for (const way of ["SameTag", "Coats"]) {
    await page.getByRole("link", { name: way, exact: true }).click();
    await expect(page).toHaveURL(/\/practice\/?$/);
    await expect(page.getByRole("slider", { name: "Coats on the rail" })).toBeVisible();
    await page.goBack();
    await expect(here).toBeVisible();
    await expect(page.getByText(code)).toBeVisible();
  }

  // Every answer takes the button it was given with away, and never the keyboard's place.
  await page.getByRole("button", { name: "We don’t need it anymore" }).press("Enter");
  await keepsThePlace(page);
  await page.getByRole("button", { name: "Yes, put it back" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Taken down. Nothing about it is left here." })).toBeVisible();
  await keepsThePlace(page);
});

test("a coat that is a little too small says by how much, and can be kept all the same", async ({ page, shoot }) => {
  await page.goto("/practice/small");
  const rail = page.getByRole("list", { name: "Children’s coats" }).getByRole("listitem");
  await page.getByLabel("Sleeve").fill("62");
  await page.getByLabel("Width").fill("42");
  await expect(page.getByRole("heading", { name: "Not today. Shall we look for it?" })).toBeVisible();
  await expect(page.getByText("2 coats are a little too small. You can still keep one.")).toBeVisible();
  // They hang first, and the one that is much too small has no button.
  await expect(rail.nth(0)).toContainText("1 cm too short");
  await expect(rail.nth(1)).toContainText("1 cm too short");
  await expect(rail.nth(2)).toContainText("3 cm too short");
  await expect(rail.getByRole("button")).toHaveText(["Keep it anyway", "Keep it anyway"]);
  await shoot("small-near", { whole: true });
  // Nobody is talked into one of them where something fits, or where all of them are far too small.
  for (const [sleeve, width] of [["58", "44"], ["80", "60"]] as const) {
    await page.getByLabel("Sleeve").fill(sleeve);
    await page.getByLabel("Width").fill(width);
    await expect(page.getByRole("button", { name: /anyway$/ })).toHaveCount(0);
    await expect(page.getByText(/You can still keep/)).toHaveCount(0);
  }

  await page.getByLabel("Sleeve").fill("62");
  await page.getByLabel("Width").fill("42");
  await page.getByRole("button", { name: "Keep the Yellow raincoat anyway" }).click();
  await expect(page.getByRole("heading", { name: "A coat is here for you." })).toBeVisible();
  await expect(page.getByRole("img", { name: "Yellow raincoat" })).toBeVisible();
});

/** Two lengths that a few of the practice coats fit. */
async function fits(page: Page): Promise<void> {
  await page.getByLabel("Sleeve").fill("58");
  await page.getByLabel("Width").fill("44");
}

test("the coats are one step on from their page, and Back takes every step once", async ({ page }) => {
  await page.goto("/practice/small");
  await fits(page);
  await page.getByRole("button", { name: /^Keep the .* for us$/ }).first().click();
  const theirs = page.getByRole("heading", { name: "A coat is here for you." });
  const rail = page.getByRole("heading", { name: "Kids’ coats are free, always." });
  await expect(theirs).toBeVisible();
  await page.getByRole("button", { name: "See the coats" }).press("Enter");
  await expect(rail).toBeVisible();
  await expect(page).toHaveURL(/\/practice\/small\/?$/);
  await keepsThePlace(page);
  await page.getByRole("link", { name: "Coats", exact: true }).click();
  await expect(slider(page)).toBeVisible();
  await page.goBack();
  await expect(rail).toBeVisible();
  await page.goBack();
  await expect(theirs).toBeVisible();
});

test("an answer that comes after they went back still leads to what is kept for them", { tag: "@server" }, async ({ page }) => {
  await atTheRail(page, "/practice");
  await page.getByRole("link", { name: "Kids’ coats" }).click();
  await expect(page).toHaveURL(/\/practice\/small\/?$/);
  await fits(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/practice/small/ask", async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest("**/api/practice/small/ask");
  await page.getByRole("button", { name: /^Keep the .* for us$/ }).first().click();
  await asked;
  await page.goBack();
  await expect(slider(page)).toBeVisible();
  answer();
  // Its link is the only way to that coat, so they get it wherever they are.
  await expect(page.getByRole("heading", { name: "A coat is here for you." })).toBeVisible();
  await expect(page).toHaveURL(/\/practice\/small\/?#k=/);
});

for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [390, 664], [360, 640]] as const) {
  test(`at ${width} by ${height} both sizes and both answers are on the first screen`, async ({ page, isMobile, shoot }) => {
    test.skip(isMobile !== width < 500, "the other kind of screen");
    await page.setViewportSize({ width, height });
    await page.goto("/practice/small");
    const all = async (when: string, names: readonly string[]) => {
      for (const one of [page.getByLabel("Sleeve"), page.getByLabel("Width"), ...names.map((name) => page.getByRole("button", { name }))]) await expect(one, when).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY), when).toBe(0);
    };
    await all("before", ["Use inches"]);
    await page.getByLabel("Sleeve").fill("80");
    await page.getByLabel("Width").fill("60");
    await all("when nothing fits", ["Use inches", "Yes, put the size on a tag", "Yes, but not on a tag"]);
    await shoot(`small-none-${width}x${height}`);
    // What fits brings a button under every coat. None of them may lie on the next one.
    await fits(page);
    await expect(page.getByRole("button", { name: /^Keep the .* for us$/ })).not.toHaveCount(0);
    const over = await page.getByRole("button", { name: /^Keep the .* for us$/ }).evaluateAll((buttons) => {
      const boxes = buttons.map((button) => button.getBoundingClientRect()).sort((a, b) => a.left - b.left);
      return boxes.slice(1).filter((box, i) => box.left < boxes[i]!.right + 8).length;
    });
    expect(over, "buttons that touch the next one").toBe(0);
    await shoot(`small-fits-${width}x${height}`);
  });
}

test("six coats share the screen of a laptop, and of a longer rail there is something to hold", { tag: "@server" }, async ({ page, isMobile, shoot }) => {
  test.skip(isMobile, "A finger pushes them along.");
  let times = 2;
  await page.route("**/api/practice/small", async (route) => {
    const answer = await route.fetch();
    const closet = (await answer.json()) as { coats: { id: string }[] };
    closet.coats = Array.from({ length: times }, (_, i) => closet.coats.map((coat) => ({ ...coat, id: `${coat.id}-${i}` }))).flat();
    await route.fulfill({ response: answer, json: closet });
  });
  const coats = page.getByRole("list", { name: "Children’s coats" });
  await page.goto("/practice/small");
  await expect(coats.getByRole("listitem")).toHaveCount(6);
  for (const [width, height] of [[1180, 820], [1280, 720], [1366, 768], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect(coats.getByRole("listitem").last(), `${width} by ${height}`).toBeInViewport({ ratio: 1 });
    await shoot(`small-six-${width}x${height}`);
  }
  await fits(page);
  await expect(page.getByRole("button", { name: /^Keep the .* for us$/ })).toHaveCount(6);
  await shoot("small-six-fit");

  times = 5;
  await page.reload();
  await expect(coats.getByRole("listitem")).toHaveCount(15);
  expect(await coats.evaluate((rail) => [rail.scrollWidth > rail.clientWidth, getComputedStyle(rail).scrollbarWidth])).toEqual([true, "thin"]);
});

test("three coats hang whole beside each other on every tablet held upright", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone they are pushed to the side");
  for (const width of [768, 810, 834, 912, 1024]) {
    await page.setViewportSize({ width, height: Math.round(width * 1.4) });
    await page.goto("/practice/small");
    const coats = page.getByRole("listitem").filter({ has: page.locator("img") });
    await expect(coats).toHaveCount(3);
    const { x, width: wide } = (await coats.last().locator("img").first().boundingBox())!;
    expect(x + wide, `${width} pixels wide`).toBeLessThanOrEqual(width);
  }
});

test("the mittens of long arms do not hang into the words below", async ({ page, shoot }) => {
  await page.goto("/practice/small");
  await page.getByLabel("Sleeve").fill("105");
  await page.getByLabel("Width").fill("44");
  await expect(page.getByRole("heading", { name: "Not today. Shall we look for it?" })).toBeVisible();
  await shoot("small-long-arms", { whole: true });
  const into = await page.getByRole("list", { name: "Children’s coats" }).getByRole("listitem").evaluateAll((coats) =>
    coats.map((coat) => {
      const words = coat.querySelector("p")!.getBoundingClientRect().top;
      const mittens = [...coat.querySelectorAll('img[src*="mitten"]')].map((one) => one.getBoundingClientRect().bottom);
      return Math.max(...mittens) - words;
    }),
  );
  expect(into.length).toBeGreaterThan(2);
  for (const by of into) expect(by).toBeLessThanOrEqual(1);
});
