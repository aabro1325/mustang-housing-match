import { test, expect, panelUrl } from "./extension";

// Fixture/local build: the local sharing provider keeps lists in chrome.storage.local, so joining is single-browser.
test("save a listing and see it on Saved", async ({ context, extensionId }) => {
  const listingPage = await context.newPage();
  await listingPage.goto("http://localhost:4173/zillow-home.html?mhm-source=zillow&kind=home");
  await expect(listingPage).toHaveTitle(/.+/);

  const panel = await context.newPage();
  await panel.goto(panelUrl(extensionId));
  await panel.getByRole("button", { name: "Get Started" }).click();
  await panel.getByLabel("Maximum monthly budget").fill("1450");
  await panel.getByRole("combobox", { name: "Most important" }).selectOption("cost");
  await panel.getByRole("combobox", { name: "Second" }).selectOption("commute");
  await panel.getByRole("combobox", { name: "Third" }).selectOption("lease");
  await panel.getByRole("combobox", { name: "Fourth" }).selectOption("amenities");
  await panel.getByRole("button", { name: "Save preferences" }).click();
  await panel.getByRole("button", { name: "Analyze Current Listing" }).click();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
  await panel.getByRole("button", { name: "Analyze listing" }).click();
  await expect(panel.getByRole("img", { name: /Fit Score \d+ out of 100/ })).toBeVisible();
  await panel.getByRole("button", { name: "Save listing" }).click();
  await expect(panel.getByText(/Saved to My housing list/)).toBeVisible();

  // Saved tab: the card shows the score tag, the address, and leads to a read-only Scorecard.
  await panel.getByRole("tab", { name: "Saved" }).click();
  await expect(panel.getByRole("heading", { name: "All your finds, one place" })).toBeVisible();
  const card = panel.getByRole("article", { name: /870 Foothill Blvd/ });
  await expect(card).toBeVisible();
  await expect(card.getByText(/\d+ · (Strong|Solid|Weak) match/)).toBeVisible();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await panel.screenshot({ path: "test-results/saved.png", fullPage: true });
  await card.getByRole("button", { name: /870 Foothill Blvd/ }).first().click();
  await expect(panel.getByText("Saved listing")).toBeVisible();
  await expect(panel.getByRole("img", { name: /Fit Score \d+ out of 100/ })).toBeVisible();
  await panel.getByRole("button", { name: "← Back to saved" }).click();

  // Remove with confirmation → empty state.
  await card.getByRole("button", { name: /^Remove 870/ }).click();
  await card.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(panel.getByText("Nothing saved yet")).toBeVisible();
  await expect(panel.getByRole("tab", { name: "Roommates" })).toHaveCount(0);
});
