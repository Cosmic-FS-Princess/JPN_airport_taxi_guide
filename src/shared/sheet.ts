// SPDX-License-Identifier: GPL-3.0-or-later
// Draggable three-detent mobile bottom sheet controller for the floating guide panel.

export const MOBILE_BREAKPOINT = 720;

export type SheetSnap = "peek" | "mid" | "full";

export interface SheetDetents {
  /** Collapsed height visible at bottom (grabber + topbar; ~90% map visible). */
  peek: number;
  /** Default balanced split between map and controls. */
  mid: number;
  /** Expanded height for browsing stands and turn-by-turn steps. */
  full: number;
}

const FLICK_VELOCITY = 0.35; // px/ms
const FAST_FLICK_VELOCITY = 1.05; // px/ms
const DRAG_SLOP = 6; // px before locking vertical drag
const OVERSCROLL_DAMP = 0.22;
const OVERSCROLL_MAX = 36;

export function computeSheetDetents(viewportHeight: number): SheetDetents {
  const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;
  const peek = Math.round(Math.min(Math.max(76, vh * 0.095), Math.max(76, vh * 0.22)));
  const full = Math.round(Math.max(peek + 160, Math.min(vh - 56, vh * 0.84)));
  const mid = Math.round(Math.min(full - 110, Math.max(peek + 130, vh * 0.46)));
  return { peek, mid, full };
}

export function snapOffset(snap: SheetSnap, detents: SheetDetents): number {
  return Math.max(0, detents.full - detents[snap]);
}

export function clampSheetOffset(y: number, maxY: number): number {
  if (y < 0) return Math.max(-OVERSCROLL_MAX, y * OVERSCROLL_DAMP);
  if (y > maxY) return Math.min(maxY + OVERSCROLL_MAX, maxY + (y - maxY) * OVERSCROLL_DAMP);
  return y;
}

export function resolveSheetSnap(
  current: SheetSnap,
  y: number,
  velocityY: number,
  detents: SheetDetents,
): SheetSnap {
  const fullY = 0;
  const midY = snapOffset("mid", detents);
  const peekY = snapOffset("peek", detents);

  if (velocityY > FLICK_VELOCITY) {
    if (velocityY > FAST_FLICK_VELOCITY && y >= midY * 0.7) return "peek";
    return current === "full" ? "mid" : "peek";
  }
  if (velocityY < -FLICK_VELOCITY) {
    if (velocityY < -FAST_FLICK_VELOCITY && y <= midY * 1.15) return "full";
    return current === "peek" ? "mid" : "full";
  }

  const dFull = Math.abs(y - fullY);
  const dMid = Math.abs(y - midY);
  const dPeek = Math.abs(y - peekY);
  if (dPeek <= dMid && dPeek <= dFull) return "peek";
  if (dMid <= dFull) return "mid";
  return "full";
}

export function nextGrabberSnap(current: SheetSnap): SheetSnap {
  return current === "peek" ? "mid" : current === "full" ? "mid" : "peek";
}

export interface MobileSheetOptions {
  onHeightChange: (visibleHeight: number, snap: SheetSnap) => void;
  grabberLabel: (snap: SheetSnap) => string;
}

export interface MobileSheetHandle {
  isMobile: () => boolean;
  getSnap: () => SheetSnap;
  setSnap: (snap: SheetSnap) => void;
  getVisibleHeight: () => number;
  refreshLabel: () => void;
}

function hasScrolledInnerContainer(target: EventTarget | null, panel: HTMLElement): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== panel) {
    if (node.scrollTop > 0 && node.scrollHeight > node.clientHeight + 1) return true;
    node = node.parentElement;
  }
  return false;
}

export function initMobileSheet(panel: HTMLElement, opts: MobileSheetOptions): MobileSheetHandle {
  const grabber = panel.querySelector<HTMLElement>(".grabber");
  const root = document.documentElement;
  let active = false;
  let snap: SheetSnap = "mid";
  let detents = computeSheetDetents(window.visualViewport?.height ?? window.innerHeight);
  let currentY = snapOffset(snap, detents);
  let suppressClickUntil = 0;

  const isMobileNow = () => window.innerWidth <= MOBILE_BREAKPOINT;

  const updateGrabberA11y = () => {
    if (!grabber) return;
    grabber.setAttribute("role", "button");
    grabber.setAttribute("tabindex", "0");
    grabber.setAttribute("aria-expanded", String(snap !== "peek"));
    grabber.setAttribute("aria-label", opts.grabberLabel(snap));
    grabber.removeAttribute("aria-hidden");
  };

  const applyOffset = (y: number, settled: boolean) => {
    currentY = y;
    const visible = Math.max(detents.peek, Math.min(detents.full, detents.full - y));
    panel.style.setProperty("--sheet-y", `${y.toFixed(1)}px`);
    root.style.setProperty("--sheet-visible", `${Math.round(visible)}px`);
    if (settled) {
      panel.style.setProperty("--sheet-pad", `${Math.round(Math.max(0, y))}px`);
      document.body.dataset.sheet = snap;
      if (snap === "peek") panel.scrollTop = 0;
      updateGrabberA11y();
      opts.onHeightChange(Math.round(visible), snap);
    }
  };

  const applySnap = (next: SheetSnap) => {
    snap = next;
    if (!active) return;
    panel.classList.remove("is-dragging");
    document.body.classList.remove("sheet-dragging");
    applyOffset(snapOffset(snap, detents), true);
  };

  const syncMode = () => {
    const mobile = isMobileNow();
    if (!mobile) {
      if (active) {
        active = false;
        panel.classList.remove("is-dragging");
        document.body.classList.remove("sheet-dragging");
        panel.style.removeProperty("height");
        panel.style.removeProperty("--sheet-y");
        panel.style.removeProperty("--sheet-pad");
        root.style.removeProperty("--sheet-visible");
        delete document.body.dataset.sheet;
      }
      return;
    }
    const vh = window.visualViewport?.height ?? window.innerHeight;
    detents = computeSheetDetents(vh);
    panel.style.height = `${detents.full}px`;
    active = true;
    applySnap(snap);
  };

  // ---------------- shared drag state ----------------
  interface DragSession {
    startX: number;
    startY: number;
    startOffset: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    alwaysDrag: boolean;
    locked: "none" | "sheet" | "scroll";
    target: EventTarget | null;
  }
  let drag: DragSession | null = null;

  const isAlwaysDragZone = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    if (target.closest(".grabber")) return true;
    if (snap === "peek") return true;
    if (target.closest("a, button, input, label, select, textarea")) return false;
    return Boolean(target.closest(".panel-topbar, #panel > header"));
  };

  const beginDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (!active) return;
    const now = performance.now();
    drag = {
      startX: clientX,
      startY: clientY,
      startOffset: currentY,
      lastY: clientY,
      lastTime: now,
      velocityY: 0,
      alwaysDrag: isAlwaysDragZone(target),
      locked: "none",
      target,
    };
  };

  const moveDrag = (clientX: number, clientY: number, cancelNative: () => void) => {
    if (!drag || !active) return;
    const dx = clientX - drag.startX;
    const dy = clientY - drag.startY;

    if (drag.locked === "none") {
      if (Math.hypot(dx, dy) < DRAG_SLOP) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        drag.locked = "scroll";
        return;
      }
      const pullingDownAtTop = dy > 0 && panel.scrollTop <= 0 && !hasScrolledInnerContainer(drag.target, panel);
      if (drag.alwaysDrag || pullingDownAtTop) {
        drag.locked = "sheet";
        panel.classList.add("is-dragging");
        document.body.classList.add("sheet-dragging");
      } else {
        drag.locked = "scroll";
        return;
      }
    }

    if (drag.locked !== "sheet") return;
    cancelNative();

    const now = performance.now();
    const dt = now - drag.lastTime;
    if (dt > 0) {
      const inst = (clientY - drag.lastY) / dt;
      drag.velocityY = drag.velocityY * 0.4 + inst * 0.6;
    }
    drag.lastY = clientY;
    drag.lastTime = now;

    const maxY = snapOffset("peek", detents);
    const nextY = clampSheetOffset(drag.startOffset + dy, maxY);
    applyOffset(nextY, false);
  };

  const endDrag = () => {
    if (!drag) return;
    const wasSheet = drag.locked === "sheet";
    const vy = drag.velocityY;
    drag = null;
    if (!wasSheet || !active) return;
    suppressClickUntil = performance.now() + 280;
    const targetSnap = resolveSheetSnap(snap, currentY, vy, detents);
    applySnap(targetSnap);
  };

  // ---------------- touch events (Android / iOS) ----------------
  panel.addEventListener("touchstart", (e) => {
    if (!active || e.touches.length !== 1) return;
    const t = e.touches[0];
    beginDrag(t.clientX, t.clientY, e.target);
  }, { passive: true });

  panel.addEventListener("touchmove", (e) => {
    if (!drag || e.touches.length !== 1) return;
    const t = e.touches[0];
    moveDrag(t.clientX, t.clientY, () => {
      if (e.cancelable) e.preventDefault();
    });
  }, { passive: false });

  panel.addEventListener("touchend", endDrag, { passive: true });
  panel.addEventListener("touchcancel", endDrag, { passive: true });

  // ---------------- mouse/pen drag on grabber (narrow desktop / DevTools) ----------------
  if (grabber) {
    let mousePointerId: number | null = null;
    grabber.addEventListener("pointerdown", (e) => {
      if (!active || e.pointerType === "touch" || e.button !== 0) return;
      mousePointerId = e.pointerId;
      grabber.setPointerCapture(e.pointerId);
      beginDrag(e.clientX, e.clientY, e.target);
    });
    grabber.addEventListener("pointermove", (e) => {
      if (e.pointerId !== mousePointerId) return;
      moveDrag(e.clientX, e.clientY, () => e.preventDefault());
    });
    const endMouse = (e: PointerEvent) => {
      if (e.pointerId !== mousePointerId) return;
      mousePointerId = null;
      endDrag();
    };
    grabber.addEventListener("pointerup", endMouse);
    grabber.addEventListener("pointercancel", endMouse);

    const toggleGrabber = () => {
      if (!active || performance.now() < suppressClickUntil) return;
      applySnap(nextGrabberSnap(snap));
    };
    grabber.addEventListener("click", toggleGrabber);
    grabber.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleGrabber();
      }
    });
  }

  // Swallow stray click right after a vertical sheet drag finishes.
  panel.addEventListener("click", (e) => {
    if (performance.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  window.addEventListener("resize", syncMode);
  window.visualViewport?.addEventListener("resize", syncMode);
  syncMode();

  return {
    isMobile: () => active,
    getSnap: () => snap,
    setSnap: applySnap,
    getVisibleHeight: () => (active ? detents[snap] : panel.getBoundingClientRect().height),
    refreshLabel: updateGrabberA11y,
  };
}
