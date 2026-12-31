export const THEME_STORAGE_KEY = "hearth:theme";
export const MODE_STORAGE_KEY = "hearth:mode";

export const DEFAULT_THEME = "hearth" as const;
export const DEFAULT_MODE = "system" as const;

export const THEMES = [
  {
    id: "hearth",
    name: "Hearth",
    description: "Warm cream, clay, and sage — the original Hearth look.",
    swatch: {
      background: "oklch(0.985 0.012 85)",
      primary: "oklch(0.52 0.13 42)",
      accent: "oklch(0.92 0.06 85)",
    },
  },
  {
    id: "hearthside",
    name: "Hearthside",
    description: "Cozy cocoa, rosewood, and soft cream for slow evenings in.",
    swatch: {
      background: "oklch(0.965 0.022 55)",
      primary: "oklch(0.44 0.13 20)",
      accent: "oklch(0.89 0.055 65)",
    },
  },
  {
    id: "evergreen",
    name: "Evergreen",
    description: "Pine, cranberry, and gold — a quiet holiday mood.",
    swatch: {
      background: "oklch(0.975 0.012 115)",
      primary: "oklch(0.40 0.09 155)",
      accent: "oklch(0.91 0.05 30)",
    },
  },
  {
    id: "frost",
    name: "Frost",
    description: "Icy blues and silver light for the winter season.",
    swatch: {
      background: "oklch(0.97 0.015 225)",
      primary: "oklch(0.40 0.12 245)",
      accent: "oklch(0.90 0.045 215)",
    },
  },
  {
    id: "midnight",
    name: "Midnight",
    description: "Deep ink-violet with a hot coral edge.",
    swatch: {
      background: "oklch(0.965 0.008 300)",
      primary: "oklch(0.47 0.20 350)",
      accent: "oklch(0.91 0.05 330)",
    },
  },
  {
    id: "ultraviolet",
    name: "Ultraviolet",
    description: "Electric violet and acid lime for a bolder feel.",
    swatch: {
      background: "oklch(0.965 0.015 285)",
      primary: "oklch(0.44 0.20 285)",
      accent: "oklch(0.92 0.09 120)",
    },
  },
  {
    id: "clarity",
    name: "Clarity",
    description: "Ultra-high contrast black, white, and yellow with sharper corners.",
    swatch: {
      background: "oklch(1 0 0)",
      primary: "oklch(0.12 0 0)",
      accent: "oklch(0.92 0.16 95)",
    },
  },
] as const;

export type Theme = (typeof THEMES)[number];
export type ThemeId = Theme["id"];

export const MODES = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
] as const;

export type Mode = (typeof MODES)[number];
export type ThemeMode = Mode["id"];

const THEME_IDS = THEMES.map((theme) => theme.id);
const MODE_IDS = MODES.map((mode) => mode.id);

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && (THEME_IDS as readonly string[]).includes(value);
}

export function normalizeTheme(value: unknown): ThemeId {
  return isThemeId(value) ? value : DEFAULT_THEME;
}

export function normalizeMode(value: unknown): ThemeMode {
  return typeof value === "string" && (MODE_IDS as readonly string[]).includes(value)
    ? (value as ThemeMode)
    : DEFAULT_MODE;
}

export function resolveDark(mode: ThemeMode, systemPrefersDark: boolean): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return systemPrefersDark;
}

/**
 * Runs before hydration so a saved theme/mode never flashes the default
 * palette. Keep it dependency-free and tolerant of blocked storage.
 */
export const themeInitScript = `(function(){try{
var themes=${JSON.stringify(THEME_IDS)},modes=${JSON.stringify(MODE_IDS)};
var store=window.localStorage;
var theme=store.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
if(themes.indexOf(theme)<0)theme=${JSON.stringify(DEFAULT_THEME)};
var mode=store.getItem(${JSON.stringify(MODE_STORAGE_KEY)});
if(modes.indexOf(mode)<0)mode=${JSON.stringify(DEFAULT_MODE)};
var dark=mode==="dark"||(mode==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);
var root=document.documentElement;
root.dataset.theme=theme;
root.classList.toggle("dark",dark);
root.style.colorScheme=dark?"dark":"light";
}catch(e){}})();`;
