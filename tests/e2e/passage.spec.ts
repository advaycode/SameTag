import { CALM, atTheRail, expect, test, type Page } from "./help";

/** "Kids’ coats" goes through the hole in the tag. Whatever happens on the way, it gets there. */

const canvas = (page: Page) => page.locator("body > canvas");
const child = (page: Page) => page.getByRole("link", { name: "Kids’ coats" });
const heading = (page: Page) => page.getByRole("heading", { name: "Kids’ coats are free, always." });

test("the way to the children’s coats leads through the hole, and leaves nothing behind", async ({ page }) => {
  // It is made ready while nobody is in a hurry. Until then the link is just a link.
  await expect(async () => {
    await atTheRail(page, "/practice");
    await page.waitForTimeout(1500);
    await child(page).click();
    await expect(canvas(page)).toHaveCount(1, { timeout: 500 });
  }).toPass({ timeout: 45_000 });
  await expect(page).toHaveURL(/\/practice\/small\/?$/);
  await expect(heading(page)).toBeVisible();
  await expect(canvas(page)).toHaveCount(0, { timeout: 20_000 });
  expect(await page.locator("main").evaluate((main) => main.style.transform)).toBe("");

  await page.goBack();
  await expect(page.locator("main[data-open]")).toBeVisible();
  await expect(child(page)).toBeVisible();
});

test.describe("for those who want nothing to move", () => {
  test.use(CALM);

  test("the same link simply opens the page", async ({ page }) => {
    await atTheRail(page, "/practice");
    await child(page).click();
    await expect(heading(page)).toBeVisible();
    await expect(canvas(page)).toHaveCount(0);
  });
});
