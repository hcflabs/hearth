import { Bug, CircleExclamationPoint, ExternalLink, Flame } from "lucide-react";
import { GITHUB_ISSUES_URL, GITHUB_NEW_ISSUE_URL } from "@/lib/github";
import { HEARTH_VERSION } from "@/server/version";

const EXTERNAL_LINK_PROPS = {
  target: "_blank",
  rel: "noopener noreferrer",
} as const;

const LINKS = [
  {
    href: GITHUB_ISSUES_URL,
    label: "Issues",
    description: "Browse open bugs and feature requests for Hearth on GitHub.",
    Icon: CircleExclamationPoint,
  },
  {
    href: GITHUB_NEW_ISSUE_URL,
    label: "Report an issue",
    description: "Open a prefilled bug report on GitHub, including your app version.",
    Icon: Bug,
  },
] as const;

export function AboutPanel() {
  return (
    <section className="space-y-5 rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
      <div>
        <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-foreground">
          <Flame className="size-5 text-primary" strokeWidth={1.5} aria-hidden />
          About Hearth
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Hearth is a self-hosted household operations app. You are running version{" "}
          <span className="font-medium text-foreground">{HEARTH_VERSION}</span>. Hit a snag or have
          an idea? Let us know on GitHub.
        </p>
      </div>

      <div className="space-y-2">
        {LINKS.map(({ href, label, description, Icon }) => (
          <a
            key={href}
            href={href}
            {...EXTERNAL_LINK_PROPS}
            className="flex items-start gap-3 rounded-[0.75rem] border border-border bg-background p-3.5 transition-colors duration-150 outline-none hover:border-primary/50 hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[0.625rem] bg-accent text-accent-foreground">
              <Icon className="size-4" strokeWidth={1.5} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-foreground">{label}</span>
              <span className="mt-0.5 block text-sm leading-5 text-muted-foreground">
                {description}
              </span>
            </span>
            <ExternalLink
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              strokeWidth={1.5}
              aria-hidden
            />
          </a>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        These links open on GitHub in a new tab.
      </p>
    </section>
  );
}
