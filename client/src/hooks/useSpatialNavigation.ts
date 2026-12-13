import { useEffect } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';
type KeyAction = Direction | 'enter' | 'back' | 'backspace' | null;

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (window.getComputedStyle(el).visibility === 'hidden') return false;
  return true;
}

function safeFocus(el: HTMLElement, scrollBehavior: ScrollBehavior = 'auto'): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  try {
    el.scrollIntoView({ behavior: scrollBehavior, block: 'nearest', inline: 'nearest' });
  } catch {
    el.scrollIntoView(false);
  }
}

function isEditableInput(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(inputType);
  }
  return false;
}

function resolveKeyAction(e: KeyboardEvent): KeyAction {
  const code = e.keyCode || e.which || 0;
  if (e.key === 'ArrowLeft' || e.key === 'Left' || code === 37) return 'left';
  if (e.key === 'ArrowUp' || e.key === 'Up' || code === 38) return 'up';
  if (e.key === 'ArrowRight' || e.key === 'Right' || code === 39) return 'right';
  if (e.key === 'ArrowDown' || e.key === 'Down' || code === 40) return 'down';
  if (e.key === 'Enter' || code === 13) return 'enter';
  if (
    e.key === 'Escape' ||
    e.key === 'Esc' ||
    e.key === 'GoBack' ||
    e.key === 'BrowserBack' ||
    code === 27 ||
    code === 461 ||
    code === 10009
  ) {
    return 'back';
  }
  if (e.key === 'Backspace' || code === 8) return 'backspace';
  return null;
}

function getFocusableScopeRoot(): ParentNode {
  const modals = document.querySelectorAll<HTMLElement>('[data-focus-scope="modal"]');
  if (modals.length > 0) {
    return modals[modals.length - 1];
  }
  return document;
}

function getFocusableElements(root: ParentNode = getFocusableScopeRoot()): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-focusable="true"]'));
  return nodes.filter(isElementVisible);
}

function getGroupElements(root: ParentNode, group: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(`[data-nav-group="${group}"]`))
    .filter(isElementVisible)
    .sort(
      (a, b) =>
        Number(a.getAttribute('data-nav-index') || 0) -
        Number(b.getAttribute('data-nav-index') || 0),
    );
}

function findByNavIndex(items: HTMLElement[], idx: number): HTMLElement | null {
  return items.find((el) => Number(el.getAttribute('data-nav-index')) === idx) || null;
}

function findActiveCategory(root: ParentNode): HTMLElement | null {
  const activeCat = root.querySelector<HTMLElement>(
    '[data-nav-group="categories"][data-nav-active="true"]',
  );
  if (activeCat && isElementVisible(activeCat)) return activeCat;
  const catItems = getGroupElements(root, 'categories');
  return catItems[0] || null;
}

function findFirstVisibleContent(root: ParentNode): HTMLElement | null {
  const contentItems = getGroupElements(root, 'content');
  if (contentItems.length === 0) return null;

  const viewportH = window.innerHeight || document.documentElement.clientHeight || 800;
  let partialMatch: HTMLElement | null = null;

  for (const el of contentItems) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom > 40 && rect.top < viewportH - 20) {
      if (rect.top >= 0) return el;
      if (!partialMatch) partialMatch = el;
    }
  }

  return partialMatch || contentItems[0] || null;
}

function findPreferredInitialElement(
  root: ParentNode,
  candidates: HTMLElement[],
): HTMLElement | null {
  const activeCat = findActiveCategory(root);
  if (activeCat) return activeCat;

  const visibleContent = findFirstVisibleContent(root);
  if (visibleContent) return visibleContent;

  const mainEl =
    root instanceof Document || root instanceof Element ? root.querySelector('main') : null;
  if (mainEl) {
    const mainCandidate = candidates.find(
      (el) => mainEl.contains(el) && !isEditableInput(el),
    );
    if (mainCandidate) return mainCandidate;
  }

  return candidates[0] || null;
}

function pickNextElement(
  current: HTMLElement,
  candidates: HTMLElement[],
  dir: Direction,
): HTMLElement | null {
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const rect = el.getBoundingClientRect();
    const tx = rect.left + rect.width / 2;
    const ty = rect.top + rect.height / 2;

    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let orthogonal = 0;

    if (dir === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      orthogonal = Math.abs(dy);
    } else if (dir === 'left') {
      if (dx >= -6) continue;
      primary = -dx;
      orthogonal = Math.abs(dy);
    } else if (dir === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      orthogonal = Math.abs(dx);
    } else if (dir === 'up') {
      if (dy >= -6) continue;
      primary = -dy;
      orthogonal = Math.abs(dx);
    }

    // Strongly favor aligned rows/columns for predictable TV remote feel
    const score = primary + orthogonal * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

/**
 * Global 10-foot Smart TV D-Pad Spatial Navigation hook.
 * Intercepts TV remote keydown events in capture phase (preventing virtual mouse hijacking on LG WebOS/Tizen)
 * and provides structured linear/grid group navigation alongside spatial fallback.
 */
export function useSpatialNavigation(options: {
  enabled?: boolean;
  onBack?: () => void;
  screenKey?: string;
}) {
  const { enabled = true, onBack, screenKey } = options;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const action = resolveKeyAction(e);
      if (!action) return;

      const active = document.activeElement as HTMLElement | null;
      const isTextInput = isEditableInput(active);

      if (action === 'back' || (action === 'backspace' && !isTextInput)) {
        if (isTextInput && action === 'back' && active) {
          active.blur();
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (onBack) {
          e.preventDefault();
          e.stopPropagation();
          onBack();
        }
        return;
      }

      if (action === 'backspace') {
        return;
      }

      const root = getFocusableScopeRoot();
      const candidates = getFocusableElements(root);

      if (action === 'enter') {
        if (isTextInput) return;
        if (candidates.length === 0) return;

        if (!active || active === document.body || !candidates.includes(active)) {
          const initial = findPreferredInitialElement(root, candidates);
          if (initial) {
            safeFocus(initial, 'auto');
          }
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        const code = e.keyCode || e.which || 0;
        const isLegacyEnter = e.key !== 'Enter' && code === 13;
        const isNonNativeTrigger =
          active.tagName !== 'BUTTON' &&
          active.tagName !== 'A' &&
          active.tagName !== 'INPUT';

        if (isLegacyEnter || isNonNativeTrigger) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        }
        return;
      }

      const dir: Direction = action;

      if (isTextInput && active) {
        if (
          dir === 'left' ||
          dir === 'right' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT'
        ) {
          return;
        }
      }

      // Immediately lock arrow keys so Smart TV browsers (LG WebOS / Tizen) do not move virtual cursor
      e.preventDefault();
      e.stopPropagation();

      if (candidates.length === 0) return;

      if (!active || active === document.body || !candidates.includes(active)) {
        const initial = findPreferredInitialElement(root, candidates);
        if (initial) {
          safeFocus(initial, 'auto');
        }
        return;
      }

      const isRtl = document.documentElement.dir === 'rtl';
      const toContentDir: Direction = isRtl ? 'left' : 'right';
      const nextInRowDir: Direction = isRtl ? 'left' : 'right';
      const prevInRowDir: Direction = isRtl ? 'right' : 'left';
      const navGroup = active.getAttribute('data-nav-group');

      // Case A: Categories Sidebar (strict linear index navigation)
      if (navGroup === 'categories') {
        const idx = Number(active.getAttribute('data-nav-index'));
        const catItems = getGroupElements(root, 'categories');

        if (dir === 'down') {
          const target = findByNavIndex(catItems, idx + 1);
          if (target) safeFocus(target, 'auto');
          return;
        }

        if (dir === 'up') {
          if (idx > 0) {
            const target = findByNavIndex(catItems, idx - 1);
            if (target) safeFocus(target, 'auto');
            return;
          }
          const above = pickNextElement(active, candidates, 'up');
          if (above) safeFocus(above, 'auto');
          return;
        }

        if (dir === toContentDir) {
          const target =
            findFirstVisibleContent(root) || pickNextElement(active, candidates, dir);
          if (target) safeFocus(target, 'smooth');
          return;
        }

        return;
      }

      // Case B: Content List / Grid
      if (navGroup === 'content') {
        const idx = Number(active.getAttribute('data-nav-index'));
        const cols = Math.max(1, Number(active.getAttribute('data-nav-cols')) || 1);
        const col = active.hasAttribute('data-nav-col')
          ? Number(active.getAttribute('data-nav-col'))
          : idx % cols;
        const contentItems = getGroupElements(root, 'content');

        if (dir === 'down') {
          let target = findByNavIndex(contentItems, idx + cols);
          if (!target && cols > 1) {
            const nextRow = Math.floor(idx / cols) + 1;
            const nextRowItems = contentItems.filter(
              (el) => Math.floor(Number(el.getAttribute('data-nav-index')) / cols) === nextRow,
            );
            if (nextRowItems.length > 0) {
              target = nextRowItems[nextRowItems.length - 1];
            }
          }
          if (target) safeFocus(target, 'smooth');
          return;
        }

        if (dir === 'up') {
          if (idx >= cols) {
            const target = findByNavIndex(contentItems, idx - cols);
            if (target) safeFocus(target, 'smooth');
            return;
          }
          const above = pickNextElement(active, candidates, 'up');
          if (above) safeFocus(above, 'smooth');
          return;
        }

        if (dir === prevInRowDir) {
          if (col > 0) {
            const target = findByNavIndex(contentItems, idx - 1);
            if (target) safeFocus(target, 'smooth');
            return;
          }
          const activeCat =
            findActiveCategory(root) || pickNextElement(active, candidates, dir);
          if (activeCat) safeFocus(activeCat, 'auto');
          return;
        }

        if (dir === nextInRowDir) {
          if (cols > 1) {
            if (col < cols - 1) {
              const target = findByNavIndex(contentItems, idx + 1);
              if (target) safeFocus(target, 'smooth');
            }
            return;
          }
          // For single-column rows (Live TV), allow navigating horizontally to Favorite / Play buttons
        }
      }

      // Case C: Fallback spatial navigation
      const next = pickNextElement(active, candidates, dir);
      if (next) {
        safeFocus(next, 'smooth');
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [enabled, onBack]);

  // Auto-focus first meaningful element when opening non-onboarding screens
  useEffect(() => {
    if (!enabled || !screenKey || screenKey === 'onboarding') return;

    const timer = window.setTimeout(() => {
      if (document.querySelector('[data-focus-scope="modal"]')) return;

      const candidates = getFocusableElements(document);
      if (candidates.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      const hasVisibleCategories = getGroupElements(document, 'categories').length > 0;
      const mainEl = document.querySelector('main');
      const needsCategoryFocus =
        hasVisibleCategories && (!active || !mainEl || !mainEl.contains(active));

      const isFocusLost =
        !active ||
        active === document.body ||
        active === document.documentElement ||
        !candidates.includes(active);

      if (!isFocusLost && !needsCategoryFocus) return;

      const initial = findPreferredInitialElement(document, candidates);
      if (initial && !isEditableInput(initial)) {
        try {
          initial.focus({ preventScroll: true });
        } catch {
          initial.focus();
        }
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [enabled, screenKey]);
}
