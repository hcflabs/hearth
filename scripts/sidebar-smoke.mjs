// Manual browser smoke test for the customizable sidebar.
//
// Usage:
//   pnpm dev                     # the app on http://localhost:3100
//   npx tsx scripts/seed-sidebar-check.ts   # create the test user once
//   node scripts/sidebar-smoke.mjs
//
// Prints one PASS/FAIL line per check and exits non-zero when any check
// fails. Set BASE_URL to point at a different host.
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const EMAIL = process.env.SIDEBAR_SMOKE_EMAIL ?? "sidebar-check@hearth.test";
const PASSWORD = process.env.SIDEBAR_SMOKE_PASSWORD ?? "sidebar-check-password";

const errors = [];
let failures = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
  } else {
    console.log(`FAIL: ${message}`);
    failures += 1;
  }
}

const browser = await chromium.launch();

async function signIn(context, { expectVisibleNav = true } = {}) {
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 20000 });
  await page.waitForSelector(
    'nav[aria-label="Main"]',
    expectVisibleNav ? { state: "visible", timeout: 20000 } : { state: "attached", timeout: 20000 },
  );
  return page;
}

const householdLabels = async (nav) =>
  (await nav.locator('ul[aria-labelledby$="-household-heading"] li a span.truncate').allInnerTexts()).map(
    (t) => t.trim(),
  );

// --- Hide, reload, and reach a hidden item under More ---------------------
const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await signIn(desktop);
const nav = page.locator('nav[aria-label="Main"]').first();

await page.request.delete(`${BASE}/api/v1/account/sidebar`);
await page.reload({ waitUntil: "networkidle" });
await page.waitForSelector('nav[aria-label="Main"]');

const initial = await householdLabels(nav);
assert(initial.length === 9, `9 household rows render (got ${initial.length})`);
assert(initial[0] === "Overview" && initial[1] === "Inventory", "the default order is shown");

const inventoryRow = nav.locator('div[data-nav-row="inventory"]');
await inventoryRow.hover();
await inventoryRow.locator('button[aria-label="Options for Inventory"]').click();
await page.getByRole("menuitem", { name: "Hide" }).click();
await page.waitForTimeout(400);

const afterHide = await householdLabels(nav);
assert(
  afterHide.length === 8 && !afterHide.includes("Inventory"),
  `the hidden item leaves Household (got ${afterHide.length}: ${afterHide.join(", ")})`,
);
assert(
  (await nav.locator("button", { hasText: "More (1)" }).count()) === 1,
  "the More (1) disclosure appears",
);

await nav.locator("button", { hasText: "More (1)" }).click();
await page.waitForTimeout(200);
const moreText = await nav.locator('div[data-nav-row="inventory"]').innerText();
assert(moreText.includes("Inventory"), "the hidden item is reachable under More");

await page.reload({ waitUntil: "networkidle" });
await page.waitForSelector('nav[aria-label="Main"]');
const navAfterReload = page.locator('nav[aria-label="Main"]').first();
const reloadLabels = await householdLabels(navAfterReload);
assert(
  !reloadLabels.includes("Inventory"),
  `the layout survives a reload (got ${reloadLabels.join(", ")})`,
);
assert(
  (await navAfterReload.locator("button", { hasText: "More (1)" }).count()) === 1,
  "More (1) persists after the reload",
);

// --- Pin ------------------------------------------------------------------
const projectsRow = navAfterReload.locator('div[data-nav-row="projects"]');
await projectsRow.hover();
await projectsRow.locator('button[aria-label="Options for Projects"]').click();
await page.getByRole("menuitem", { name: "Pin to top" }).click();
await page.waitForTimeout(400);

assert((await navAfterReload.locator("p", { hasText: "Pinned" }).count()) === 1, "the Pinned section appears");
const pinnedLabel = await navAfterReload
  .locator('div[data-nav-row="projects"] a span.truncate')
  .first()
  .innerText();
assert(pinnedLabel.trim() === "Projects", "the pinned item renders in the Pinned section");
const pinnedBox = await navAfterReload.locator("p", { hasText: "Pinned" }).first().boundingBox();
const householdBox = await navAfterReload.locator("p", { hasText: "Household" }).first().boundingBox();
assert(pinnedBox.y < householdBox.y, "Pinned renders above Household");

// --- Keyboard reorder -----------------------------------------------------
await page.reload({ waitUntil: "networkidle" });
await page.waitForSelector('nav[aria-label="Main"]');
const navKb = page.locator('nav[aria-label="Main"]').first();
const overviewLink = navKb.locator('div[data-nav-row="overview"] a').first();
const beforeKb = await householdLabels(navKb);
await overviewLink.focus();
await page.keyboard.press("Alt+ArrowDown");
await page.waitForTimeout(400);
const kbLabels = await householdLabels(navKb);
assert(
  kbLabels[0] === beforeKb[1] && kbLabels[1] === "Overview",
  `Alt+ArrowDown reorders (got ${kbLabels.slice(0, 2).join(", ")})`,
);
assert(
  kbLabels.length === beforeKb.length && kbLabels.slice(2).join("|") === beforeKb.slice(2).join("|"),
  "the move swaps exactly one position",
);
const live = await navKb.locator('[aria-live="polite"]').innerText();
assert(live.includes("Overview moved down"), `the live region announces the move (${live})`);
const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
assert(focused.includes("Overview"), "focus stays on the moved item");

// --- Drag to reorder -------------------------------------------------------
const dragBefore = await householdLabels(navKb);
const grip = navKb.locator('div[data-nav-row="overview"] [data-nav-grip]').first();
assert((await grip.count()) === 1, "the drag handle is in the DOM");
const gripBox = await grip.boundingBox();
const petsRow = navKb.locator('div[data-nav-row="pets"]').first();
const petsBox = await petsRow.boundingBox();
await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
await page.mouse.down();
await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2 + 12, { steps: 4 });
await page.mouse.move(petsBox.x + petsBox.width / 2, petsBox.y + petsBox.height - 4, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(600);
const dragAfter = await householdLabels(navKb);
assert(
  dragAfter.join("|") !== dragBefore.join("|"),
  `the drag reorders Household (before ${dragBefore.join(", ")} / after ${dragAfter.join(", ")})`,
);
assert(dragAfter.includes("Overview"), "the dragged item stays in Household");

// --- Drag onto the Pinned drop target --------------------------------------
const grip2 = navKb.locator('div[data-nav-row="overview"] [data-nav-grip]').first();
const grip2Box = await grip2.boundingBox();
await page.mouse.move(grip2Box.x + grip2Box.width / 2, grip2Box.y + grip2Box.height / 2);
await page.mouse.down();
await page.mouse.move(grip2Box.x + grip2Box.width / 2, grip2Box.y + grip2Box.height / 2 + 12, { steps: 4 });
const pinTarget = navKb.locator('[data-nav-drop-section="pinned"]').first();
await pinTarget.waitFor({ state: "visible", timeout: 5000 });
const pinTargetBox = await pinTarget.boundingBox();
await page.mouse.move(pinTargetBox.x + pinTargetBox.width / 2, pinTargetBox.y + pinTargetBox.height / 2, {
  steps: 8,
});
await page.mouse.up();
await page.waitForTimeout(600);
assert((await navKb.locator("p", { hasText: "Pinned" }).count()) === 1, "the drop target pins the item");
const pinnedRowBox = await navKb.locator('div[data-nav-row="overview"]').first().boundingBox();
const householdHeadingBox = await navKb.locator("p", { hasText: "Household" }).first().boundingBox();
assert(pinnedRowBox.y < householdHeadingBox.y, "the pinned row renders above the Household section");

// --- Reset and undo --------------------------------------------------------
await navKb.locator("p", { hasText: "Household" }).first().hover();
await navKb.locator('button[aria-label="Sidebar options"]').click();
await page.getByRole("menuitem", { name: "Reset sidebar" }).click();
await page.waitForTimeout(500);
const resetLabels = await householdLabels(navKb);
assert(resetLabels[0] === "Overview", `Reset restores the default order (got ${resetLabels.slice(0, 2).join(", ")})`);
assert((await navKb.locator("button", { hasText: "More (" }).count()) === 0, "Reset clears the hidden items");
assert((await navKb.locator("p", { hasText: "Pinned" }).count()) === 0, "Reset clears the pinned items");

const undo = page.getByRole("button", { name: "Undo" });
assert((await undo.count()) === 1, "the reset toast offers Undo");
if ((await undo.count()) === 1) {
  await undo.click();
  await page.waitForTimeout(500);
  assert((await navKb.locator("p", { hasText: "Pinned" }).count()) === 1, "Undo restores the pinned section");
}

// --- A new session sees the same layout -----------------------------------
await page.request.put(`${BASE}/api/v1/account/sidebar`, {
  data: {
    version: 1,
    pinned: ["metrics"],
    order: [
      "overview",
      "inventory",
      "projects",
      "rooms",
      "pets",
      "sitting-instructions",
      "datasets",
      "booklets",
    ],
    hidden: ["datasets"],
  },
});
const second = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page2 = await signIn(second);
const nav2 = page2.locator('nav[aria-label="Main"]').first();
assert((await nav2.locator("p", { hasText: "Pinned" }).count()) === 1, "a new session sees the pinned item");
assert(
  (await nav2.locator("button", { hasText: "More (1)" }).count()) === 1,
  "a new session sees the hidden item under More",
);

// --- Touch pointer: the grip and the options button stay visible ----------
const touch = await browser.newContext({
  viewport: { width: 900, height: 900 },
  hasTouch: true,
  isMobile: true,
});
const touchPage = await signIn(touch, { expectVisibleNav: false });
// On a narrow screen the sidebar lives in the mobile sheet.
await touchPage.getByRole("button", { name: "Open navigation" }).click();
await touchPage.waitForSelector('nav[aria-label="Main"]:visible', { timeout: 20000 });
const touchNav = touchPage.locator('nav[aria-label="Main"]:visible').first();
const gripVisible = await touchNav
  .locator('div[data-nav-row="overview"] [data-nav-grip]')
  .first()
  .evaluate((element) => {
    const styles = getComputedStyle(element);
    return { opacity: styles.opacity, pointerEvents: styles.pointerEvents };
  });
assert(
  gripVisible.opacity === "1" && gripVisible.pointerEvents === "auto",
  `the grip is visible on a coarse pointer (${JSON.stringify(gripVisible)})`,
);
const optionsVisible = await touchNav
  .locator('div[data-nav-row="overview"] button[aria-label="Options for Overview"]')
  .first()
  .evaluate((element) => {
    const styles = getComputedStyle(element);
    return { opacity: styles.opacity, pointerEvents: styles.pointerEvents };
  });
assert(
  optionsVisible.opacity === "1" && optionsVisible.pointerEvents === "auto",
  `the options button is visible on a coarse pointer (${JSON.stringify(optionsVisible)})`,
);

// --- Dark theme -----------------------------------------------------------
const dark = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  colorScheme: "dark",
});
const darkPage = await signIn(dark);
await darkPage.waitForTimeout(300);
const darkMode = await darkPage.evaluate(() => document.documentElement.classList.contains("dark"));
assert(darkMode, "the dark theme applies");

console.log(`console errors: ${errors.length}`);
for (const error of errors) console.log(`  ${error}`);
if (errors.length > 0) failures += 1;

await browser.close();
console.log(failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
