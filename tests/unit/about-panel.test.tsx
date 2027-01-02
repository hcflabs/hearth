import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GITHUB_ISSUES_URL, GITHUB_NEW_ISSUE_URL } from "@/lib/github";
import { HEARTH_VERSION } from "@/server/version";
import { AboutPanel } from "@/components/settings/about-panel";

describe("AboutPanel", () => {
  it("renders Issues and Report links to the canonical GitHub destinations", () => {
    const html = renderToStaticMarkup(createElement(AboutPanel));
    expect(html).toContain(`href="${GITHUB_ISSUES_URL}"`);
    expect(html).toContain(
      `href="${GITHUB_NEW_ISSUE_URL.replaceAll("&", "&amp;")}"`,
    );
    expect(html).toContain(">Issues<");
    expect(html).toContain("Report an issue");
    expect(html).toContain(HEARTH_VERSION);
  });

  it("opens both links in a new tab without leaking the opener", () => {
    const html = renderToStaticMarkup(createElement(AboutPanel));
    expect(html.match(/target="_blank"/g)).toHaveLength(2);
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
  });

  it("is registered as a tab in the settings page", () => {
    const page = readFileSync(
      join(__dirname, "..", "..", "src", "app", "(app)", "settings", "page.tsx"),
      "utf8",
    );
    expect(page).toMatch(/TAB_VALUES = new Set\(\[[^\]]*"about"/);
    expect(page).toContain('<TabsTrigger value="about">About</TabsTrigger>');
    expect(page).toContain("<AboutPanel />");
  });
});
