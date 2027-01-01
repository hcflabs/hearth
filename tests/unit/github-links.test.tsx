import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  GITHUB_ISSUES_URL,
  GITHUB_NEW_ISSUE_URL,
  GITHUB_REPO,
  GITHUB_REPO_URL,
  githubNewIssueUrl,
} from "@/lib/github";
import {
  GitHubLinks,
  GitHubLinksCompact,
} from "@/components/github-links";

describe("GitHub link targets", () => {
  it("derives every URL from the single repo slug", () => {
    expect(GITHUB_REPO).toBe("hcflabs/hearth");
    expect(GITHUB_REPO_URL).toBe(`https://github.com/${GITHUB_REPO}`);
    expect(GITHUB_ISSUES_URL).toBe(`${GITHUB_REPO_URL}/issues`);
    expect(GITHUB_NEW_ISSUE_URL.startsWith(`${GITHUB_REPO_URL}/issues/new?`)).toBe(
      true,
    );
  });

  it("prefills a short URL-encoded title and body with the app version", () => {
    const url = new URL(githubNewIssueUrl("9.8.7"));
    expect(url.searchParams.get("title")).toContain("Bug report");
    const body = url.searchParams.get("body") ?? "";
    expect(body).toContain("Steps to reproduce");
    expect(body).toContain("9.8.7");
    expect(url.toString()).toBe(githubNewIssueUrl("9.8.7"));
  });
});

describe("GitHubLinks rendering", () => {
  it("renders labelled external links in a new tab", () => {
    const html = renderToStaticMarkup(createElement(GitHubLinks));
    for (const url of [GITHUB_REPO_URL, GITHUB_ISSUES_URL, GITHUB_NEW_ISSUE_URL]) {
      const escaped = url.replaceAll("&", "&amp;");
      expect(html).toContain(`href="${escaped}"`);
    }
    expect(html).toContain("GitHub repository");
    expect(html).toContain("GitHub issues");
    expect(html).toContain("Report an issue");
    expect(html.match(/target="_blank"/g)).toHaveLength(3);
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(3);
  });

  it("renders accessible icon-only links for narrow viewports", () => {
    const html = renderToStaticMarkup(createElement(GitHubLinksCompact));
    expect(html).toContain("aria-label=\"View the Hearth repository on GitHub (opens in a new tab)\"");
    expect(html).toContain("aria-label=\"View open issues for Hearth on GitHub (opens in a new tab)\"");
    expect(html).toContain("aria-label=\"Report an issue on GitHub (opens in a new tab)\"");
    expect(html.match(/target="_blank"/g)).toHaveLength(3);
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(3);
  });
});
