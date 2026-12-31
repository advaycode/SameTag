/**
 * Fills the real rail of the film's server, through its own counter: one AI-made volunteer, seven coats with
 * the numbers they have in the practice closet, a picture of each from the simulation, all checked.
 *   node film/fill.mjs [http://localhost:3225]
 */
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const SITE = process.argv[2] ?? "http://localhost:3225";
const SLOW = Number(process.env.FILM_SLOW ?? 3);
const { garments } = JSON.parse(readFileSync("src/lib/practice/garments.json", "utf8"));
const NUMBERS = { "denim-sherpa": 24, "charcoal-herringbone": 25, "green-plaid": 26, "camel-overcoat": 27, "navy-peacoat": 28, "olive-parka": 29, "long-black-puffer": 30 };
/** Flat on a plain floor, from straight above, like the counter asks for it. */
const onTheFloor = async (id) => {
  const [width, height] = [1200, 1600];
  const coat = await sharp(`public/closet/coats/${id}.webp`).resize({ width: Math.round(width * 0.82), height: Math.round(height * 0.86), fit: "inside" }).png().toBuffer();
  return { name: `${id}.jpg`, mimeType: "image/jpeg", buffer: await sharp({ create: { width, height, channels: 3, background: { r: 122, g: 118, b: 112 } } }).composite([{ input: coat }]).jpeg({ quality: 92 }).toBuffer() };
};
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(7_000 * SLOW);
await page.goto(`${SITE}/counter`);
await page.getByLabel("Volunteer code").fill("counter-test-code");
await page.getByRole("button", { name: "Open the counter" }).click();
await page.getByRole("link", { name: /^The volunteer/ }).click();
await page.getByRole("checkbox").check();
await page.getByLabel("The day the release ends").fill("2027-06-30");
await page.locator("input[type=file]").setInputFiles("public/closet/worn/bare.jpg");
await page.getByRole("button", { name: "This is our volunteer" }).click();
await page.getByRole("heading", { name: "Make the pictures" }).waitFor();
// Three families leave two numbers each, and a volunteer puts them on the list. The tags ask for these.
for (const [sleeve, width] of [[62, 41], [71, 48], [46, 34]]) {
  const context = await browser.newContext();
  const family = await context.newPage();
  await family.goto(`${SITE}/small`);
  await family.getByLabel("Sleeve").fill(String(sleeve));
  await family.getByLabel("Width").fill(String(width));
  await family.getByRole("button", { name: "Yes, put the size on a tag" }).click();
  await family.getByRole("button", { name: "Yes, put the size on a tag" }).waitFor({ state: "hidden" });
  await context.close();
}
await page.goto(`${SITE}/counter#sizes`);
await page.reload();
for (let i = 0; i < 3; i += 1) {
  const up = page.getByRole("button", { name: "Put it on the list" });
  await up.first().click();
  for (let wait = 0; wait < 40 && (await up.count()) > 2 - i; wait += 1) await page.waitForTimeout(100);
}
for (const [id, no] of Object.entries(NUMBERS)) {
  const { title, cm } = garments.find((one) => one.id === id);
  await page.goto(`${SITE}/counter#hang`);
  await page.reload();
  await page.locator("input[type=file]").setInputFiles(await onTheFloor(id));
  await page.getByLabel("What is it?").fill(title);
  await page.getByLabel(/^Sleeve/).fill(String(cm.sleeve));
  await page.getByLabel(/^Width/).fill(String(cm.width));
  await page.getByLabel(/^Back/).fill(String(cm.back));
  await page.getByLabel("Number on its tag").fill(String(no));
  await page.getByRole("button", { name: "Hang it up" }).click();
  await page.getByText(new RegExp(`${title} is number ${no}\\.`)).waitFor();
  console.log(no, title);
}
await page.getByRole("link", { name: "Make the pictures" }).click();
await page.getByRole("button", { name: /^Make 7 pictures$/ }).click();
await page.getByRole("heading", { name: "7 of 7 made" }).waitFor({ timeout: 60_000 * SLOW });
await page.getByRole("link", { name: "Check the pictures" }).click();
for (let left = 1; left <= 7; left += 1) {
  await page.getByText(`${left} of 7`).waitFor();
  await page.getByRole("button", { name: "It matches", exact: true }).click();
}
await page.waitForTimeout(500);
await browser.close();
console.log("the rail is dressed");
