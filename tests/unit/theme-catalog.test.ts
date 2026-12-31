import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  MODE_STORAGE_KEY,
  MODES,
  THEME_STORAGE_KEY,
  THEMES,
  isThemeId,
  normalizeMode,
  normalizeTheme,
  resolveDark,
  themeInitScript,
} from "@/lib/theme";

const root = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

const css = read("src/app/globals.css");
const layout = read("src/app/layout.tsx");
const provider = read("src/components/theme-provider.tsx");
const appearance = read("src/components/settings/appearance-panel.tsx");
const settings = read("src/app/(app)/settings/page.tsx");
const shell = read("src/components/app-shell.tsx");

function block(selector: string) {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`Missing CSS block ${selector}`);
  const end = css.indexOf("\n}", start);
  return css.slice(start, end);
}

function oklch(token: string): [number, number, number] {
  const m = token.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (!m) throw new Error(`No oklch triple in ${token}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function token(body: string, name: string): string {
  const m = body.match(new RegExp(`${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`Missing ${name}`);
  return m[1].trim();
}

function toSrgb([L, C, h]: [number, number, number]): [number, number, number] {
  const hr = (h * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const gamma = (x: number) => {
    const c = Math.min(1, Math.max(0, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  return [gamma(r), gamma(g), gamma(bl)];
}

function luminance(tok: string): number {
  const [r, g, b] = toSrgb(oklch(tok));
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const required = [
  "--background",
  "--foreground",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--destructive",
  "--destructive-foreground",
  "--border",
  "--input",
  "--ring",
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
  "--sidebar",
  "--sidebar-foreground",
  "--sidebar-primary",
  "--sidebar-primary-foreground",
  "--sidebar-accent",
  "--sidebar-accent-foreground",
  "--sidebar-border",
  "--sidebar-ring",
  "--success",
  "--success-foreground",
  "--warning",
  "--warning-foreground",
  "--info",
  "--info-foreground",
];

const contrastPairs: [string, string, number][] = [
  ["--foreground", "--background", 4.5],
  ["--foreground", "--card", 4.5],
  ["--muted-foreground", "--background", 4.5],
  ["--muted-foreground", "--card", 4.5],
  ["--muted-foreground", "--muted", 4.5],
  ["--primary-foreground", "--primary", 4.5],
  ["--secondary-foreground", "--secondary", 4.5],
  ["--accent-foreground", "--accent", 4.5],
  ["--destructive-foreground", "--destructive", 4.5],
  ["--success-foreground", "--success", 4.5],
  ["--warning-foreground", "--warning", 4.5],
  ["--info-foreground", "--info", 4.5],
  ["--destructive", "--background", 4.5],
  ["--destructive", "--card", 4.5],
  ["--sidebar-foreground", "--sidebar", 4.5],
  ["--sidebar-primary-foreground", "--sidebar-primary", 4.5],
  ["--sidebar-accent-foreground", "--sidebar-accent", 4.5],
  ["--success", "--card", 4.5],
  ["--warning", "--card", 4.5],
  ["--info", "--card", 4.5],
  ["--ring", "--background", 3],
  ["--ring", "--card", 3],
];

function lightBlock(themeId: string) {
  return themeId === DEFAULT_THEME ? block(":root") : block(`[data-theme="${themeId}"]`);
}

function darkBlock(themeId: string) {
  return themeId === DEFAULT_THEME ? block(".dark") : block(`[data-theme="${themeId}"].dark`);
}

describe("theme catalog", () => {
  it("offers the default Hearth theme plus cozy, holiday, edgy, and high-contrast choices", () => {
    expect(DEFAULT_THEME).toBe("hearth");
    expect(THEMES.map((theme) => theme.id)).toEqual([
      "hearth",
      "hearthside",
      "evergreen",
      "frost",
      "midnight",
      "ultraviolet",
      "clarity",
    ]);
    expect(new Set(THEMES.map((theme) => theme.id)).size).toBe(THEMES.length);
    expect(new Set(THEMES.map((theme) => theme.name)).size).toBe(THEMES.length);
    for (const theme of THEMES) {
      expect(theme.name.trim().length).toBeGreaterThan(0);
      expect(theme.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("falls back to defaults for unknown stored values and resolves system mode", () => {
    expect(isThemeId("clarity")).toBe(true);
    expect(isThemeId("neon-void")).toBe(false);
    expect(normalizeTheme("evergreen")).toBe("evergreen");
    expect(normalizeTheme("does-not-exist")).toBe(DEFAULT_THEME);
    expect(normalizeTheme(null)).toBe(DEFAULT_THEME);
    expect(normalizeMode("dark")).toBe("dark");
    expect(normalizeMode("sepia")).toBe(DEFAULT_MODE);
    expect(MODES.map((mode) => mode.id)).toEqual(["light", "dark", "system"]);
    expect(resolveDark("light", true)).toBe(false);
    expect(resolveDark("dark", false)).toBe(true);
    expect(resolveDark("system", true)).toBe(true);
    expect(resolveDark("system", false)).toBe(false);
  });

  it("ships a pre-hydration script that applies the stored theme and mode", () => {
    expect(themeInitScript).toContain(THEME_STORAGE_KEY);
    expect(themeInitScript).toContain(MODE_STORAGE_KEY);
    expect(themeInitScript).toContain("dataset.theme");
    expect(themeInitScript).toContain("classList.toggle");
    expect(themeInitScript).toContain("prefers-color-scheme: dark");
    expect(themeInitScript).toContain(JSON.stringify(THEMES.map((theme) => theme.id)));
  });
});

describe("theme palettes", () => {
  for (const theme of THEMES) {
    it(`defines every required token for ${theme.id} in light and dark`, () => {
      const light = lightBlock(theme.id);
      const dark = darkBlock(theme.id);
      for (const name of required) {
        expect(light, `${theme.id} light missing ${name}`).toContain(`${name}:`);
        expect(dark, `${theme.id} dark missing ${name}`).toContain(`${name}:`);
      }
    });

    it(`keeps preview swatches in sync with ${theme.id} light tokens`, () => {
      const light = lightBlock(theme.id);
      expect(theme.swatch.background).toBe(token(light, "--background"));
      expect(theme.swatch.primary).toBe(token(light, "--primary"));
      expect(theme.swatch.accent).toBe(token(light, "--accent"));
    });

    it(`meets WCAG AA contrast for ${theme.id} light and dark pairs`, () => {
      for (const [mode, body] of [
        ["light", lightBlock(theme.id)],
        ["dark", darkBlock(theme.id)],
      ] as const) {
        for (const [fg, bg, min] of contrastPairs) {
          expect(
            contrast(token(body, fg), token(body, bg)),
            `${theme.id} ${mode}: ${fg} on ${bg}`,
          ).toBeGreaterThanOrEqual(min);
        }
      }
    });
  }

  it("gives the high-contrast Clarity theme a sharper radius and AAA body text", () => {
    const light = block('[data-theme="clarity"]');
    const dark = block('[data-theme="clarity"].dark');
    expect(token(light, "--radius")).toBe("0.25rem");
    expect(token(dark, "--radius")).toBe("0.25rem");
    for (const [fg, bg] of [
      ["--foreground", "--background"],
      ["--foreground", "--card"],
      ["--muted-foreground", "--background"],
      ["--muted-foreground", "--card"],
    ]) {
      expect(contrast(token(light, fg), token(light, bg)), `clarity light ${fg}`).toBeGreaterThanOrEqual(7);
      expect(contrast(token(dark, fg), token(dark, bg)), `clarity dark ${fg}`).toBeGreaterThanOrEqual(7);
    }
  });
});

describe("theme switching UI", () => {
  it("wires the provider and pre-hydration script into the root layout", () => {
    expect(layout).toContain("ThemeProvider");
    expect(layout).toContain("themeInitScript");
    expect(layout).toContain("suppressHydrationWarning");
    expect(layout).toContain('data-theme="hearth"');
  });

  it("persists and applies the chosen theme and mode on the document", () => {
    expect(provider).toContain("localStorage.getItem");
    expect(provider).toContain("localStorage.setItem");
    expect(provider).toContain("dataset.theme");
    expect(provider).toContain("classList.toggle");
    expect(provider).toContain("prefers-color-scheme: dark");
    expect(provider).toContain('addEventListener("change"');
  });

  it("exposes Appearance in Settings with all themes and modes selectable", () => {
    expect(settings).toContain('value="appearance"');
    expect(settings).toContain("AppearancePanel");
    expect(appearance).toContain("THEMES.map");
    expect(appearance).toContain("MODES.map");
    expect(appearance).toContain('role="radiogroup"');
    expect(appearance).toContain("setTheme");
    expect(appearance).toContain("setMode");
  });

  it("links the account menu to the Appearance tab", () => {
    expect(shell).toContain("/settings?tab=appearance");
    expect(shell).toContain("Appearance");
  });
});
