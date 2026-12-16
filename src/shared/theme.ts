// SPDX-License-Identifier: GPL-3.0-or-later
// Shared Flyme AIOS 2 light/dark theme controller for the chooser and all six guides.

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "flyme-theme";

export function parseTheme(value: string | null | undefined): Theme | null {
  return value === "dark" || value === "light" ? value : null;
}

export function resolveTheme(
  query: string | null | undefined,
  saved: string | null | undefined,
  prefersDark: boolean,
): Theme {
  return parseTheme(query) ?? parseTheme(saved) ?? (prefersDark ? "dark" : "light");
}

export interface ThemeController {
  getTheme: () => Theme;
  setTheme: (theme: Theme, persist?: boolean) => void;
  toggleTheme: () => Theme;
}

export function initTheme(onChange?: (theme: Theme) => void): ThemeController {
  const params = new URLSearchParams(location.search);
  const queryTheme = parseTheme(params.get("theme"));
  let savedTheme: Theme | null = null;
  try {
    savedTheme = parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    /* storage unavailable */
  }
  const darkMedia = window.matchMedia?.("(prefers-color-scheme: dark)");
  let hasExplicitOverride = queryTheme !== null || savedTheme !== null;
  let current: Theme = resolveTheme(queryTheme, savedTheme, Boolean(darkMedia?.matches));

  const applyTheme = (theme: Theme, persist: boolean) => {
    current = theme;
    document.documentElement.setAttribute("data-theme", theme);
    if (persist) {
      hasExplicitOverride = true;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      } catch {
        /* storage unavailable */
      }
      const url = new URL(location.href);
      if (url.searchParams.has("theme")) {
        url.searchParams.set("theme", theme);
        history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    }
    onChange?.(theme);
  };

  applyTheme(current, false);
  requestAnimationFrame(() => document.documentElement.classList.add("flyme-ready"));

  darkMedia?.addEventListener?.("change", (event) => {
    if (!hasExplicitOverride) {
      applyTheme(event.matches ? "dark" : "light", false);
    }
  });

  return {
    getTheme: () => current,
    setTheme: (theme, persist = true) => applyTheme(theme, persist),
    toggleTheme: () => {
      const next: Theme = current === "dark" ? "light" : "dark";
      applyTheme(next, true);
      return next;
    },
  };
}
