"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  MODE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  normalizeMode,
  normalizeTheme,
  resolveDark,
  type ThemeId,
  type ThemeMode,
} from "@/lib/theme";

const APPEARANCE_EVENT = "hearth:appearance-change";
const MEDIA_QUERY = "(prefers-color-scheme: dark)";

type ResolvedMode = "light" | "dark";

interface AppearanceContextValue {
  theme: ThemeId;
  mode: ThemeMode;
  resolvedMode: ResolvedMode;
  setTheme(theme: ThemeId): void;
  setMode(mode: ThemeMode): void;
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

let cachedTheme: ThemeId | null = null;
let cachedMode: ThemeMode | null = null;

function readTheme(): ThemeId {
  if (cachedTheme === null) {
    try {
      cachedTheme = normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
    } catch {
      cachedTheme = DEFAULT_THEME;
    }
  }
  return cachedTheme;
}

function readMode(): ThemeMode {
  if (cachedMode === null) {
    try {
      cachedMode = normalizeMode(window.localStorage.getItem(MODE_STORAGE_KEY));
    } catch {
      cachedMode = DEFAULT_MODE;
    }
  }
  return cachedMode;
}

function emitChange() {
  window.dispatchEvent(new Event(APPEARANCE_EVENT));
}

function onStorage(event: StorageEvent) {
  if (event.key === THEME_STORAGE_KEY) {
    cachedTheme = null;
  } else if (event.key === MODE_STORAGE_KEY) {
    cachedMode = null;
  } else {
    return;
  }
  emitChange();
}

function subscribeAppearance(onStoreChange: () => void) {
  window.addEventListener(APPEARANCE_EVENT, onStoreChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(APPEARANCE_EVENT, onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function subscribeSystemDark(onStoreChange: () => void) {
  const query = window.matchMedia(MEDIA_QUERY);
  query.addEventListener("change", onStoreChange);
  return () => query.removeEventListener("change", onStoreChange);
}

function getSystemDarkSnapshot() {
  return window.matchMedia(MEDIA_QUERY).matches;
}

function getServerTheme(): ThemeId {
  return DEFAULT_THEME;
}

function getServerMode(): ThemeMode {
  return DEFAULT_MODE;
}

function getServerSystemDark() {
  return false;
}

function writeTheme(theme: ThemeId) {
  cachedTheme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Keep the choice for this session even if storage is blocked.
  }
  emitChange();
}

function writeMode(mode: ThemeMode) {
  cachedMode = mode;
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Keep the choice for this session even if storage is blocked.
  }
  emitChange();
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(subscribeAppearance, readTheme, getServerTheme);
  const mode = useSyncExternalStore(subscribeAppearance, readMode, getServerMode);
  const systemDark = useSyncExternalStore(
    subscribeSystemDark,
    getSystemDarkSnapshot,
    getServerSystemDark,
  );
  const resolvedMode: ResolvedMode = resolveDark(mode, systemDark) ? "dark" : "light";

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle("dark", resolvedMode === "dark");
    root.style.colorScheme = resolvedMode;
  }, [theme, resolvedMode]);

  const setTheme = useCallback((next: ThemeId) => writeTheme(next), []);
  const setMode = useCallback((next: ThemeMode) => writeMode(next), []);

  const value = useMemo<AppearanceContextValue>(
    () => ({ theme, mode, resolvedMode, setTheme, setMode }),
    [theme, mode, resolvedMode, setTheme, setMode],
  );

  return (
    <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>
  );
}

export function useAppearance(): AppearanceContextValue {
  const context = useContext(AppearanceContext);
  if (!context) {
    throw new Error("useAppearance must be used inside ThemeProvider");
  }
  return context;
}
