import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const shell = readFileSync(
  join(__dirname, "..", "..", "src", "components", "app-shell.tsx"),
  "utf8",
);

const sidebarNav = readFileSync(
  join(__dirname, "..", "..", "src", "components", "sidebar", "sidebar-nav.tsx"),
  "utf8",
);

it("pins the desktop sidebar to the viewport while page content scrolls", () => {
  expect(shell).toMatch(
    /<aside className="[^"]*sticky top-0[^"]*h-dvh[^"]*lg:flex lg:flex-col"/,
  );
});

it("lets the sidebar navigation scroll independently when it overflows", () => {
  expect(sidebarNav).toMatch(
    /<nav\b[^>]*aria-label="Main"[^>]*overflow-y-auto/,
  );
});

it("places the repo icon link in the top bar, not the sidebar", () => {
  const sidebarEnd = shell.indexOf("</aside>");
  const headerStart = shell.indexOf("<header");
  const repoLink = shell.indexOf("<GitHubRepoLink");
  expect(repoLink).toBeGreaterThan(headerStart);
  expect(repoLink).toBeGreaterThan(sidebarEnd);
  const sidebar = shell.slice(shell.indexOf("function SidebarPanel"), headerStart);
  expect(sidebar).not.toContain("<GitHubRepoLink");
});
