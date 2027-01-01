import {
  Bug,
  CircleExclamationPoint,
  GitBranch,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  GITHUB_ISSUES_URL,
  GITHUB_NEW_ISSUE_URL,
  GITHUB_REPO_URL,
} from "@/lib/github";

const EXTERNAL_LINK_PROPS = {
  target: "_blank",
  rel: "noopener noreferrer",
} as const;

const ITEM_CLASS =
  "flex items-center gap-2.5 rounded-[0.625rem] px-3 py-2 text-sm font-medium text-muted-foreground transition-colors duration-150 outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring";

const COMPACT_ITEM_CLASS =
  "inline-flex size-8 items-center justify-center rounded-[0.625rem] text-muted-foreground transition-colors duration-150 outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring";

const LINKS = [
  {
    href: GITHUB_REPO_URL,
    label: "GitHub repository",
    ariaLabel: "View the Hearth repository on GitHub (opens in a new tab)",
    Icon: GitBranch,
  },
  {
    href: GITHUB_ISSUES_URL,
    label: "GitHub issues",
    ariaLabel: "View open issues for Hearth on GitHub (opens in a new tab)",
    Icon: CircleExclamationPoint,
  },
  {
    href: GITHUB_NEW_ISSUE_URL,
    label: "Report an issue",
    ariaLabel: "Report an issue on GitHub (opens in a new tab)",
    Icon: Bug,
  },
] as const;

/** Full labelled GitHub link group for the persistent sidebar chrome. */
export function GitHubLinks({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-0.5", className)}>
      <p className="flex items-center gap-2 px-3 pb-1 text-[0.65rem] font-medium uppercase tracking-[0.18em] text-muted-foreground">
        <GitBranch className="size-3" strokeWidth={1.5} aria-hidden />
        GitHub
      </p>
      {LINKS.map(({ href, label, Icon }) => (
        <a
          key={href}
          href={href}
          {...EXTERNAL_LINK_PROPS}
          className={ITEM_CLASS}
        >
          <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
          <span>{label}</span>
        </a>
      ))}
    </div>
  );
}

/** Icon-only GitHub link group shown in the top bar at narrow viewports. */
export function GitHubLinksCompact({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {LINKS.map(({ href, ariaLabel, Icon }) => (
        <a
          key={href}
          href={href}
          aria-label={ariaLabel}
          title={ariaLabel}
          {...EXTERNAL_LINK_PROPS}
          className={COMPACT_ITEM_CLASS}
        >
          <Icon className="size-4" strokeWidth={1.5} aria-hidden />
        </a>
      ))}
    </div>
  );
}
