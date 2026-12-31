"use client";

import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { useAppearance } from "@/components/theme-provider";
import { MODES, THEMES, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const MODE_ICONS = {
  light: Sun,
  dark: Moon,
  system: Monitor,
} as const;

function ThemeSwatch({ theme }: { theme: Theme }) {
  return (
    <span
      aria-hidden
      className="flex size-14 shrink-0 flex-col justify-end gap-1 rounded-[0.5rem] border border-black/10 p-2 shadow-inner"
      style={{ backgroundColor: theme.swatch.background }}
    >
      <span
        className="block h-3.5 w-full rounded-full"
        style={{ backgroundColor: theme.swatch.primary }}
      />
      <span
        className="ml-auto block h-2 w-2/3 rounded-full"
        style={{ backgroundColor: theme.swatch.accent }}
      />
    </span>
  );
}

export function AppearancePanel() {
  const { theme, mode, setTheme, setMode } = useAppearance();

  return (
    <div className="space-y-8">
      <section className="space-y-4 rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
        <div>
          <h2 className="flex items-center gap-2 font-heading text-xl font-semibold text-foreground">
            <Palette className="size-5 text-primary" strokeWidth={1.5} aria-hidden />
            Appearance
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Light, dark, or follow this device&apos;s setting. Changes apply right away and are saved
            only on this device.
          </p>
        </div>

        <div role="radiogroup" aria-label="Color mode" className="flex flex-wrap gap-2">
          {MODES.map((option) => {
            const Icon = MODE_ICONS[option.id];
            const active = mode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setMode(option.id)}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-[0.625rem] border px-3 text-sm font-medium transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-accent hover:text-accent-foreground",
                )}
              >
                <Icon className="size-4" strokeWidth={1.5} aria-hidden />
                {option.label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-4 rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
        <div>
          <h2 className="font-heading text-xl font-semibold text-foreground">Theme</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Pick the palette that feels most like home — cozy, seasonal, bold, or easy on the eyes.
          </p>
        </div>

        <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-2">
          {THEMES.map((option) => {
            const active = theme === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTheme(option.id)}
                className={cn(
                  "flex items-start gap-3 rounded-[0.875rem] border p-3 text-left transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary/10 ring-2 ring-ring/40"
                    : "border-border bg-background hover:border-primary/50 hover:bg-accent/40",
                )}
              >
                <ThemeSwatch theme={option} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-heading text-base font-semibold text-foreground">
                      {option.name}
                    </span>
                    {active ? (
                      <Check
                        className="size-4 text-primary"
                        strokeWidth={2}
                        aria-label="Selected"
                      />
                    ) : null}
                  </span>
                  <span className="mt-1 block text-sm leading-5 text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
