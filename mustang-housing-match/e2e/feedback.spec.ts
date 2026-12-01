import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { test, expect, panelUrl } from "./extension";

const shots = "/opt/cursor/artifacts";
mkdirSync(shots, { recursive: true });

test("a returning student skips onboarding and lands on the main view", async ({ context, extensionId }) => {
  const first = await context.newPage();
  await first.goto(panelUrl(extensionId));
  await expect(first.getByRole("button", { name: "Set my preferences" })).toBeVisible();
  await first.screenshot({ path: `${shots}/01-first-run-onboarding.png`, fullPage: true });
  await first.getByRole("button", { name: "Skip for now" }).click();
  await expect(first.getByRole("button", { name: "Edit preferences" })).toBeVisible();
  await first.close();

  const again = await context.newPage();
  await again.goto(panelUrl(extensionId));
  await expect(again.getByRole("button", { name: "Set my preferences" })).toHaveCount(0);
  await expect(again.getByText("Welcome back")).toBeVisible();
  await expect(again.getByRole("tab", { name: "Roommates" })).toHaveCount(0);
  await again.screenshot({ path: `${shots}/02-welcome-back.png`, fullPage: true });
});

test("floor plans are not duplicated, commute needs no keys, and ranks are unique", async ({ context, extensionId }) => {
  const listing = await context.newPage();
  await listing.goto("http://localhost:4173/apartments.html?mhm-source=apartments");
  const panel = await context.newPage();
  await panel.goto(panelUrl(extensionId));
  await panel.getByRole("button", { name: "Set my preferences" }).click();

  const cost = panel.getByRole("radiogroup", { name: "Cost rank" });
  const amenities = panel.getByRole("radiogroup", { name: "Amenities rank" });
  await expect(cost.getByRole("radio", { name: "1", exact: true })).toHaveAttribute("aria-checked", "true");
  await amenities.getByRole("radio", { name: "1", exact: true }).click();
  await expect(amenities.getByRole("radio", { name: "1", exact: true })).toHaveAttribute("aria-checked", "true");
  await expect(cost.getByRole("radio", { name: "1", exact: true })).toHaveAttribute("aria-checked", "false");
  await expect(cost.getByRole("radio", { name: "4", exact: true })).toHaveAttribute("aria-checked", "true");
  await panel.screenshot({ path: `${shots}/05-unique-ranks.png`, fullPage: true });

  await panel.getByLabel("Maximum monthly budget").fill("2000");
  await panel.getByRole("button", { name: "Save preferences" }).click();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
  await expect(panel.getByRole("radio", { name: /Townhome A/ })).toHaveCount(1);
  await expect(panel.getByRole("radio", { name: /Townhome B/ })).toHaveCount(1);
  await expect(panel.getByLabel("Square feet")).toHaveValue("1312");
  await panel.screenshot({ path: `${shots}/03-floor-plans.png`, fullPage: true });

  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("img", { name: /Fit Score \d+ out of 100/ })).toBeVisible();
  await expect(panel.getByText(/\d+ min/).first()).toBeVisible();
  await expect(panel.getByText(/No API key is required/)).toBeVisible();
  await panel.screenshot({ path: `${shots}/04-commute-no-keys.png`, fullPage: true });

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/src/options/index.html`);
  await expect(options.getByRole("heading", { name: "Commute" })).toBeVisible();
  await expect(options.locator("input")).toHaveCount(0);
  await options.screenshot({ path: `${shots}/08-options-no-keys.png`, fullPage: true });
});

test("notes are personal and the comparison PDF downloads", async ({ context, extensionId }) => {
  const listing = await context.newPage();
  await listing.goto("http://localhost:4173/zillow-home.html?mhm-source=zillow&kind=home");
  const panel = await context.newPage();
  await panel.goto(panelUrl(extensionId));
  await panel.getByRole("button", { name: "Skip for now" }).click();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await panel.getByRole("button", { name: "Save listing" }).click();
  await expect(panel.getByText(/Saved to My housing list/)).toBeVisible();

  await panel.getByRole("tab", { name: "Saved" }).click();
  await panel.getByRole("button", { name: /870 Foothill Blvd/ }).first().click();
  await expect(panel.getByPlaceholder("Add a note")).toBeVisible();
  await expect(panel.getByText(/roommate/i)).toHaveCount(0);
  await panel.getByLabel("New note").fill("Ask about the lease start date.");
  await panel.getByRole("button", { name: "Add note" }).click();
  await expect(panel.getByText("Ask about the lease start date.")).toBeVisible();
  await panel.screenshot({ path: `${shots}/06-personal-notes.png`, fullPage: true });
  await panel.getByRole("button", { name: "Add to Compare" }).click();

  const other = await context.newPage();
  await other.goto("http://localhost:4173/");
  await panel.bringToFront();
  await panel.getByRole("button", { name: "← Back to saved" }).click();
  await panel.getByRole("tab", { name: "Match" }).click();
  await panel.getByRole("button", { name: "Analyze another listing" }).click();
  await panel.getByRole("button", { name: "Add listing manually" }).click();
  await panel.getByLabel("Address").fill("124 Hathway Ave, San Luis Obispo");
  await panel.getByLabel("Monthly rent").fill("1320");
  await panel.getByLabel("Bedrooms").fill("4");
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await panel.getByRole("button", { name: "Save listing" }).click();
  await panel.getByRole("tab", { name: "Saved" }).click();
  await panel.getByRole("button", { name: /124 Hathway Ave/ }).first().click();
  await panel.getByRole("button", { name: "Add to Compare" }).click();
  await panel.getByRole("tab", { name: "Compare" }).click();
  await expect(panel.getByText("Score breakdown")).toBeVisible();
  await expect(panel.getByText("Ask about the lease start date.")).toBeVisible();
  await expect(panel.getByText(/roommate/i)).toHaveCount(0);
  await panel.getByText("Square feet").scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `${shots}/07-comparison-report.png` });
  await panel.getByRole("button", { name: "Download comparison PDF" }).scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `${shots}/07b-comparison-download.png` });

  const [download] = await Promise.all([
    panel.waitForEvent("download"),
    panel.getByRole("button", { name: "Download comparison PDF" }).click(),
  ]);
  const file = await download.path();
  const pdf = await readFile(file!);
  expect(pdf.byteLength).toBeGreaterThan(400);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.toString("latin1")).toContain("Ask about the lease start date.");
});
