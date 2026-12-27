// SPDX-License-Identifier: GPL-3.0-or-later
// Reusable Flyme segmented control renderer that preserves the sliding thumb DOM node.

export interface SegmentItem {
  v: string;
  label: string;
  sub?: string;
}

export function thumbGeometry(index: number, count: number): { width: string; transform: string } | null {
  if (count <= 0 || index < 0 || index >= count) {
    return null;
  }
  return {
    width: `calc((100% - 4px) / ${count})`,
    transform: `translateX(${index * 100}%)`,
  };
}

export function shouldAnimateThumb(isInitialMount: boolean, prevCount: number, nextCount: number): boolean {
  return !isInitialMount && prevCount === nextCount;
}

export function canReuseButtons(prevValues: readonly string[], nextItems: readonly SegmentItem[]): boolean {
  if (prevValues.length !== nextItems.length) {
    return false;
  }
  for (let i = 0; i < nextItems.length; i += 1) {
    if (prevValues[i] !== nextItems[i].v) {
      return false;
    }
  }
  return true;
}

function setButtonContent(button: HTMLButtonElement, item: SegmentItem): void {
  const nextSub = item.sub ?? "";
  if (button.dataset.label === item.label && button.dataset.sub === nextSub) {
    return;
  }
  button.dataset.label = item.label;
  button.dataset.sub = nextSub;
  button.textContent = item.label;
  if (item.sub) {
    const small = document.createElement("small");
    small.textContent = item.sub;
    button.appendChild(small);
  }
}

/**
 * Render or update a segmented control in place so `.thumb` keeps its live DOM
 * node and transitions smoothly between positions on every click.
 */
export function renderSegmented(
  host: HTMLElement,
  items: readonly SegmentItem[],
  value: string,
  onPick: (value: string) => void,
): void {
  let thumb = host.querySelector<HTMLElement>(":scope > .thumb");
  const isInitialMount = !thumb;
  if (!thumb) {
    thumb = document.createElement("span");
    thumb.className = "thumb";
    thumb.setAttribute("aria-hidden", "true");
    thumb.style.transition = "none";
    host.prepend(thumb);
  }

  const existing = [...host.querySelectorAll<HTMLButtonElement>(":scope > button")];
  const prevValues = existing.map((b) => b.dataset.v ?? "");
  let buttons: HTMLButtonElement[];

  if (canReuseButtons(prevValues, items)) {
    buttons = existing;
    for (let i = 0; i < items.length; i += 1) {
      const btn = buttons[i];
      const item = items[i];
      btn.setAttribute("aria-selected", String(item.v === value));
      setButtonContent(btn, item);
      btn.onclick = () => onPick(item.v);
    }
  } else {
    for (const old of existing) {
      old.remove();
    }
    buttons = items.map((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.dataset.v = item.v;
      btn.setAttribute("aria-selected", String(item.v === value));
      setButtonContent(btn, item);
      btn.onclick = () => onPick(item.v);
      host.appendChild(btn);
      return btn;
    });
  }

  const animate = shouldAnimateThumb(isInitialMount, prevValues.length, items.length);
  if (!animate) {
    thumb.style.transition = "none";
  }

  const activeIndex = items.findIndex((item) => item.v === value);
  const geom = thumbGeometry(activeIndex, items.length);
  if (geom) {
    thumb.style.opacity = "";
    thumb.style.width = geom.width;
    thumb.style.transform = geom.transform;
  } else {
    thumb.style.opacity = "0";
  }

  if (!animate) {
    // Commit initial or resized geometry before re-enabling slide transitions.
    void thumb.offsetWidth;
    thumb.style.transition = "";
  }
}
