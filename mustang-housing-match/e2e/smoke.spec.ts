import { test, expect, panelUrl } from "./extension";

test("side panel opens with the main sections", async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(panelUrl(extensionId));
  await expect(page.getByRole("tab", { name: "Home" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Match" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Saved" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Compare" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Preferences" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Help" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Roommates" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Saved" }).click();
  await expect(page.getByRole("heading", { name: "All your finds, one place" })).toBeVisible();
});
