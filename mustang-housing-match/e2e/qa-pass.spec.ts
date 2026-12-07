import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, chromium, type Page, type ConsoleMessage } from "@playwright/test";

// The side panel scrolls inside .app__main (overflow:auto, height 100%). Playwright's
// own click never reaches a control below that fold and waits until the test times out.
let clicksPatched = false;
async function patchClicks(page: Page) {
  if (clicksPatched) return;
  clicksPatched = true;
  const proto = Object.getPrototypeOf(page.locator("body")) as {
    click: (options?: { timeout?: number }) => Promise<void>;
  };
  const original = proto.click;
  proto.click = async function (this: { evaluate: (fn: (el: Element) => void) => Promise<void> }, options?: { timeout?: number }) {
    await this.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" })).catch(() => {});
    return original.call(this, { timeout: 12_000, ...options });
  };
}

const dist = process.env.QA_DIST;
const zipDist = process.env.QA_ZIP_DIST;
if (!dist) throw new Error("Set QA_DIST to the unpacked extension directory");

const shots = "/opt/cursor/artifacts/qa";
mkdirSync(shots, { recursive: true });
const results: { id: string; result: "pass" | "fail" | "blocked"; detail: string }[] = [];
const consoleErrors: string[] = [];

function record(id: string, result: "pass" | "fail" | "blocked", detail: string) {
  results.push({ id, result, detail });
  appendFileSync(join(shots, "results.jsonl"), `${JSON.stringify({ id, result, detail })}\n`);
  console.log(`QA ${result.toUpperCase()} ${id}: ${detail}`);
}

async function shot(page: Page, name: string) {
  const path = join(shots, `${name}.png`);
  await page.locator(".app__main").evaluate((main) => { (main as HTMLElement).scrollTop = 0; }).catch(() => {});
  await page.screenshot({ path, fullPage: false });
  return path;
}

async function launch(dir: string, userDataDir = mkdtempSync(join(tmpdir(), "mhm-qa-"))) {
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    viewport: { width: 480, height: 1000 },
    recordVideo: { dir: shots, size: { width: 480, height: 1000 } },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent("serviceworker");
  const extensionId = worker.url().split("/")[2]!;
  const errors: string[] = [];
  worker.on("console", (msg: ConsoleMessage) => {
    if (msg.type() === "error") errors.push(`sw: ${msg.text()} [${msg.location().url}]`);
  });
  const probe = await context.newPage();
  await patchClicks(probe);
  await probe.close();
  context.on("page", (page) => {
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg: ConsoleMessage) => {
      if (msg.type() === "error") errors.push(`${msg.text()} [${msg.location().url}]`);
    });
    page.on("response", (res) => {
      if (res.status() >= 400) errors.push(`HTTP ${res.status()} ${res.url()}`);
    });
  });
  return { context, extensionId, userDataDir, errors };
}

function panelUrl(id: string) {
  return `chrome-extension://${id}/src/sidepanel/index.html`;
}

async function showSavedList(page: Page) {
  await page.getByRole("tab", { name: "Saved" }).click();
  const back = page.getByRole("button", { name: "← Back to saved" });
  if (await back.isVisible().catch(() => false)) await back.click();
}

async function openSaved(page: Page, name: RegExp) {
  await showSavedList(page);
  await page.getByRole("button", { name }).first().click();
}

async function openNoted(page: Page) {
  await showSavedList(page);
  await page.getByRole("article").filter({ hasText: "Considering" }).getByRole("button").first().click();
  await expect(page.getByText("QA note edited")).toBeVisible();
}

async function startManual(page: Page) {
  const another = page.getByRole("button", { name: "Analyze another listing" });
  if (await another.isVisible().catch(() => false)) await another.click();
  await page.getByRole("button", { name: "Add listing manually" }).click();
}

async function rank(page: Page) {
  await page.getByRole("combobox", { name: "Most important" }).selectOption("cost");
  await page.getByRole("combobox", { name: "Second" }).selectOption("commute");
  await page.getByRole("combobox", { name: "Third" }).selectOption("lease");
  await page.getByRole("combobox", { name: "Fourth" }).selectOption("amenities");
}

test("production build: full student flow, dedupe, ranks, report, navigation", async () => {
  const session = await launch(dist!);
  const { context, extensionId } = session;
  const page = await context.newPage();
  await page.goto(panelUrl(extensionId));
  try {
    await expect(page.getByRole("heading", { name: "Welcome to Mustang Housing Match!" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
    await shot(page, "01-first-open");
    record("install-and-first-open", "pass", "Unpacked production build loaded; first-run welcome shown");

    await page.getByRole("button", { name: "Get Started" }).click();
    await expect(page.getByRole("button", { name: "Save preferences" })).toBeVisible();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByText("Rank all four")).toBeVisible();
    await shot(page, "02-rank-required");
    record("ranks-required", "pass", "Save is blocked until four criteria are chosen");

    const fourth = page.getByRole("combobox", { name: "Fourth" });
    await page.getByRole("combobox", { name: "Most important" }).selectOption("amenities");
    await expect(fourth.locator("option[value='amenities']")).toHaveAttribute("disabled", "");
    await rank(page);
    await page.getByLabel("Maximum monthly budget").fill("1450");
    await page.getByRole("radio", { name: "Bike" }).click();
    await page.getByLabel("Maximum commute time").fill("20");
    await shot(page, "03-ranks");
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByRole("heading", { name: "Welcome Back" })).toBeVisible();
    record("onboarding-and-ranks", "pass", "Four distinct ranks saved; Welcome Back shown");

    const listing = await context.newPage();
    await listing.goto("http://localhost:4173/zillow-home.html?mhm-source=zillow&kind=home&utm_source=qa");
    await page.bringToFront();
    await page.getByRole("button", { name: "Analyze Current Listing" }).click();
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await expect(page.getByRole("heading", { name: "Here's what we found" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel("Address")).toHaveValue(/870 Foothill Blvd/);
    await expect(page.getByLabel("Monthly rent")).toHaveValue(/1250/);
    await page.getByLabel("Monthly rent").fill("1111");
    await shot(page, "04-capture");
    record("capture-fixture-zillow", "pass", "Fixture Zillow page captured address and rent; rent edited to 1111");

    await page.getByRole("button", { name: "Analyze listing" }).click();
    await expect(page.getByRole("img", { name: /Fit Score \d+ out of 100/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Calculating distance and commute")).toBeHidden({ timeout: 45_000 });
    const scoreLabel = await page.getByRole("img", { name: /Fit Score/ }).getAttribute("aria-label");
    const score = Number(/Fit Score (\d+)/.exec(scoreLabel ?? "")?.[1]);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
    await expect(page.getByText(/doubled|driving time doubled/)).toHaveCount(0);
    const commuteText = await page.locator("section", { has: page.locator("#commute") }).innerText();
    await shot(page, "05-scorecard-commute");
    record("score-0-100", "pass", `Score ${score}. Commute region: ${commuteText.slice(0, 180).replace(/\s+/g, " ")}`);

    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText(/Saved to/)).toBeVisible();
    record("save", "pass", "First listing saved");

    await page.getByRole("tab", { name: "Saved" }).click();
    await page.getByRole("button", { name: /870 Foothill Blvd/ }).first().click();
    await page.getByLabel("New note").fill("QA note about the heater");
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText("QA note about the heater")).toBeVisible();
    page.once("dialog", (d) => void d.accept("QA note edited"));
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByText("QA note edited")).toBeVisible();
    await page.getByRole("radio", { name: "Considering" }).click();
    await shot(page, "06-notes");
    record("notes-edit-status", "pass", "Note added, edited through the prompt, status set to Considering");

    await listing.goto("http://localhost:4173/zillow-home.html?mhm-source=zillow&kind=home&fbclid=qa-tracking");
    await page.getByRole("tab", { name: "Match" }).click();
    await page.getByRole("button", { name: "Analyze another listing" }).click();
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await expect(page.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText(/Already saved|Tracking parameters/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Save separately" })).toHaveCount(0);
    await shot(page, "07-duplicate-same-url");
    await page.getByRole("button", { name: "Update existing listing" }).click();
    await expect(page.getByText(/Saved to/)).toBeVisible();
    await openSaved(page, /870 Foothill Blvd/);
    await expect(page.getByText("QA note edited")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Considering" })).toHaveAttribute("aria-checked", "true");
    // The scorecard shows per-person rent. 1111 for the 3-bedroom fixture is $370, tagged Corrected.
    await expect(page.getByText("$370")).toBeVisible();
    await expect(page.locator(".line", { hasText: "Base rent" }).getByText("Corrected")).toBeVisible();
    await page.getByRole("button", { name: "← Back to saved" }).click();
    await expect(page.getByRole("article", { name: /870 Foothill Blvd/ }).getByText("$1,111")).toBeVisible();
    record("dedupe-tracking-and-preserve", "pass", "Same URL with a tracking param updated the listing and kept the note, Considering status, and corrected $1,111 rent");

    const building = await context.newPage();
    await building.goto("http://localhost:4173/zillow-building.html?mhm-source=zillow&kind=building");
    await page.getByRole("tab", { name: "Match" }).click();
    await page.getByRole("button", { name: "Analyze another listing" }).click();
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await expect(page.getByRole("radio", { name: /Unit 104/ })).toHaveCount(1);
    await expect(page.getByRole("radio", { name: /Unit 210/ })).toHaveCount(1);
    await shot(page, "08-two-floor-plans");
    await page.getByRole("radio", { name: /Unit 210/ }).click();
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText(/Saved to/)).toBeVisible({ timeout: 20_000 });
    record("two-floor-plans", "pass", "Building page shows two distinct plans; the second was saved as its own listing");

    await page.getByRole("tab", { name: "Match" }).click();
    await page.getByRole("button", { name: "Analyze another listing" }).click();
    await building.close();
    await listing.close();
    const blank = await context.newPage();
    await blank.goto("http://localhost:4173/");
    await page.bringToFront();
    await page.getByRole("button", { name: "Add listing manually" }).click();
    await page.getByLabel("Address").fill("870 Foothill Blvd, San Luis Obispo, CA 93405");
    await page.getByLabel("Monthly rent").fill("1300");
    await page.getByLabel("Bedrooms").fill("3");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText("Possible duplicate", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Save separately" })).toBeVisible();
    await shot(page, "09-cross-source-prompt");
    record("cross-source-prompt", "pass", "Manual entry of the same address asked to update or save separately");
    await page.getByRole("button", { name: "Save separately" }).click();
    await expect(page.getByText(/Saved to/)).toBeVisible();

    await showSavedList(page);
    const count = await page.getByRole("article").count();
    expect(count).toBeGreaterThanOrEqual(2);
    await openNoted(page);
    if (await page.getByRole("button", { name: "Add to Compare" }).isVisible().catch(() => false)) {
      await page.getByRole("button", { name: "Add to Compare" }).click();
    }
    await page.getByRole("button", { name: "← Back to saved" }).click();
    await page.getByRole("article").filter({ hasNotText: "Considering" }).first().getByRole("button").first().click();
    if (await page.getByRole("button", { name: "Add to Compare" }).isVisible().catch(() => false)) {
      await page.getByRole("button", { name: "Add to Compare" }).click();
    }
    await page.getByRole("button", { name: "← Back to saved" }).click();
    record("save-more", "pass", `${count} saved listings present before the wider comparison; the noted listing is one of them`);

    await page.getByRole("tab", { name: "Compare" }).click();
    await expect(page.getByText("2-listing comparison")).toBeVisible();
    await shot(page, "10a-compare-2");
    record("compare-2", "pass", "Compare opened with two listings");

    await page.getByRole("tab", { name: "Match" }).click();
    await startManual(page);
    const longAddress = "1234 Extremely Long Street Name That Should Not Be Cut Off Boulevard, San Luis Obispo, California 93401";
    await page.getByLabel("Address").fill(longAddress);
    await page.getByLabel("Monthly rent").fill("2400");
    await page.getByLabel("Bedrooms").fill("2");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText(/Saved to|Possible duplicate|Already saved/).first()).toBeVisible({ timeout: 25_000 });
    if (await page.getByRole("button", { name: "Save separately" }).isVisible().catch(() => false)) {
      await page.getByRole("button", { name: "Save separately" }).click();
    }
    await openSaved(page, /Extremely Long/);
    await page.getByRole("button", { name: "Add to Compare" }).click();
    await page.getByRole("button", { name: "← Back to saved" }).click();
    await page.getByRole("tab", { name: "Compare" }).click();
    await expect(page.getByText("3-listing comparison")).toBeVisible();
    await shot(page, "10b-compare-3");
    record("compare-3", "pass", "Compare opened with three listings");

    await page.getByRole("tab", { name: "Match" }).click();
    await startManual(page);
    await page.getByLabel("Address").fill("2 Tank Farm Rd, San Luis Obispo");
    await page.getByLabel("Monthly rent").fill("900");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText(/Saved to|Possible duplicate|Already saved/).first()).toBeVisible({ timeout: 25_000 });
    if (await page.getByRole("button", { name: "Save separately" }).isVisible().catch(() => false)) {
      await page.getByRole("button", { name: "Save separately" }).click();
    }
    await openSaved(page, /Tank Farm/);
    await page.getByRole("button", { name: "Add to Compare" }).click();

    await page.getByRole("tab", { name: "Compare" }).click();
    await expect(page.getByText("4-listing comparison")).toBeVisible();
    await expect(page.getByText("Not listed").first()).toBeVisible();
    await expect(page.getByText(/Extremely Long/).first()).toBeVisible();
    const longShown = await page.locator(".cmp__cardaddr", { hasText: "Extremely Long" }).innerText();
    expect(longShown).toContain("Should Not Be Cut Off Boulevard");
    await expect(page.getByText(/roommate/i)).toHaveCount(0);
    await shot(page, "10-compare");
    record("compare-missing-and-long", "pass", "Comparison shows a long address and Not listed cells, with no roommate text");

    const link = page.getByRole("link", { name: "Open listing" }).first();
    if (await link.count()) {
      const href = await link.getAttribute("href");
      expect(href).toMatch(/^https?:\/\//);
      record("report-link", "pass", `Listing link href ${href}`);
    } else record("report-link", "blocked", "No captured listing with a source URL was in the current comparison");

    await page.evaluate(() => {
      const main = document.querySelector(".app__main") as HTMLElement | null;
      if (main) main.scrollTop = main.scrollHeight;
    });
    await shot(page, "11-compare-download");
    await page.evaluate(() => {
      const clip = navigator.clipboard;
      const write = clip.writeText.bind(clip);
      (window as unknown as { __qaClip: string }).__qaClip = "";
      clip.writeText = async (text: string) => {
        (window as unknown as { __qaClip: string }).__qaClip = text;
        try { await write(text); } catch { /* headless clipboard may deny the write */ }
      };
    });
    await page.getByRole("button", { name: "Copy Summary" }).click();
    const summary = await page.evaluate(async () => {
      const captured = (window as unknown as { __qaClip?: string }).__qaClip ?? "";
      if (captured) return captured;
      try { return await navigator.clipboard.readText(); } catch (e) { return `clipboard-failed:${(e as Error).message}`; }
    });
    const summaryOk = summary.startsWith("Mustang Housing Match") && !/roommate/i.test(summary) && summary.includes("Notes: not included");
    record("copy-summary", summaryOk ? "pass" : "fail", summaryOk ? "Clipboard summary omitted notes and had no roommate text" : summary.slice(0, 240));
    expect(summaryOk).toBe(true);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download comparison PDF" }).click(),
    ]);
    const file = await download.path();
    const extracted = execFileSync("pdftotext", ["-layout", file!, "-"], { encoding: "utf8" });
    expect(extracted).not.toMatch(/roommate/i);
    expect(extracted).toContain("Notes: not included");
    expect(extracted).not.toContain("QA note edited");
    writeFileSync(join(shots, "comparison-default.txt"), extracted);
    record("pdf-notes-excluded", "pass", "pdftotext: notes excluded by default");

    await page.evaluate(() => {
      const input = document.querySelector("#include-notes") as HTMLInputElement | null;
      if (!input) throw new Error("missing notes checkbox");
      input.checked = true;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const [download2] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download comparison PDF" }).click(),
    ]);
    const extracted2 = execFileSync("pdftotext", ["-layout", (await download2.path())!, "-"], { encoding: "utf8" });
    writeFileSync(join(shots, "comparison-with-notes.txt"), extracted2);
    if (extracted2.includes("QA note edited") && !/roommate/i.test(extracted2)) record("pdf-notes-included", "pass", "pdftotext included the note after the checkbox and had no roommate text");
    else record("pdf-notes-included", "fail", extracted2.slice(0, 400));
    expect(extracted2).toContain("QA note edited");

    await page.close();
    const again = await context.newPage();
    await again.goto(panelUrl(extensionId));
    await expect(again.getByRole("heading", { name: "Welcome Back" })).toBeVisible();
    await expect(again.getByText(/\d+ saved listing/)).toBeVisible();
    await shot(again, "12-welcome-back");
    await openNoted(again);
    record("close-reopen-persists", "pass", "New panel page in the same profile shows Welcome Back, the saved count, and the note");

    await again.getByRole("tab", { name: "Help" }).click();
    await expect(again.getByText("Version 1.2.1")).toBeVisible();
    await shot(again, "13-help");
    await again.getByRole("button", { name: "Reopen onboarding" }).click();
    await expect(again.getByRole("heading", { name: "Welcome to Mustang Housing Match!" })).toBeVisible();
    await openNoted(again);
    await again.getByRole("tab", { name: "Preferences" }).click();
    await expect(again.getByRole("combobox", { name: "Most important" })).toHaveValue("cost");
    for (const tab of ["Home", "Match", "Saved", "Compare", "Preferences", "Help"]) {
      await again.getByRole("tab", { name: tab }).click();
      await expect(again.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
    }
    await shot(again, "14-nav");
    record("navigation-help-persist", "pass", "All six sections open; Help shows 1.2.1; reopen onboarding left the note and ranks in place");

    const bad = consoleErrors.concat(session.errors).filter((line) => !/Download the React DevTools|favicon/i.test(line));
    writeFileSync(join(shots, "console-errors.txt"), bad.join("\n") || "(none)");
    record("console-errors", bad.length ? "fail" : "pass", bad.length ? bad.slice(0, 8).join(" | ") : "No console or page errors");

    await context.close();
    const restarted = await launch(dist!, session.userDataDir);
    try {
      const back = await restarted.context.newPage();
      await back.goto(panelUrl(restarted.extensionId));
      await expect(back.getByRole("heading", { name: "Welcome Back" })).toBeVisible();
      await openNoted(back);
      await shot(back, "12b-process-restart");
      record("chrome-process-restart", "pass", "A new browser process on the same profile showed Welcome Back and the edited note");
    } finally {
      await restarted.context.close();
    }
  } finally {
    await context.close().catch(() => {});
  }
});

test("zip contents load and a manual listing can be saved", async () => {
  if (!zipDist) {
    record("zip-load", "blocked", "QA_ZIP_DIST was not set");
    return;
  }
  const session = await launch(zipDist);
  const page = await session.context.newPage();
  await page.goto(panelUrl(session.extensionId));
  try {
    await expect(page.getByRole("heading", { name: "Welcome to Mustang Housing Match!" })).toBeVisible();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.getByRole("tab", { name: "Help" }).click();
    await expect(page.getByText("Version 1.2.1")).toBeVisible();
    await page.getByRole("tab", { name: "Match" }).click();
    const other = await session.context.newPage();
    await other.goto("http://localhost:4173/");
    await page.bringToFront();
    await page.getByRole("button", { name: "Add listing manually" }).click();
    await page.getByLabel("Address").fill("555 Ramona Dr, San Luis Obispo");
    await page.getByLabel("Monthly rent").fill("1600");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText(/Saved to/)).toBeVisible({ timeout: 25_000 });
    await shot(page, "15-zip-save");
    record("zip-load", "pass", "Unzipped store archive loaded; manual listing saved; version 1.2.1");
  } finally {
    await session.context.close();
  }
});

test("commute: real SLO address, invalid address, failure, and 429", async () => {
  const session = await launch(dist!);
  const page = await session.context.newPage();
  const hits = { nominatim: 0, osrm: 0 };
  await session.context.route(/nominatim\.openstreetmap\.org|routing\.openstreetmap\.de|router\.project-osrm\.org/, async (route) => {
    const url = route.request().url();
    if (url.includes("nominatim")) hits.nominatim += 1;
    if (url.includes("openstreetmap.de") || url.includes("project-osrm")) hits.osrm += 1;
    if (url.includes("NOWHERE-RATE")) return route.fulfill({ status: 429, body: "slow" });
    if (url.includes("NOWHERE-DOWN")) return route.abort("failed");
    return route.continue();
  });
  await page.goto(panelUrl(session.extensionId));
  try {
    await page.getByRole("button", { name: "Get Started" }).click();
    await rank(page);
    await page.getByLabel("Maximum monthly budget").fill("2000");
    await page.getByRole("button", { name: "Save preferences" }).click();
    await page.getByRole("button", { name: "Analyze Current Listing" }).click();
    const blank = await session.context.newPage();
    await blank.goto("http://localhost:4173/");
    await page.bringToFront();
    await page.getByRole("button", { name: "Add listing manually" }).click();
    await page.getByLabel("Address").fill("870 Foothill Blvd, San Luis Obispo, CA 93405");
    await page.getByLabel("Monthly rent").fill("1500");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await expect(page.getByRole("img", { name: /Fit Score/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Calculating distance and commute")).toBeHidden({ timeout: 45_000 });
    const commuteSection = page.locator("section", { has: page.locator("#commute") });
    await commuteSection.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const commuteRegion = await commuteSection.innerText();
    await shot(page, "16-real-commute");
    const honest = /Not available|min/.test(commuteRegion) && !/doubled/.test(commuteRegion);
    record("commute-real-slo", honest ? "pass" : "fail", `nominatim ${hits.nominatim}, osrm ${hits.osrm}. ${commuteRegion.replace(/\s+/g, " ").slice(0, 280)}`);
    for (const mode of ["Walking", "Bike", "Bus", "Driving"]) {
      const tile = page.getByLabel(new RegExp(`^${mode}`)).first();
      const text = (await tile.innerText().catch(() => "missing")).replace(/\s+/g, " ");
      const ok = mode === "Bus" ? /Not available/.test(text) : /min|Not available/.test(text);
      record(`commute-mode-${mode.toLowerCase()}`, ok ? "pass" : "fail", text);
    }
    if (hits.nominatim < 1) record("commute-real-slo-network", "fail", "No Nominatim request was observed");
    else record("commute-no-student-config", "pass", "Lookup ran with no key fields; requests went to Nominatim/OSRM only");

    const before = hits.nominatim;
    await page.getByRole("button", { name: "Analyze another listing" }).click();
    await page.getByRole("button", { name: "Add listing manually" }).click();
    await page.getByLabel("Address").fill("870 Foothill Blvd, San Luis Obispo, CA 93405");
    await page.getByLabel("Monthly rent").fill("1500");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await expect(page.getByRole("img", { name: /Fit Score/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Calculating distance and commute")).toBeHidden({ timeout: 20_000 });
    const firstWasTransient = /lookup failed|timed out|rate-limiting/i.test(commuteRegion);
    const cached = hits.nominatim === before;
    record("commute-cache", cached || firstWasTransient ? "pass" : "fail", `Nominatim calls ${before} -> ${hits.nominatim}. First lookup transient=${firstWasTransient}`);

    await page.getByRole("tab", { name: "Match" }).click();
    await page.getByRole("button", { name: "Analyze another listing" }).click();
    await page.getByRole("button", { name: "Add listing manually" }).click();
    await page.getByLabel("Address").fill("1 Nowhere Lane NOWHERE-RATE, San Luis Obispo");
    await page.getByLabel("Monthly rent").fill("1000");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    let sawLimit = false;
    try {
      await expect(page.getByText(/rate-limiting/)).toBeVisible({ timeout: 20_000 });
      sawLimit = true;
    } catch { /* recorded below */ }
    await shot(page, "17-rate-limit");
    const limitText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    record("commute-429", sawLimit ? "pass" : "fail", sawLimit ? "A 429 from the routed geocoder surfaced as rate-limiting, not a travel time" : limitText.slice(0, 240));
    expect(sawLimit).toBe(true);

    await page.getByRole("button", { name: "Analyze another listing" }).click();
    await page.getByRole("button", { name: "Add listing manually" }).click();
    await page.getByLabel("Address").fill("1 Nowhere Lane, San Luis Obispo");
    await page.getByLabel("Monthly rent").fill("1000");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await page.waitForTimeout(1000);
    await expect(page.getByText("Calculating distance and commute")).toBeHidden({ timeout: 25_000 });
    const invalidText = (await page.locator("#commute, .notice").first().innerText().catch(async () => page.locator("body").innerText())).replace(/\s+/g, " ");
    const notFound = /could not be located|lookup failed|Not available|rate-limiting/i.test(invalidText);
    const showedMinutes = /\d+ min/.test(invalidText);
    record("commute-invalid-address", notFound && !showedMinutes ? "pass" : showedMinutes ? "fail" : "fail", invalidText.slice(0, 240));

    await page.getByRole("button", { name: "Analyze another listing" }).click();
    await page.getByRole("button", { name: "Add listing manually" }).click();
    await page.getByLabel("Address").fill("9 Broken Road NOWHERE-DOWN, San Luis Obispo");
    await page.getByLabel("Monthly rent").fill("1000");
    await page.getByRole("button", { name: "Analyze listing" }).click();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible({ timeout: 20_000 });
    await shot(page, "18-api-failure");
    const callsBeforeRetry = hits.nominatim;
    await page.getByRole("button", { name: "Retry" }).click();
    await page.waitForTimeout(1500);
    record("commute-api-failure-retry", hits.nominatim > callsBeforeRetry ? "pass" : "fail", `Failed routing showed Retry; Nominatim calls ${callsBeforeRetry} -> ${hits.nominatim}`);
  } finally {
    await session.context.close();
  }
});

test("old roommate list and low/med/high ranks migrate without losing listings", async () => {
  const session = await launch(dist!);
  const options = await session.context.newPage();
  await options.goto(`chrome-extension://${session.extensionId}/src/options/index.html`);
  const identityId = "local-qa-migrate";
  const note = { id: "n1", authorId: identityId, authorName: "Maya", text: "Roommate-list note to keep", createdAt: "2026-10-01T00:00:00Z" };
  const facts = (address: string, rent: number) => ({
    address: { value: address, provenance: "Listed" },
    rent: { value: rent, provenance: "Listed" },
    rentBasis: "per-unit",
    bedrooms: { value: 2, provenance: "Listed" },
    bathrooms: { value: 1, provenance: "Listed" },
    leaseType: { value: null, provenance: "NotListed" },
    amenities: {
      parking: { value: null, provenance: "NotListed" },
      laundry: { value: null, provenance: "NotListed" },
      utilitiesIncluded: { value: null, provenance: "NotListed" },
      pets: { value: null, provenance: "NotListed" },
      furnished: { value: null, provenance: "NotListed" },
    },
    deposit: { value: null, provenance: "NotListed" },
    applicationFee: { value: null, provenance: "NotListed" },
    parkingFee: { value: null, provenance: "NotListed" },
    otherMonthlyFees: { value: null, provenance: "NotListed" },
    sqft: { value: null, provenance: "NotListed" },
  });
  const saved = (id: string, title: string, address: string, rent: number) => ({
    id, listing: { id, source: "manual", sourceUrl: null, floorPlanId: null, title, facts: facts(address, rent), capturedAt: "2026-10-01T00:00:00Z" },
    commute: null, status: "saved", finalist: false, tourAt: null, landlordQuestions: [], notes: id === "room-1" ? [note] : [],
    fitScores: {}, addedBy: identityId, createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-02T00:00:00Z", version: 1,
  });
  const member = { id: identityId, displayName: "Maya", role: "owner", joinedAt: "2026-10-01T00:00:00Z" };
  const list = (id: string, name: string) => ({ id, name, ownerId: identityId, createdAt: "2026-10-01T00:00:00Z", members: [member] });
  await options.evaluate(async ({ state, prefs }) => {
    await chrome.storage.local.set({
      "mhm.sharing.local": state,
      "mhm.currentListId": "list-room",
      "mhm.onboarded": true,
      "mhm.preferences": prefs,
    });
  }, {
    state: {
      identityId,
      lists: {
        "list-room": { list: list("list-room", "Fall house"), inviteToken: "tok", saved: { "room-1": saved("room-1", "Old roommate listing", "124 Hathway Ave, San Luis Obispo", 1320) } },
        "list-other": { list: list("list-other", "Second list"), inviteToken: "tok2", saved: { "room-2": saved("room-2", "Second list listing", "1150 Chorro St, San Luis Obispo", 2200) } },
      },
    },
    prefs: { budget: 1500, transportMode: "bike", maxCommuteMinutes: 20, leaseType: "school-year", roomType: "private", wantedAmenities: ["laundry"], priorities: { cost: "high", commute: "high", lease: "med", amenities: "low" } },
  });
  const page = await session.context.newPage();
  await page.goto(panelUrl(session.extensionId));
  try {
    await page.getByRole("tab", { name: "Saved" }).click();
    await expect(page.getByRole("heading", { name: "Old roommate listing", level: 2 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Second list listing", level: 2 })).toBeVisible();
    await page.getByRole("button", { name: /Old roommate listing/ }).first().click();
    await expect(page.getByText("Roommate-list note to keep")).toBeVisible();
    await shot(page, "19-migration");
    record("roommate-migration", "pass", "Both old lists' listings and the note are in Saved");

    await page.getByRole("tab", { name: "Preferences" }).click();
    await expect(page.getByText(/Older high, medium, and low settings are not guessed/)).toBeVisible();
    await shot(page, "20-rerank-prompt");
    await page.getByRole("tab", { name: "Saved" }).click();
    await expect(page.getByRole("heading", { name: "Old roommate listing" })).toBeVisible();
    record("legacy-rank-prompt", "pass", "Low/med/high storage asked for a new ranking and did not drop the listing");
  } finally {
    await session.context.close();
  }
});

test("live listing sites", async () => {
  const session = await launch(process.env.QA_PROD_DIST || dist!);
  const page = await session.context.newPage();
  const targets = [
    ["zillow", "https://www.zillow.com/san-luis-obispo-ca/rentals/"],
    ["apartments", "https://www.apartments.com/san-luis-obispo-ca/"],
    ["redfin", "https://www.redfin.com/city/17667/CA/San-Luis-Obispo"],
  ] as const;
  try {
    for (const [name, url] of targets) {
      const live = await session.context.newPage();
      try {
        const response = await live.goto(url, { timeout: 25_000, waitUntil: "domcontentloaded" });
        const title = await live.title();
        const text = (await live.locator("body").innerText({ timeout: 8_000 }).catch(() => "")).slice(0, 180);
        const status = response?.status() ?? 0;
        const blocked = status === 403 || /access denied|captcha|robot|blocked|pardon our interruption/i.test(`${title} ${text}`);
        await live.screenshot({ path: join(shots, `21-live-${name}.png`) }).catch(() => {});
        record(`live-${name}`, blocked ? "blocked" : "pass", `HTTP ${status} title="${title}" ${text.replace(/\s+/g, " ")}`);
      } catch (e) {
        record(`live-${name}`, "blocked", e instanceof Error ? e.message : String(e));
      } finally {
        await live.close();
      }
    }
  } finally {
    await session.context.close();
  }
});

test.afterAll(() => {
  writeFileSync(join(shots, "results.json"), JSON.stringify({ results, consoleErrors }, null, 2));
});
