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
import { GitHubRepoLink } from "@/components/github-links";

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

describe("GitHubRepoLink rendering", () => {
  it("renders the repo icon link for the top navigation bar", () => {
    const html = renderToStaticMarkup(createElement(GitHubRepoLink));
    expect(html).toContain(`href="${GITHUB_REPO_URL}"`);
    expect(html).toContain(
      'aria-label="View the Hearth repository on GitHub (opens in a new tab)"',
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});
