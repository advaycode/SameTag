import { atTheRail, expect, inFront, test, type Page } from "./help";

/**
 * Playwright hides scrollbars. On Windows they are there, and take their room
 * from the page as soon as it has more words than the window is high.
 */
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] }, viewport: { width: 1280, height: 585 } });
test.skip(({ isMobile }) => isMobile, "A phone draws them over the page.");

const bar = (page: Page) => page.evaluate(() => window.innerWidth - document.documentElement.clientWidth);
const wall = (page: Page) => page.locator("main[data-open] > div").first().evaluate((set) => set.clientWidth);

/** The page gets longer or shorter, as it does with other words. */
const longer = (page: Page, on: boolean) => page.evaluate((more) => void (document.body.style.paddingBottom = more ? "50vh" : ""), on);

test("a scrollbar that comes and goes stops nothing that is on its way", async ({ page }) => {
  await atTheRail(page, "/practice");
  expect(await bar(page)).toBe(0);
  const width = await wall(page);
  const names = [await inFront(page).textContent()];
  for (const on of [true, false]) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    await longer(page, on);
    await expect.poll(() => bar(page)).toBe(on ? 15 : 0);
    expect(await wall(page)).toBe(width);
    await expect(inFront(page)).not.toHaveText(names.at(-1)!);
    names.push(await inFront(page).textContent());
  }
  expect(new Set(names).size).toBe(3);
});

test("their own picture leaves the wall, whatever the window does in that moment", async ({ page }) => {
  await atTheRail(page, "/practice");
  await page.getByRole("button", { name: "See it on me" }).click();
  const me = page.getByRole("img", { name: /stands in for you in / });
  await expect(me).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Remove my picture" }).click();
  await page.waitForTimeout(150);
  await page.setViewportSize({ width: 1266, height: 585 });
  await expect(me).toHaveCount(0);
});

for (const [width, height] of [[1280, 585], [1280, 720], [1366, 633], [1536, 695]] as const) {
  test(`in a window of ${width} by ${height} nobody has to scroll for a button`, async ({ page, shoot }) => {
    await page.setViewportSize({ width, height });
    await atTheRail(page, "/practice");
    const fits = async (when: string) => expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), when).toBeLessThanOrEqual(0);
    await fits("before");
    await page.getByRole("button", { name: "See it on me" }).click();
    await expect(page.locator("[data-clock]")).toBeVisible();
    await fits("while it is being made");
    await expect(page.getByRole("button", { name: "Remove my picture" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Show the volunteer" })).toBeVisible({ timeout: 20_000 });
    await fits("with their own picture");
    await shoot(`low-${width}x${height}`);
  });
}
