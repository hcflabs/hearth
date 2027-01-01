import { HEARTH_VERSION } from "@/server/version";

/** Canonical repository slug — the single source for all outbound GitHub URLs. */
export const GITHUB_REPO = "hcflabs/hearth";

export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`;
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;

/** Build a prefilled GitHub new-issue URL with a short, versioned report stub. */
export function githubNewIssueUrl(version: string = HEARTH_VERSION): string {
  const title = "Bug report: ";
  const body = [
    "### What happened",
    "",
    "",
    "### Steps to reproduce",
    "1. ",
    "2. ",
    "",
    "### Expected behavior",
    "",
    "",
    "### App version",
    version,
    "",
  ].join("\n");
  const params = new URLSearchParams({ title, body });
  return `${GITHUB_REPO_URL}/issues/new?${params.toString()}`;
}

export const GITHUB_NEW_ISSUE_URL = githubNewIssueUrl();
