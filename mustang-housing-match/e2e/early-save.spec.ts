import { execFileSync } from "node:child_process";
import { test, expect, panelUrl } from "./extension";

test("saving while the commute lookup is running still stores the route", async ({ context, extensionId }) => {
  const listingPage = await context.newPage();
  await listingPage.goto("http://localhost:4173/zillow-home.html?mhm-source=zillow&kind=home");
  const panel = await context.newPage();
  await panel.goto(panelUrl(extensionId));
  await panel.getByRole("button", { name: "Get Started" }).click();
  await panel.getByLabel("Maximum monthly budget").fill("1450");
  await panel.getByRole("combobox", { name: "Most important" }).selectOption("cost");
  await panel.getByRole("combobox", { name: "Second" }).selectOption("commute");
  await panel.getByRole("combobox", { name: "Third" }).selectOption("lease");
  await panel.getByRole("combobox", { name: "Fourth" }).selectOption("amenities");
  await panel.getByRole("button", { name: "Save preferences" }).click();
  await panel.evaluate(() => { (globalThis as { __MHM_COMMUTE_DELAY_MS?: number }).__MHM_COMMUTE_DELAY_MS = 1500; });
  await panel.getByRole("button", { name: "Analyze Current Listing" }).click();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByText("Calculating distance and commute")).toBeVisible();
  const save = panel.getByRole("button", { name: "Save listing" });
  await save.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await save.click();
  await expect(panel.getByText(/Saved to/)).toBeVisible();
  await expect(panel.getByText("Calculating distance and commute")).toHaveCount(0);

  await panel.getByRole("tab", { name: "Saved" }).click();
  await panel.getByRole("button", { name: /870 Foothill Blvd/ }).first().click();
  await expect(panel.getByText("Commute not calculated")).toHaveCount(0);
  await expect(panel.getByText(/\d+ min/).first()).toBeVisible();
  await panel.getByRole("button", { name: "Add to Compare" }).click();
  await panel.getByRole("button", { name: "← Back to saved" }).click();

  await panel.evaluate(() => { (globalThis as { __MHM_COMMUTE_DELAY_MS?: number }).__MHM_COMMUTE_DELAY_MS = 0; });
  const blank = await context.newPage();
  await blank.goto("http://localhost:4173/");
  await panel.bringToFront();
  await panel.getByRole("tab", { name: "Match" }).click();
  await panel.getByRole("button", { name: "Analyze another listing" }).click();
  await panel.getByRole("button", { name: "Add listing manually" }).click();
  await panel.getByLabel("Address").fill("124 Hathway Ave, San Luis Obispo");
  await panel.getByLabel("Monthly rent").fill("1320");
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await panel.getByRole("button", { name: "Save listing" }).click();
  await expect(panel.getByText(/Saved to/)).toBeVisible();
  await panel.getByRole("tab", { name: "Saved" }).click();
  await panel.getByRole("button", { name: /124 Hathway Ave/ }).first().click();
  await panel.getByRole("button", { name: "Add to Compare" }).click();
  await panel.getByRole("tab", { name: "Compare" }).click();
  await expect(panel.getByText("2-listing comparison")).toBeVisible();
  const downloadButton = panel.getByRole("button", { name: "Download comparison PDF" });
  await downloadButton.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const [download] = await Promise.all([
    panel.waitForEvent("download"),
    downloadButton.click(),
  ]);
  const extracted = execFileSync("pdftotext", ["-layout", (await download.path())!, "-"], { encoding: "utf8" });
  expect(extracted).toMatch(/Commute \(bike\): \d+ min/);
  expect(extracted).not.toMatch(/doubled/);
});
