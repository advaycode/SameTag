import { CALM, atTheRail, expect, inFront, onTheFloor, placed, slideTo, test, type Page } from "../e2e/help";

/** What only the copy without a server has to do: be the server too, in every tab, and send nothing anywhere. */

test.use(CALM);

const FOLDER = placed("/").slice(0, -1);
const PAGES = ["/", "/practice", "/practice/small", "/practice/counter", "/practice/t/nothing-is-under-this-key-0000000"];

/** Everything a page asks for, apart from its own files. Before it fetches a page it asks whether that is there, with HEAD. */
function watch(page: Page, others: string[]): void {
  page.on("request", (request) => {
    const { protocol, origin, pathname } = new URL(request.url());
    if (protocol === "blob:" || protocol === "data:") return;
    if (origin !== new URL(page.url()).origin || !pathname.startsWith(`${FOLDER}/`) || pathname.includes("/api/") || !["GET", "HEAD"].includes(request.method())) others.push(`${request.method()} ${request.url()}`);
  });
  page.on("response", (response) => response.status() >= 400 && others.push(`${response.status()} ${response.url()}`));
}

test("every page is there, asks nobody else for anything, and says what it is", async ({ page }) => {
  const others: string[] = [];
  await page.goto("/");
  watch(page, others);
  for (const one of PAGES) {
    await page.goto(one);
    await expect(page.getByText(/practice/i).first(), one).toBeVisible();
    // What a click will need is fetched ahead of it.
    await page.waitForLoadState("networkidle");
  }
  expect(others).toEqual([]);
});

test("an address that leads nowhere says so, and knows the way back", async ({ page, troubles }) => {
  const answer = await page.goto("/coats");
  expect(answer!.status()).toBe(404);
  await page.getByRole("link", { name: "Back to the coats" }).click();
  await expect(inFront(page)).toBeVisible();
  expect(troubles.splice(0).filter((one) => !one.includes("404"))).toEqual([]);
});

test("a photo of a coat is cut out in the page, hangs on the rail, and is still there after a reload", async ({ page, shoot }) => {
  const others: string[] = [];
  await page.goto("/practice/counter#hang");
  watch(page, others);
  await page.locator("input[type=file]").setInputFiles(await onTheFloor("navy-peacoat"));
  await page.getByLabel("What is it?").fill("Coat of a test");
  for (const [box, text] of [[/^Sleeve/, "88"], [/^Width/, "58"], [/^Back/, "100"]] as const) await page.getByLabel(box).fill(text);
  await page.getByRole("button", { name: "Hang it up" }).click();
  await expect(page.getByText(/^Coat of a test is number \d+\.$/)).toBeVisible({ timeout: 30_000 });
  // It was told from the floor, so it hangs there as itself.
  await expect(page.getByText(/^We couldn’t tell the coat from the floor/)).toHaveCount(0);
  await shoot("site-hung", { whole: true });
  await atTheRail(page, "/practice");
  await slideTo(page, "Coat of a test");
  await page.reload();
  await slideTo(page, "Coat of a test");
  expect(others).toEqual([]);
});

test("two tabs are the same closet", async ({ page, context }) => {
  await atTheRail(page, "/practice");
  await slideTo(page, "Navy peacoat");
  const other = await context.newPage();
  await other.goto("/practice/counter#over/28");
  await other.getByRole("button", { name: "They are taking it" }).click();
  await expect(other.getByText("Navy peacoat, number 28, has gone home.")).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("slider", { name: "Coats on the rail" })).not.toHaveAttribute("aria-valuetext", /Navy peacoat/);
  // And the other way round.
  await slideTo(page, "Camel wool overcoat");
  await page.getByRole("button", { name: "Costs a smaller coat. Or nothing." }).click();
  await page.getByRole("button", { name: "I’ll just take it" }).click();
  await expect(page.getByRole("link", { name: "Open your half" })).toBeVisible();
  await other.goto("/practice/counter#over/27");
  await expect(other.getByRole("button", { name: "They are taking it" })).toBeVisible();
});

test("a rail that is being dressed goes on when its page is closed, in the next one", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto("/practice/counter#dress");
  await page.getByRole("button", { name: /^Dress all \d+ once more$/ }).click();
  await expect(page.getByRole("heading", { name: /^\d+ being made, \d+ waiting$/ })).toBeVisible();
  const next = await context.newPage();
  await next.goto("/practice/counter#dress");
  await expect(next.getByRole("heading", { name: /^\d+ being made/ })).toBeVisible();
  await page.close();
  await expect(next.getByRole("heading", { name: /^(\d+) of \1 made$/ })).toBeVisible({ timeout: 90_000 });
});

test("whoever stands in for them comes and goes, and nothing of it is sent", async ({ page }) => {
  const others: string[] = [];
  await page.goto("/practice");
  watch(page, others);
  await page.getByRole("button", { name: "See it on me" }).click();
  await expect(page.getByText(/^Practice: an AI-made stand-in\. Nothing went to Clothsy\. From tap to picture/).first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Remove my picture" }).click();
  await expect(page.getByText(/^Practice: AI person, 3D coat/)).toBeVisible();
  expect(others).toEqual([]);
});
