import { GitBranch } from "lucide-react";
import { cn } from "@/lib/utils";
import { GITHUB_REPO_URL } from "@/lib/github";

const EXTERNAL_LINK_PROPS = {
  target: "_blank",
  rel: "noopener noreferrer",
} as const;

const TOP_BAR_ITEM_CLASS =
  "inline-flex size-10 items-center justify-center rounded-[0.625rem] text-muted-foreground transition-colors duration-150 outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring sm:size-8";

const REPO_LINK = {
  href: GITHUB_REPO_URL,
  ariaLabel: "View the Hearth repository on GitHub (opens in a new tab)",
  Icon: GitBranch,
} as const;

/** Repo icon link shown in the top navigation bar. */
export function GitHubRepoLink({ className }: { className?: string }) {
  const { href, ariaLabel, Icon } = REPO_LINK;
  return (
    <a
      href={href}
      aria-label={ariaLabel}
      title={ariaLabel}
      {...EXTERNAL_LINK_PROPS}
      className={cn(TOP_BAR_ITEM_CLASS, className)}
    >
      <Icon className="size-4" strokeWidth={1.5} aria-hidden />
    </a>
  );
}
