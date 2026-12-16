// SPDX-License-Identifier: GPL-3.0-or-later
// Lightweight fade-out navigation helper for chooser <-> airport guide transitions.

export const PAGE_FADE_MS = 240;

export interface ClickFlags {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function shouldInterceptNavClick(e: ClickFlags, targetAttr: string | null, reducedMotion: boolean): boolean {
  if (reducedMotion || e.defaultPrevented || e.button !== 0) {
    return false;
  }
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return false;
  }
  return !targetAttr || targetAttr === "_self";
}

/**
 * Intercept normal clicks on matching links to play the CSS `.page-leaving`
 * fade-out before navigating, and reset state on bfcache restore (`pageshow`).
 */
export function bindFadeNav(selector: string, delayMs = PAGE_FADE_MS): void {
  let navigating = false;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

  const clearLeaving = () => {
    navigating = false;
    document.body.classList.remove("page-leaving");
  };
  window.addEventListener("pageshow", clearLeaving);

  for (const link of document.querySelectorAll<HTMLAnchorElement>(selector)) {
    link.addEventListener("click", (e) => {
      if (!shouldInterceptNavClick(e, link.getAttribute("target"), Boolean(reducedMotion?.matches))) {
        return;
      }
      e.preventDefault();
      if (navigating) return;
      navigating = true;
      const dest = link.href;
      document.body.classList.add("page-leaving");
      window.setTimeout(() => {
        location.href = dest;
      }, delayMs);
    });
  }
}
