import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { test, expect, panelUrl } from "./extension";

const shots = "/opt/cursor/artifacts";
mkdirSync(shots, { recursive: true });

test("a returning student skips onboarding and lands on the main view", async ({ context, extensionId }) => {
  const first = await context.newPage();
  await first.goto(panelUrl(extensionId));
  await expect(first.getByRole("heading", { name: "Welcome to Mustang Housing Match!" })).toBeVisible();
  await expect(first.getByRole("button", { name: "Get Started" })).toBeVisible();
  await first.screenshot({ path: `${shots}/01-first-run-onboarding.png`, fullPage: true });
  await first.getByRole("button", { name: "Skip for now" }).click();
  await expect(first.getByRole("button", { name: "Analyze Current Listing" })).toBeVisible();
  await first.close();

  const again = await context.newPage();
  await again.goto(panelUrl(extensionId));
  await expect(again.getByRole("button", { name: "Get Started" })).toHaveCount(0);
  await expect(again.getByRole("heading", { name: "Welcome Back" })).toBeVisible();
  await expect(again.getByText("0 saved listings")).toBeVisible();
  await expect(again.getByRole("button", { name: "View Saved Listings" })).toBeVisible();
  await expect(again.getByRole("button", { name: "Compare Properties" })).toBeVisible();
  await expect(again.getByRole("button", { name: "Edit Preferences" })).toBeVisible();
  await expect(again.getByRole("tab", { name: "Roommates" })).toHaveCount(0);
  await again.screenshot({ path: `${shots}/02-welcome-back.png`, fullPage: true });
});

test("floor plans are not duplicated, commute needs no keys, and ranks are unique", async ({ context, extensionId }) => {
  const listing = await context.newPage();
  await listing.goto("http://localhost:4173/apartments.html?mhm-source=apartments");
  const panel = await context.newPage();
  await panel.goto(panelUrl(extensionId));
  await panel.getByRole("button", { name: "Get Started" }).click();
  await panel.getByRole("combobox", { name: "Most important" }).selectOption("amenities");
  await panel.getByRole("combobox", { name: "Second" }).selectOption("commute");
  await panel.getByRole("combobox", { name: "Third" }).selectOption("lease");
  const fourth = panel.getByRole("combobox", { name: "Fourth" });
  await expect(fourth.locator("option[value='amenities']")).toHaveAttribute("disabled", "");
  await fourth.selectOption("cost");
  await panel.screenshot({ path: `${shots}/05-unique-ranks.png`, fullPage: true });

  await panel.getByLabel("Maximum monthly budget").fill("2000");
  await panel.getByRole("button", { name: "Save preferences" }).click();
  await panel.getByRole("button", { name: "Analyze Current Listing" }).click();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
  await expect(panel.getByRole("radio", { name: /Townhome A/ })).toHaveCount(1);
  await expect(panel.getByRole("radio", { name: /Townhome B/ })).toHaveCount(1);
  await expect(panel.getByLabel("Square feet")).toHaveValue("1312");
  await panel.screenshot({ path: `${shots}/03-floor-plans.png`, fullPage: true });

  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("img", { name: /Fit Score \d+ out of 100/ })).toBeVisible();
  await expect(panel.getByText(/Not available|straight-line|min/).first()).toBeVisible();
  await expect(panel.getByText(/doubled/)).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Retry" }).or(panel.getByText(/\d+ min/)).first()).toBeVisible();
  await panel.screenshot({ path: `${shots}/04-commute-no-keys.png`, fullPage: true });

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/src/options/index.html`);
  await expect(options.getByRole("heading", { name: "Commute" })).toBeVisible();
  await expect(options.locator("input")).toHaveCount(0);
  await options.screenshot({ path: `${shots}/08-options-no-keys.png`, fullPage: true });
});

test("notes are personal and the comparison PDF downloads", async ({ context, extensionId }) => {
  test.setTimeout(90_000);
  const listing = await context.newPage();
  await listing.goto("http://localhost:4173/zillow-home.html?mhm-source=zillow&kind=home");
  const panel = await context.newPage();
  await panel.goto(panelUrl(extensionId));
  await panel.getByRole("button", { name: "Skip for now" }).click();
  await panel.getByRole("button", { name: "Analyze Current Listing" }).click();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await panel.getByRole("button", { name: "Save listing" }).click();
  await expect(panel.getByText(/Saved to My housing list/)).toBeVisible();

  await panel.getByRole("tab", { name: "Saved" }).click();
  await panel.getByRole("button", { name: /870 Foothill Blvd/ }).first().click();
  await expect(panel.getByPlaceholder(/Add personal notes/)).toBeVisible();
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

  await panel.evaluate(() => {
    const input = document.querySelector("#include-notes") as HTMLInputElement | null;
    if (!input) throw new Error("missing notes checkbox");
    input.checked = true;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const [download] = await Promise.all([
    panel.waitForEvent("download"),
    panel.getByRole("button", { name: "Download comparison PDF" }).click(),
  ]);
  const file = await download.path();
  const pdf = await readFile(file!);
  expect(pdf.byteLength).toBeGreaterThan(400);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  const extracted = execFileSync("pdftotext", ["-layout", file!, "-"], { encoding: "utf8" });
  expect(extracted).toContain("Ask about the lease start date.");
  expect(extracted).toContain("Fit score");
  expect(extracted).not.toMatch(/roommate/i);
});
