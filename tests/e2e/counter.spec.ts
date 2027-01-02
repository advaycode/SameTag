import type { CounterResponse } from "../../src/lib/shared/contract";
import { CALM, atTheRail, expect, keepsThePlace, noted, onTheFloor, openTheCounter, slideTo, test, typeTheCode, type Locator, type Page } from "./help";

/** The counter, for whoever stands there for the first time, with one hand and a queue in front of them. */

test.use(CALM);

/** All of what was typed can be seen in its box. */
const showsAllOfIt = (box: Locator) => expect.poll(() => box.evaluate((one: HTMLInputElement) => one.scrollWidth - one.clientWidth), { message: "what is cut off, in pixels" }).toBeLessThanOrEqual(0);

test("whoever has no code still finds a counter to try", { tag: "@server" }, async ({ page, troubles }) => {
  await page.goto("/counter");
  await expect(page.getByRole("link", { name: "SameTag" })).toHaveAttribute("href", "/");
  await page.getByRole("link", { name: "Not one of them? Try the practice counter" }).click();
  await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
  await expect(page.getByText("This is a practice closet with made-up coats.")).toBeVisible();
  // The browser writes down every refusal. A locked counter is the right answer.
  expect(troubles.splice(0).filter((one) => !one.includes("401"))).toEqual([]);
});

test("a volunteer who was removed can be put back", async ({ page }) => {
  await page.goto("/practice/counter#volunteer");
  const remove = page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ });
  const words = (await remove.textContent())!;
  await remove.click();
  await page.getByRole("button", { name: "Yes, remove them" }).click();
  await expect(page.getByText("The volunteer and their pictures are gone, as a real one’s would be.")).toBeVisible();
  await keepsThePlace(page);
  await page.getByRole("button", { name: "Start the practice closet again" }).click();
  await expect(page.getByRole("button", { name: words })).toBeVisible();
});

test("a number is never cut off, in either unit", async ({ page, shoot }) => {
  await page.goto("/practice/small");
  const [sleeve, width] = [page.getByLabel("Sleeve"), page.getByLabel("Width")];
  await sleeve.fill("112.5");
  await width.fill("98.5");
  await showsAllOfIt(sleeve);
  await showsAllOfIt(width);
  await shoot("long-numbers");
  await page.getByRole("button", { name: "Use inches" }).click();
  await expect(sleeve).toHaveValue("44.3");
  await expect(width).toHaveValue("38.8");
  await showsAllOfIt(sleeve);
  await showsAllOfIt(width);
  // Back again, it is what was typed, and not what the inches would make of it.
  await page.getByRole("button", { name: "Use centimeters" }).click();
  await expect(sleeve).toHaveValue("112.5");
  await expect(width).toHaveValue("98.5");

  // The way a tape in inches is read out loud, and the longest there is.
  await page.getByRole("button", { name: "Use inches" }).click();
  await sleeve.fill("22 13/16");
  await showsAllOfIt(sleeve);
  await width.fill("17 1/4");
  await expect(page.getByText(/^(Fits, .+ to grow|Just fits)$/).first()).toBeVisible();
  await page.getByRole("button", { name: "Use centimeters" }).click();
  await expect(sleeve).toHaveValue("57.9");

  await page.goto("/practice/counter#hang");
  const three = [page.getByLabel(/^Sleeve/), page.getByLabel(/^Width/), page.getByLabel(/^Back/)];
  for (const [i, text] of ["91.5", "55", "108.5"].entries()) await three[i]!.fill(text);
  for (const one of three) await showsAllOfIt(one);
  await page.getByRole("button", { name: "Use inches" }).click();
  for (const one of three) await showsAllOfIt(one);
  for (const [i, text] of ["34 13/16", "22 1/8", "42 13/16"].entries()) await three[i]!.fill(text);
  for (const one of three) await showsAllOfIt(one);
  await shoot("long-inches");
});

/** Among what the page said: at that moment no coat had an answer. */
const NO_ANSWERS = "(no answers)";
/** Everything the page said in the meantime, however short it stood there. */
async function meanwhile(page: Page, act: () => Promise<void>): Promise<string> {
  const said = await page.evaluateHandle((none) => {
    const main = document.querySelector("main")!;
    const text = () => main.innerText + (main.querySelector("li[data-answer]") ? "" : `\n${none}`);
    const seen = [text()];
    new MutationObserver(() => seen.push(text())).observe(main, { subtree: true, childList: true, characterData: true });
    return seen;
  }, NO_ANSWERS);
  await act();
  return (await said.jsonValue()).join("\n");
}

test("a coat with one very long name pushes nothing off the page", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  const whole = async (when: string) => {
    const right = await page.evaluate(() => {
      const range = document.createRange();
      // The words that only a screen reader gets are cut off on purpose.
      const words = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT, (text) => (text.parentElement!.closest(".sr") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
      let most = 0;
      while (words.nextNode()) {
        range.selectNodeContents(words.currentNode);
        for (const line of range.getClientRects()) most = Math.max(most, line.right);
      }
      return most;
    });
    expect(right, when).toBeGreaterThan(100);
    expect(right, when).toBeLessThanOrEqual(page.viewportSize()!.width);
  };
  await page.goto("/practice/counter#hang");
  await page.getByLabel("What is it?").fill("Weatherproofraincoat");
  for (const [box, text] of [[/^Sleeve/, "88"], [/^Width/, "58"]] as const) await page.getByLabel(box).fill(text);
  await page.locator("input[type=file]").setInputFiles(await onTheFloor("navy-peacoat"));
  await page.getByRole("button", { name: "Hang it up" }).click();
  await expect(page.getByText("Weatherproofraincoat is number 31.")).toBeVisible();
  await whole("when it hangs");
  await page.getByRole("link", { name: "Make the pictures" }).click();
  await page.getByRole("button", { name: "Make 1 picture" }).click();
  await page.getByRole("link", { name: "Check the pictures" }).click();
  await page.getByRole("button", { name: "It doesn’t" }).click();
  await whole("when its picture is checked");
  await page.getByRole("button", { name: "The color" }).click();
  await expect(page.getByText("No match: the color.")).toBeVisible();
  await whole("when its picture does not match");
  // First its number and then what was said about it, both above the picture and not on it.
  const frame = page.getByRole("listitem").filter({ hasText: "no match" });
  const [number, said] = await Promise.all([frame.getByText(/^No\.\s31$/), frame.getByText("no match", { exact: true })].map(async (one) => (await one.boundingBox())!));
  // Where it comes to rest. While it lands it is a little bigger.
  const picture = await frame.evaluate((one) => one.getBoundingClientRect().top + parseFloat(getComputedStyle(one).paddingTop));
  expect(number!.y + number!.height).toBeLessThanOrEqual(said!.y + 1);
  expect(said!.y + said!.height).toBeLessThanOrEqual(picture);
});

test("why coats have no picture is said once, in full, and not in a frame as wide as a thumb", { tag: "@server" }, async ({ page, shoot }) => {
  const why = "Clothsy is not working right now. Make the pictures again later. It is not paid for twice.";
  const other = "Clothsy could not use this photo of the coat. Take the coat off the rail and hang it again with another photo.";
  await page.route("**/api/practice/counter", async (route) => {
    const answer = await route.fetch();
    const counter = (await answer.json()) as CounterResponse;
    const at = new Date().toISOString();
    counter.run = {
      ...{ startedAt: at, finishedAt: at, elapsedMs: 41_300, creditsBefore: 20, creditsAfter: 18, perMinute: 8, visitors: 0 },
      items: counter.coats.map(({ id, no, title, color }, i) => ({ id, no, title, color, state: i < 2 ? "done" : i === 2 || i === 3 ? "failed" : "stopped", ahead: 0, ms: i < 2 ? 14_000 : null, message: i < 2 ? null : i === 2 ? other : why })),
    };
    await route.fulfill({ response: answer, json: counter });
  });
  await page.goto("/practice/counter#dress");
  await expect(page.getByRole("heading", { name: /^2 of 7 made/ })).toBeVisible();
  await shoot("counter-reasons", { whole: true });
  for (const [said, coats] of [[why, 4], [other, 1]] as const) {
    const line = page.getByRole("status").getByText(said);
    await expect(line).toHaveCount(1);
    expect((await line.textContent())!.match(/^[^:]+/)![0].match(/\d+/g)).toHaveLength(coats);
    const { x, width } = (await line.boundingBox())!;
    expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  await expect(page.getByRole("listitem").filter({ hasText: "Clothsy" })).toHaveCount(0);
});

test("the price is on the page before anybody presses, and what is paid for already is not in it", { tag: "@server" }, async ({ page }) => {
  let already = 0;
  await page.route("**/api/practice/counter", async (route) => {
    const answer = await route.fetch();
    const counter = (await answer.json()) as CounterResponse;
    const coats = counter.coats.map((coat, i) => (i < 3 ? { ...coat, worn: null, paid: i < already } : coat));
    await route.fulfill({ response: answer, json: { ...counter, mode: "live", credits: 97, coats } });
  });
  await page.goto("/practice/counter#dress");
  for (const [paid, price] of [
    [0, "3 try-ons, 3 credits of 97."],
    [1, "3 try-ons, 2 credits of 97. 1 of them is paid for already."],
    [3, "They are paid for already, so this uses no new credit."],
  ] as const) {
    already = paid;
    await page.reload();
    await expect(page.getByRole("button", { name: "Make 3 pictures" })).toBeVisible();
    await expect(page.getByText(price, { exact: true })).toBeVisible();
  }
});

test("nobody is corrected in the middle of a number", async ({ page }) => {
  await page.goto("/practice/small");
  const [sleeve, width] = [page.getByRole("textbox", { name: /^Sleeve/ }), page.getByRole("textbox", { name: /^Width/ })];
  const type = async (box: Locator, text: string) => {
    await box.selectText();
    await box.pressSequentially(text, { delay: 90 });
  };
  const wrong = page.getByText("That has to be between 25 and 120 cm.");
  expect(
    await meanwhile(page, async () => {
      await type(sleeve, "80");
      await type(width, "44");
      await expect(page.getByRole("heading", { name: "Not today. Shall we look for it?" })).toBeVisible();
    }),
  ).not.toContain("That has to be");
  // From one size to the next the page does not start all over: every coat keeps an answer.
  await expect(page.locator("li[data-answer]")).not.toHaveCount(0);
  const next = await meanwhile(page, async () => {
    await type(sleeve, "58");
    await expect(page.getByText(/^(Fits, .+ to grow|Just fits)$/).first()).toBeVisible();
  });
  expect(next).not.toContain("That has to be");
  expect(next).not.toContain(NO_ANSWERS);
  // Whoever stops there is told, and without leaving the box.
  await type(sleeve, "5");
  await expect(wrong).toBeVisible();
  await expect(sleeve).toBeFocused();
  await expect(page.locator("li[data-answer]")).toHaveCount(0);
  await type(sleeve, "58");
  await expect(wrong).toHaveCount(0);

  // The tag.
  await page.goto("/practice#tag");
  await page.getByRole("button", { name: "I’ll take it" }).click();
  await page.getByRole("button", { name: "Measure a small coat" }).click();
  const answer = page.getByText("That is the size this tag asks for. Bring it with you.");
  expect(
    await meanwhile(page, async () => {
      await type(sleeve, "65");
      await expect(answer).toBeVisible();
    }),
  ).not.toContain("That has to be");
  await type(sleeve, "6");
  await sleeve.press("Enter");
  await expect(wrong).toBeVisible();
  await expect(answer).toHaveCount(0);

  // The counter.
  await page.goto("/practice/counter#over");
  const no = page.getByLabel("Number on the tag");
  expect(
    await meanwhile(page, async () => {
      await type(no, "28");
      await expect(page.getByRole("button", { name: "They are taking it" })).toBeVisible();
    }),
  ).not.toContain("There is no coat");
  await type(no, "9");
  await expect(page.getByText("There is no coat 9 on the rail.")).toBeVisible();
});

test("the key that says next goes on to the next box, and never sends half a form", async ({ page }, { project }) => {
  /** With a name and nothing else it could be taken in: the rest may stay empty. */
  const through = async (...boxes: Locator[]) => {
    await page.goto("about:blank");
    await page.goto("/practice/counter#small");
    await page.getByLabel("What is it?").fill("A green parka");
    for (const next of [page.getByLabel(/^Sleeve/), page.getByLabel(/^Width/), ...boxes, page.getByRole("radio", { name: "No" })]) {
      await page.keyboard.press("Enter");
      await expect(next).toBeFocused();
    }
    await expect(page.getByRole("button", { name: "Take it in" })).toBeVisible();
  };
  const half = page.getByLabel("Number on their half of the tag");
  // No tag has gone home yet, so nobody is asked for the number of one.
  await through();
  await expect(half).toHaveCount(0);

  await page.goto("/practice/counter#hang");
  await page.getByLabel(/^Back/).press("Enter");
  await expect(page.getByLabel("Number on its tag")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("radio", { name: "Yes" })).toBeFocused();

  // One look at the coat before it goes home.
  await page.goto("/practice/counter#over");
  await page.getByLabel("Number on the tag").fill("28");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "They are taking it" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Navy peacoat, number 28, has gone home.")).toBeVisible();
  // Its other half waits for a small coat now.
  await through(half);

  await page.goto("/practice/small");
  const [sleeve, width] = [page.getByRole("textbox", { name: /^Sleeve/ }), page.getByRole("textbox", { name: /^Width/ })];
  await sleeve.fill("58");
  await page.keyboard.press("Enter");
  await expect(width).toBeFocused();
  await width.fill("44");
  await page.keyboard.press("Enter");
  // The last box. A phone puts its keyboard away, because it lies over the coats.
  await (project.name === "phone" ? expect(width).not : expect(width)).toBeFocused();
  await expect(page.getByText(/^(Fits, .+ to grow|Just fits)$/).first()).toBeInViewport();
});

test("where a tap gives a button no focus, as in Safari, the page takes nobody anywhere", async ({ page }) => {
  await page.addInitScript(() => {
    const letGo = (event: Event) => {
      if (!(event.target instanceof Element && event.target.closest("a, button, label"))) return;
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    };
    window.addEventListener("mousedown", letGo, true);
  });
  const nowhere = () => page.evaluate(() => document.activeElement === document.body);
  await page.goto("/practice/small");
  await page.getByRole("button", { name: "Use inches" }).click();
  await page.waitForTimeout(300);
  expect(await nowhere()).toBe(true);
  await page.goto("/practice/counter#dress");
  await page.getByRole("button", { name: "Make all 7 once more" }).click();
  await expect(page.getByRole("heading", { name: "7 of 7 made" })).toBeVisible();
  expect(await nowhere()).toBe(true);
});

test("a number that was refused is read again in the other unit", async ({ page }) => {
  await page.goto("/practice/counter#missing");
  await page.getByRole("button", { name: "Use inches" }).click();
  const sleeve = page.getByLabel(/^Sleeve/);
  await sleeve.fill("80");
  await page.getByLabel(/^Width/).fill("20");
  await page.getByRole("button", { name: "Look quietly, on no tag" }).click();
  await expect(page.getByText("That has to be between 10 and 47 in.")).toBeVisible();
  // It was centimetres all along.
  await page.getByRole("button", { name: "Use centimeters" }).click();
  await expect(sleeve).toHaveValue("80");
  await expect(page.getByText(/^That has to be/)).toHaveCount(0);
  await page.getByRole("button", { name: "Look quietly, on no tag" }).click();
  await expect(page.getByText(/^We are looking for it\. Their code is [A-Z]{3}-\d{3}\.$/)).toBeVisible();
});

test("a form with a gap takes the reader to it", async ({ page }) => {
  await page.goto("/practice/counter#hang");
  await page.getByLabel(/^Sleeve/).fill("80");
  await page.getByRole("button", { name: "Hang it up" }).click();
  const first = page.locator("[aria-invalid=true]").first();
  await expect(first).toBeFocused();
  await expect(page.getByText("It needs a photo.")).toBeInViewport();

  await page.goto("/practice/counter#missing");
  await page.getByLabel(/^Sleeve/).fill("60");
  await page.getByRole("button", { name: "Put the size on a tag" }).click();
  await expect(page.getByLabel(/^Width/)).toBeFocused();
  await expect(page.getByText("Type a number.")).toBeVisible();
});

test("what was typed waits behind the code when the visit has ended", { tag: "@server" }, async ({ page, context, troubles }) => {
  await openTheCounter(page);
  await page.getByRole("link", { name: /^Hang a coat/ }).click();
  await page.locator("input[type=file]").setInputFiles(await onTheFloor("camel-overcoat"));
  await page.getByLabel("What is it?").fill("A coat with a long name");
  await page.getByLabel(/^Sleeve/).fill("91.5");
  await page.getByLabel(/^Width/).fill("55");
  await page.getByLabel("Number on its tag").fill("88");
  await expect(page.getByAltText("The coat you photographed")).toBeVisible();

  await context.clearCookies();
  await page.getByRole("button", { name: "Hang it up" }).click();
  await expect(page.getByRole("heading", { name: "The code again, please" })).toBeVisible();
  await expect(page.getByText("This session has ended. What you typed is still here.")).toBeVisible();
  await expect(page.getByLabel("What is it?")).toBeHidden();
  await typeTheCode(page);
  await expect(page.getByLabel("What is it?")).toHaveValue("A coat with a long name");
  await expect(page.getByLabel(/^Sleeve/)).toHaveValue("91.5");
  await expect(page.getByLabel(/^Width/)).toHaveValue("55");
  await expect(page.getByLabel("Number on its tag")).toHaveValue("88");
  await expect(page.getByAltText("The coat you photographed")).toBeVisible();
  // The code was right, so nothing asks for it any more, and the keyboard is where the work is.
  await expect(page.getByText("Type the volunteer code.")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Hang a coat" })).toBeFocused();
  expect(troubles.splice(0).filter((one) => !one.includes("401"))).toEqual([]);
});

test("paper that says the wrong thing now is named until it is written, and the keyboard keeps its place", async ({ page, shoot }) => {
  await page.goto("/practice/counter#small");
  // The yellow one is what the size on some of the tags was waiting for.
  await page.getByRole("button", { name: /Yellow puffer coat/ }).press("Enter");
  await keepsThePlace(page);
  await page.getByRole("button", { name: "Take it in" }).press("Enter");
  await expect(page.getByText("It fits someone who asked.")).toBeFocused();
  await expect(page.getByText(/^Write the paper tags? of [\d, and]+ again: (Sleeve \d+ to \d+\scm\.|This one is free\. Just take it\.)$/).first()).toBeVisible();

  await page.goto("/practice/counter#sizes");
  await page.getByRole("button", { name: "Not needed anymore" }).first().press("Enter");
  // The answer that takes it off waits a moment, so that a second tap by mistake is not it.
  const yes = page.getByRole("button", { name: "Yes, take it off" });
  await expect(yes).toBeDisabled();
  await expect(page.getByRole("button", { name: "No, keep it on the list" })).toBeFocused();
  await expect(yes).toBeEnabled();
  await yes.press("Enter");
  await expect(yes).toHaveCount(0);
  await keepsThePlace(page);

  await page.goto("/practice/counter#off");
  await page.getByRole("button", { name: /Navy peacoat/ }).press("Enter");
  await keepsThePlace(page);
  await page.getByRole("button", { name: "Take it off" }).press("Enter");
  await expect(page.getByRole("button", { name: /Navy peacoat/ })).toHaveCount(0);
  await keepsThePlace(page);

  // Three things later the paper is still wrong, and the counter still says so. Then somebody writes it.
  await page.getByRole("link", { name: "Back to the counter" }).click();
  await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
  await expect(page.getByText(/^Write the paper tags? of /).first()).toBeVisible();
  await shoot("paper");
  await page.getByRole("button", { name: "Written" }).press("Enter");
  await expect(page.getByText(/^Write the paper tags? of /)).toHaveCount(0);
  await keepsThePlace(page);

  // The closet that starts again has its own paper, and that is right.
  await page.goto("/practice/counter#volunteer");
  await page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ }).click();
  await page.getByRole("button", { name: "Yes, remove them" }).click();
  await page.getByRole("button", { name: "Start the practice closet again" }).click();
  await expect(page.getByRole("button", { name: /^Remove this photo and all \d+ pictures$/ })).toBeVisible();
  await page.getByRole("link", { name: "Back to the counter" }).click();
  await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
  await expect(page.getByText(/^Write the paper tags? of /)).toHaveCount(0);
});

// Two devices at one counter. In the copy without a server there are only two tabs, and one hears at once what happens in the other.
test("a refusal is still there after the page has looked again", { tag: "@server" }, async ({ page, context, troubles }) => {
  await page.goto("/practice/counter#off");
  await page.getByRole("button", { name: /Navy peacoat/ }).click();
  // The same closet on another device.
  const other = await context.newPage();
  await other.goto("/practice/counter#off");
  await other.getByRole("button", { name: /Navy peacoat/ }).click();
  await other.getByRole("button", { name: "Take it off" }).click();
  await expect(other.getByRole("button", { name: /Navy peacoat/ })).toHaveCount(0);
  await other.close();

  await page.getByRole("button", { name: "Take it off" }).click();
  await expect(page.getByRole("group", { name: "Coats", exact: true })).toBeVisible();
  const said = page.getByText("Somebody was quicker.");
  await expect(said).toBeVisible();
  // It is about that coat, and not about the next one.
  await page.getByRole("button", { name: /Olive parka/ }).click();
  await expect(said).toHaveCount(0);
  // The browser writes down that the coat was not there any more. Nothing else went wrong.
  expect(troubles.splice(0)).toEqual(noted(404));
});

test("the wrong number, handed over by mistake, is back with one tap", async ({ page, shoot }) => {
  await page.goto("/practice/counter#over/28");
  await page.getByRole("button", { name: "They are taking it" }).press("Enter");
  await expect(page.getByText("Navy peacoat, number 28, has gone home.")).toBeFocused();
  await shoot("gone-home", { whole: true });
  await page.getByRole("button", { name: "Wrong coat? Put number 28 back" }).press("Enter");
  await expect(page.getByText("Number 28 is back.")).toBeFocused();
  await expect(page.getByText("If its tag is torn already, write a new one with the same number.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Or point at it" }).getByRole("button", { name: /Navy peacoat/ })).toBeVisible();
  await shoot("put-back", { whole: true });
  await page.getByRole("link", { name: "Back to the counter" }).click();
  await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
  // Nothing went home, so nothing is counted.
  await expect(page.getByText(/ went home\. /)).toHaveCount(0);

});

test("a coat whose other half has its small coat already is one of a pair, and stays with it", async ({ page }) => {
  // Kept from home, and the small coat was brought first.
  await atTheRail(page, "/practice");
  await slideTo(page, "Navy peacoat");
  await page.getByRole("button", { name: "Take it", exact: true }).click();
  await page.getByRole("button", { name: "I’ll take it" }).click();
  await expect(page.getByRole("link", { name: "Open my pickup page" })).toBeVisible();

  await page.goto("/practice/counter#small");
  await page.getByRole("button", { name: /Yellow puffer coat/ }).click();
  await expect(page.getByText(/(^| )28 is still being kept\. If this coat is for it, type that number\.$/)).toBeVisible();
  await page.getByLabel("Number on their half of the tag").fill("28");
  await expect(page.getByText("Number 28 is waiting for a small coat.")).toBeVisible();
  await page.getByRole("button", { name: "Take it in" }).click();
  await expect(page.getByText(/^Tie on the half with number 28\./)).toBeVisible();

  await page.goto("/practice/counter#over/28");
  await page.getByRole("button", { name: "They are taking it" }).click();
  await expect(page.getByText("Its other half has found its small coat already. The half with the words stays on this one.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Wrong coat/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "They brought a small coat" })).toHaveCount(0);
});

test("a good code with nothing under it yet is not called a wrong one", async ({ page }) => {
  await page.goto("/practice/counter#collect");
  const code = page.getByLabel("Their code");
  const wrong = page.getByText("No coat is kept under that code.");
  await code.fill("exa 301");
  await expect(page.getByText("No coat is kept for EXA-301 right now. Look on the rail for kids.")).toBeVisible();
  await expect(wrong).toHaveCount(0);
  await code.fill("ABC-123");
  await expect(wrong).toBeVisible();
  await expect(page.getByText("Check it with the family: three letters and three digits.")).toBeVisible();
});

/** A family that waits for a coat of this size. Answers with their code. */
async function waitsFor(page: Page, sleeve: string, width: string): Promise<string> {
  await page.goto("/practice/counter");
  await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
  await page.goto("/practice/counter#missing");
  await page.getByLabel(/^Sleeve/).fill(sleeve);
  await page.getByLabel(/^Width/).fill(width);
  await page.getByRole("button", { name: "Look quietly, on no tag" }).click();
  return (await page.getByText(/Their code is/).textContent())!.match(/[A-Z]{3}-\d{3}/)![0];
}

test("when the first coat does not fit, the next one is named while the child still stands there", async ({ page, shoot }) => {
  const code = await waitsFor(page, "58", "44");
  await page.goto(`/practice/counter#collect/${code}`);
  await expect(page.getByText("Navy duffle coat")).toBeVisible();
  await page.getByRole("button", { name: "It doesn’t" }).click();
  await expect(page.getByText("Not this one. Yellow raincoat is their size too.")).toBeFocused();
  await expect(page.getByText("It is kept for them now, so take it off the rail for kids. Navy duffle coat goes there instead.")).toBeVisible();
  await shoot("next-one");
  await page.getByRole("button", { name: "They try it on" }).click();
  await expect(page.getByText("Yellow raincoat", { exact: true })).toBeVisible();
  await keepsThePlace(page);
  await page.getByRole("button", { name: "It fits" }).click();
  await expect(page.getByText("It fits. It went home.")).toBeVisible();
});

test("a coat that does not go to the child it was kept for is put where it belongs", async ({ page, shoot }) => {
  // All of the same size, until every coat that fits is kept for somebody and one of them has to wait.
  const codes: string[] = [];
  do codes.push(await waitsFor(page, "58", "44"));
  while (!(await page.getByText("We are looking for it.").isVisible()));
  const [first, second, last] = [codes[0]!, codes[1]!, codes.at(-1)!];
  expect(codes.length).toBeGreaterThan(2);

  await page.goto(`/practice/counter#collect/${first}`);
  await expect(page.getByText("Navy duffle coat")).toBeVisible();
  await page.getByRole("button", { name: "It doesn’t" }).click();
  await expect(page.getByText("Not this one. Their place in line is kept.")).toBeFocused();
  // Whoever hung it on the rail for kids now would give away what the last family reads is here for them.
  await expect(page.getByText(`Navy duffle coat fits ${last} too, so it stays behind the counter. It won’t be offered to this one again.`)).toBeVisible();
  await shoot("stays-behind");

  await page.goto("/practice/counter#sizes");
  const size = (code: string) => page.getByRole("listitem").filter({ hasText: code });
  await expect(size(last)).toContainText("Navy duffle coat is kept for them.");
  await size(last).getByRole("button", { name: "Filled another way" }).click();
  await page.getByRole("button", { name: "Yes, it is filled" }).click();
  // The first one has tried it, and nobody else is this size.
  await expect(page.getByText("Hang Navy duffle coat on the rail for kids.")).toBeFocused();
  await shoot("goes-on-the-rail");
  await size(second).getByRole("button", { name: "Not needed anymore" }).click();
  await page.getByRole("button", { name: "Yes, take it off" }).click();
  await expect(page.getByText(`Yellow raincoat fits ${first} too, so it stays behind the counter.`)).toBeFocused();
  await expect(page.getByText("Hang Navy duffle coat on the rail for kids.")).toHaveCount(0);
});

// Two devices again.
test("a refusal about one coat does not stand above the next child’s", { tag: "@server" }, async ({ page, context, troubles }) => {
  const code = await waitsFor(page, "58", "44");
  await page.goto("/practice/counter#collect");
  const free = page.getByRole("group", { name: "Or off the rail for kids" }).getByRole("button").first();
  const name = (await free.getAttribute("aria-label")) ?? (await free.textContent())!;
  await free.click();
  // Somebody else at the counter was quicker.
  const other = await context.newPage();
  await other.goto("/practice/counter#collect");
  await other.getByRole("group", { name: "Or off the rail for kids" }).getByRole("button", { name }).click();
  await other.getByRole("button", { name: "It fits" }).click();
  await expect(other.getByText("It fits. It went home.")).toBeVisible();
  await other.close();
  await page.getByRole("button", { name: "It fits" }).click();
  const said = page.getByText("Somebody was quicker.");
  await expect(said).toBeVisible();
  await page.getByRole("group", { name: "Kept for a child" }).getByRole("button", { name: new RegExp(code) }).click();
  await expect(page.getByText("They asked for: sleeve 58 cm, width 44 cm.")).toBeVisible();
  await expect(said).toHaveCount(0);
  expect(troubles.splice(0)).toEqual(noted(404));
});

test("a picture stays in front until it is judged, and a new one never comes under a ready finger", { tag: "@server" }, async ({ page }) => {
  // A run is under way. The first picture is judged, the third is being looked at, and the second takes longer.
  let checked: Record<string, boolean | null> = {};
  await page.route("**/api/practice/counter", async (route) => {
    const response = await route.fetch();
    const state = (await response.json()) as CounterResponse;
    const coats = state.coats.map((coat) => ({ ...coat, worn: coat.no! in checked ? { ...coat.worn!, checked: checked[coat.no!]! } : null }));
    await route.fulfill({ response, json: { ...state, coats } });
  });
  const look = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const response = await page.request.get("/api/practice/counter");
  const [one, two, three] = ((await response.json()) as CounterResponse).coats.map((coat) => coat.no!).reverse() as [string, string, string];
  checked = { [one]: true, [three]: null };
  await page.goto("/practice/counter#check");
  const name = page.getByRole("heading", { level: 1 });
  const number = (no: string) => new RegExp(`^No\\.\\s${no} `);
  await expect(name).toHaveText(number(three));

  checked = { [one]: true, [two]: null, [three]: null };
  await look();
  await expect(page.getByText("2 of 3", { exact: true })).toBeVisible();
  await expect(name).toHaveText(number(three));

  // Judged on another phone, just when this one is about to say what is wrong with it.
  await page.getByRole("button", { name: "It doesn’t" }).click();
  await expect(page.getByText("What is wrong?")).toBeVisible();
  checked = { [one]: true, [two]: null, [three]: true };
  // The answers can be pressed again after a second, and a busy computer may need longer than that to look. So this looks when the next picture comes up.
  const answers = await page.evaluateHandle((next) => {
    const seen = { then: [] as string[] };
    new MutationObserver((_, watch) => {
      if (!document.querySelector("main h1")?.textContent?.startsWith(`No.\u00a0${next} `)) return;
      watch.disconnect();
      seen.then = [...document.querySelectorAll<HTMLButtonElement>("main button")].filter((button) => /^It (matches|doesn’t)$/.test(button.textContent ?? "")).map((button) => (button.disabled ? "waits" : "can be pressed"));
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    return seen;
  }, two);
  await look();
  await expect(name).toHaveText(number(two));
  await expect(page.getByText("What is wrong?")).toHaveCount(0);
  expect(await answers.evaluate((seen) => seen.then)).toEqual(["waits", "waits"]);
  await expect(page.getByRole("button", { name: "It matches" })).toBeEnabled();
});

test("a kept coat that turns out to be broken leaves nobody without a word", async ({ page }) => {
  await waitsFor(page, "58", "44");
  await expect(page.getByText(/^Navy duffle coat fits\. Keep it behind the counter\./)).toBeVisible();
  await page.goto("/practice/counter#off");
  await page.getByRole("button", { name: /Navy duffle coat/ }).click();
  await page.getByRole("button", { name: "Take it off" }).click();
  await expect(page.getByText("Navy duffle coat is off the rail.")).toBeFocused();
  await expect(page.getByText(/^It was kept for [A-Z]{3}-\d{3}\. Yellow raincoat is their size too: take it off the rail for kids and keep it behind the counter\.$/)).toBeVisible();
});

test("in practice the other half is a link that opens here, not a code that opens nowhere", async ({ page, context }) => {
  await page.goto("/practice/counter#over/24");
  await page.getByRole("button", { name: "They are taking it" }).click();
  await expect(page.getByText("In the practice closet it opens in this browser only.")).toBeVisible();
  await expect(page.locator("main svg[role=img]")).toHaveCount(0);
  const [half] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "Open their page" }).click()]);
  await expect(half.getByRole("heading", { level: 1 })).toHaveText("The other half is still at the closet.");
});

test("a picture that is looked at again covers neither its name nor the answers", async ({ page, shoot }) => {
  await page.goto("/practice/counter#check");
  await page.getByRole("button", { name: /^Look again at 27 / }).click();
  await expect(page.getByRole("button", { name: "It doesn’t" })).toBeVisible();
  const hidden = await page.evaluate(() => {
    const picture = document.querySelector("main figure img")!.getBoundingClientRect();
    const over = ({ left, right, top, bottom }: DOMRect) => right > picture.left && left < picture.right && bottom > picture.top && top < picture.bottom;
    const words = document.createRange();
    words.selectNodeContents(document.querySelector("main h1")!);
    return [
      ...[...words.getClientRects()].filter(over).map(() => "the name"),
      ...[...document.querySelectorAll("main [role=group] button")].filter((button) => over(button.getBoundingClientRect())).map((button) => button.textContent),
    ];
  });
  expect(hidden).toEqual([]);
  await shoot("look-again");
});

test("a coat straight off the rail for kids goes home too, and is counted", async ({ page }) => {
  await page.goto("/practice/counter#collect");
  await page.getByRole("group", { name: "Or off the rail for kids" }).getByRole("button").first().click();
  await page.getByRole("button", { name: "It fits" }).click();
  await expect(page.getByText("It fits. It went home.")).toBeVisible();
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page.getByText("0 big coats went home. 0 small coats came in, 1 went home with a child.")).toBeVisible();
});

test("somebody at the counter is told when a coat that fits hangs there already", async ({ page }) => {
  await page.goto("/practice/counter#missing");
  await page.getByLabel(/^Sleeve/).fill("58");
  await page.getByLabel(/^Width/).fill("44");
  await page.getByRole("button", { name: "Look quietly, on no tag" }).click();
  await expect(page.getByText(/ fits\. Keep it behind the counter\. Their code is [A-Z]{3}-\d{3}\.$/)).toBeVisible();
  await expect(page.getByText("Sleeve 58 cm, width 44 cm.")).toBeVisible();
  // The child stands there, so nobody types the code again.
  await page.getByRole("link", { name: "They try it on" }).click();
  await expect(page.getByLabel("Their code")).toHaveValue(/^[A-Z]{3}-\d{3}$/);
  await expect(page.getByText("They asked for: sleeve 58 cm, width 44 cm.")).toBeVisible();
});
