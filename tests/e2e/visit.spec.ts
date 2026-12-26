import { CALM, SOMEBODY, atTheRail, expect, inFront, slideTo, somebody, test } from "./help";

/** A grown-up in front of the real rail, on the fake provider. */

test.use(CALM);

test("nothing leaves the device before a yes, and one button takes it all away again", { tag: "@server" }, async ({ page, shoot }) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });

  await atTheRail(page);
  await slideTo(page, "Camel wool overcoat");
  await expect(page.getByRole("img", { name: /Camel wool overcoat/ })).toBeVisible();
  await expect(page.getByText("Sleeve 89 cm, width 56 cm")).toBeVisible();
  await shoot("rail");

  await page.getByRole("button", { name: "See it on me" }).click();
  await expect(page.getByRole("heading", { name: "A photo of you, standing" })).toBeVisible();
  await expect(page.getByText("Optional. You don’t need a photo to get the coat.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this one" })).toBeDisabled();
  await shoot("photo");
  await page.locator("input[type=file]").setInputFiles(SOMEBODY);
  await page.getByRole("button", { name: "Use this one" }).click();

  // What they agree to, in the headline and not behind a link.
  await expect(page.getByRole("heading", { name: "Clothsy, the AI company, keeps your photo, the coat’s photo and the picture for 90 days, even if it fails, and trains its AI on them." })).toBeVisible();
  for (const said of ["Clothsy’s staff can see what it keeps, to check quality and safety.", "The link to your picture stops after 24 hours, their copies stay.", "support@fabricvton.com"]) await expect(page.getByText(said)).toBeVisible();
  await expect(page.getByRole("link", { name: "Clothsy’s terms" })).toHaveAttribute("href", "https://clothsyai.fabricvton.com/tos");
  await shoot("consent");
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "I am 18 or older and I agree" }).click();
  await expect(page.locator("[data-clock]")).toBeVisible();
  await shoot("waiting");
  const me = page.getByRole("img", { name: /you in Camel wool overcoat/i });
  await expect(me).toBeVisible();
  await expect(me).toHaveAccessibleName(/simulat|render/i);
  await expect(page.getByText(/^Simulation, no AI request\. From tap to picture [\d.]+\ss\./)).toBeVisible();
  await shoot("me");
  expect(sent.filter((one) => one.endsWith("/photo"))).toHaveLength(1);
  expect(sent.filter((one) => one.endsWith("/tryons"))).toHaveLength(1);

  const turnTheTag = async () => {
    await page.getByRole("button", { name: /^Tag number/ }).click();
    await page.locator("[data-for=tag]").getByRole("button", { name: "How was this picture made?" }).click();
  };
  const putItDown = async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Back to the rail" })).toBeHidden();
  };

  await test.step("the back of the tag says how it was made", async () => {
    await turnTheTag();
    await expect(page.getByText("Person photo, sent once.")).toBeVisible();
    await expect(page.getByText("GET /tryons/{id}")).toBeVisible();
    await expect(page.getByText("Simulation: nothing was sent. A live picture takes these calls:")).toBeVisible();
    await expect(page.getByText(/^Clothsy’s AI was not asked\./)).toBeVisible();
    await shoot("back-of-the-tag");
    await putItDown();
  });

  await test.step("a second coat needs its own tap, and no second upload", async () => {
    await slideTo(page, "Navy peacoat");
    await page.waitForTimeout(300);
    expect(sent.filter((one) => one.endsWith("/tryons"))).toHaveLength(1);
    await page.getByRole("button", { name: "See it on me" }).click();
    await expect(page.getByRole("img", { name: /you in Navy peacoat/i })).toBeVisible();
    expect(sent.filter((one) => one.endsWith("/photo"))).toHaveLength(1);
    expect(sent.filter((one) => one.endsWith("/tryons"))).toHaveLength(2);
    await turnTheTag();
    await expect(page.getByText("Person photo, sent earlier.")).toBeVisible();
    await putItDown();
  });

  await page.getByRole("button", { name: "Remove my photo" }).click();
  // On the wall for everybody, and said once to whoever listens to the page.
  await expect(page.getByRole("main").getByText(/^Gone from this page and from this server\./)).toBeVisible();
  // Nothing was ever sent here, so nobody is told to write to Clothsy about it.
  await expect(page.getByRole("status")).toHaveText("Gone from this page and from this server. Clothsy never got it.");
  await expect(page.getByRole("img", { name: /you in/i })).toHaveCount(0);
  await shoot("removed");
  // The next picture starts with a photo and a yes again.
  await page.getByRole("button", { name: "See it on me" }).click();
  await expect(page.getByRole("heading", { name: "A photo of you, standing" })).toBeVisible();
});

test("a no keeps the volunteer, and sends nothing", { tag: "@server" }, async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && !request.url().endsWith("/clear")) sent.push(request.url());
  });
  await atTheRail(page);
  await page.getByRole("button", { name: "See it on me" }).click();
  await page.locator("input[type=file]").setInputFiles(SOMEBODY);
  await page.getByRole("button", { name: "Use this one" }).click();
  await page.getByRole("button", { name: "No, keep the volunteer" }).click();
  await expect(page.getByRole("button", { name: "See it on me" })).toBeVisible();
  await page.waitForTimeout(400);
  expect(sent).toEqual([]);
});

test("a coat is kept with one tap, looks taken to others, and can go back", { tag: "@server" }, async ({ page, browser, shoot }, info) => {
  const title = info.project.name === "phone" ? "Green and navy check coat" : "Navy peacoat";
  await atTheRail(page);
  await slideTo(page, title);
  await page.getByRole("button", { name: /Costs a smaller coat\. Or nothing\.|Free\. Just take it\./ }).click();
  await shoot("tag");

  const just = page.getByRole("button", { name: /^I’ll (just )?take it$/ });
  const small = page.getByRole("button", { name: "I have a small coat" });
  if (await small.isVisible()) {
    // Two answers of the same size, side by side.
    const [a, b] = [(await small.boundingBox())!, (await just.boundingBox())!];
    expect(Math.abs(a.width - b.width)).toBeLessThan(1);
    expect(Math.abs(a.height - b.height)).toBeLessThan(1);
  }
  await just.click();
  await expect(page.getByRole("heading", { name: /^Yours until/ })).toBeVisible();
  await shoot("torn");

  await somebody(browser, async (other) => {
    await atTheRail(other);
    await slideTo(other, title);
    await expect(other.getByRole("button", { name: "Someone is coming for this one." })).toBeVisible();
    await shoot("taken-by-someone", { page: other });
  });

  await page.getByRole("link", { name: "Open your half" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Yours until/);
  await expect(page.getByRole("img", { name: /^Your half of tag number \d+\./ })).toBeVisible();
  await shoot("half");
  await page.getByRole("button", { name: "Change my mind" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Back on the rail.");
});

test("a coat whose picture was not true hangs there without one", { tag: "@server" }, async ({ page, shoot }) => {
  await atTheRail(page);
  await slideTo(page, "Denim jacket with sherpa collar");
  await expect(page.getByRole("img", { name: /in Denim jacket/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "See it on me" })).toBeVisible();
  await shoot("unworn");
});

test("a wrong address says so, and leads back to the coats", { tag: "@server" }, async ({ page, troubles }) => {
  expect((await page.goto("/coats"))!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Nothing hangs here." })).toBeVisible();
  await page.getByRole("link", { name: "Back to the coats" }).click();
  await expect(page.locator("main[data-open]")).toBeVisible();
  expect(troubles.splice(0).filter((one) => !one.includes("404"))).toEqual([]);
});

test("the whole rail works from the keyboard", { tag: "@server" }, async ({ page, shoot }) => {
  await atTheRail(page);
  const before = await inFront(page).textContent();
  await page.keyboard.press("ArrowRight");
  await expect(inFront(page)).not.toHaveText(before!);
  await page.keyboard.press("ArrowLeft");
  await expect(inFront(page)).toHaveText(before!);

  await page.getByRole("slider", { name: "Coats on the rail" }).focus();
  await shoot("focus-rail");
  await page.getByRole("button", { name: /^Tag number/ }).focus();
  await shoot("focus-tag");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Back to the rail" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Tag number/ })).toBeFocused();
});
