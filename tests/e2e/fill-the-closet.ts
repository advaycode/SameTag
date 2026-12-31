import { SOMEBODY, expect, onTheFloor, openTheCounter, test } from "./help";

/**
 * An afternoon at the counter of a real closet, on the fake provider. The
 * other tests visit what this one leaves behind: four coats on one
 * volunteer, one of them with a picture that did not match.
 */

test.setTimeout(150_000);

const COATS = [
  { id: "denim-sherpa", title: "Denim jacket with sherpa collar", sleeve: "86", width: "57", back: "65" },
  { id: "green-plaid", title: "Green and navy check coat", sleeve: "88", width: "57", back: "90" },
  { id: "camel-overcoat", title: "Camel wool overcoat", sleeve: "89", width: "56", back: "107" },
  { id: "navy-peacoat", title: "Navy peacoat", sleeve: "86", width: "56", back: "" },
];

test("volunteers photograph one adult and four coats, and check every picture by hand", async ({ page, shoot, troubles }) => {
  await test.step("the counter is locked", async () => {
    await page.goto("/counter");
    await shoot("counter-locked");
    await page.getByLabel("Volunteer code").fill("not the code");
    await page.getByRole("button", { name: "Open the counter" }).click();
    await expect(page.getByText("That code did not work.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeHidden();
    await openTheCounter(page);
    await shoot("counter-empty");
    // The browser itself reports every refusal. There should be nothing else.
    expect(troubles.filter((one) => !one.includes("401"))).toEqual([]);
    troubles.length = 0;
  });

  await test.step("one adult who signed", async () => {
    await page.getByRole("link", { name: /^The volunteer/ }).click();
    const done = page.getByRole("button", { name: "This is our volunteer" });
    await expect(done).toBeDisabled();
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    await page.getByRole("checkbox").check();
    await page.getByLabel("The day the release ends").fill(`${new Date().getFullYear() + 1}-06-30`);
    await page.locator("input[type=file]").setInputFiles(SOMEBODY);
    await expect(done).toBeEnabled();
    await shoot("counter-volunteer", { whole: true });
    await done.click();
    await expect(page.getByRole("heading", { name: "Make the pictures" })).toBeVisible();
  });

  for (const [index, coat] of COATS.entries()) {
    await test.step(`hang up ${coat.title}`, async () => {
      await page.goto("/counter#hang");
      await page.reload();
      await page.locator("input[type=file]").setInputFiles(await onTheFloor(coat.id));
      await page.getByLabel("What is it?").fill(coat.title);
      await page.getByLabel(/^Sleeve/).fill(coat.sleeve);
      await page.getByLabel(/^Width/).fill(coat.width);
      if (coat.back) await page.getByLabel(/^Back/).fill(coat.back);
      if (index === 0) await shoot("counter-hang", { whole: true });
      await page.getByRole("button", { name: "Hang it up" }).click();
      // The coat is cut out of its photo first, and that takes a slow or a busy computer a while.
      await expect(page.getByText(new RegExp(`${coat.title} is number \\d+\\.`))).toBeVisible({ timeout: 30_000 });
      // It was told from the floor, so it hangs there as itself.
      await expect(page.getByText("We couldn’t tell the coat from the floor")).toBeHidden();
      if (index === 0) await shoot("counter-hung", { whole: true });
    });
  }

  await test.step("make the pictures", async () => {
    await page.getByRole("link", { name: "Make the pictures" }).click();
    await page.getByRole("button", { name: "Make 4 pictures" }).click();
    await expect(page.getByRole("heading", { name: "4 of 4 made" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Simulation: AI person, 3D coats.")).toBeVisible();
    await shoot("counter-dressed", { whole: true });
  });

  await test.step("it matches or it does not, against the real coat", async () => {
    await page.getByRole("link", { name: "Check the pictures" }).click();
    await expect(page.getByText("Look at the color, length, collar, pockets and fastening.")).toBeVisible();
    await shoot("counter-check", { whole: true });
    await page.getByRole("button", { name: "It doesn’t" }).click();
    await page.getByRole("button", { name: "The collar" }).click();
    for (const left of [2, 3, 4]) {
      await expect(page.getByText(`${left} of 4`)).toBeVisible();
      await page.getByRole("button", { name: "It matches" }).click();
    }
    await expect(page.getByRole("heading", { name: "3 of 4 pictures match the real coat" })).toBeVisible();
    await expect(page.getByText("No match: the collar.")).toBeVisible();
    await shoot("counter-checked", { whole: true });
  });
});
