import { useEffect, useRef } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';
type KeyAction = Direction | 'enter' | 'back' | 'backspace' | null;

const backHandlerStack: Array<{ id: symbol; fn: () => void }> = [];
const keyInterceptorStack: Array<{ id: symbol; fn: (e: KeyboardEvent) => boolean }> = [];
const lastContentIndexByScope = new Map<string, number>();
let currentTvFocusedEl: HTMLElement | null = null;

function syncTvFocusedClass(next: HTMLElement | null): void {
  if (currentTvFocusedEl && currentTvFocusedEl !== next) {
    currentTvFocusedEl.classList.remove('tv-focused');
  }
  if (typeof document !== 'undefined') {
    const stale = document.querySelectorAll('.tv-focused');
    for (let i = 0; i < stale.length; i++) {
      if (stale[i] !== next) {
        stale[i].classList.remove('tv-focused');
      }
    }
  }
  if (next && next.getAttribute('data-focusable') === 'true') {
    next.classList.add('tv-focused');
    currentTvFocusedEl = next;
  } else {
    currentTvFocusedEl = null;
  }
}

/**
 * Registers a LIFO Back/Escape handler while `active` is true.
 * Used by modals and overlays so LG TV Back (keyCode 461) / Escape steps back cleanly one level.
 */
export function useBackHandler(active: boolean, handler: () => void): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    const id = Symbol('back-handler');
    backHandlerStack.push({ id, fn: () => handlerRef.current() });
    return () => {
      const idx = backHandlerStack.findIndex((item) => item.id === id);
      if (idx >= 0) backHandlerStack.splice(idx, 1);
    };
  }, [active]);
}

/**
 * Registers a LIFO capture-phase keydown interceptor while `active` is true.
 * If the top-most interceptor returns `true`, spatial navigation skips default handling for that event.
 */
export function useKeyInterceptor(active: boolean, handler: (e: KeyboardEvent) => boolean): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    const id = Symbol('key-interceptor');
    keyInterceptorStack.push({ id, fn: (e) => handlerRef.current(e) });
    return () => {
      const idx = keyInterceptorStack.findIndex((item) => item.id === id);
      if (idx >= 0) keyInterceptorStack.splice(idx, 1);
    };
  }, [active]);
}

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none') return false;
  return true;
}

function safeFocus(el: HTMLElement, scrollBehavior: ScrollBehavior = 'smooth'): void {
  syncTvFocusedClass(el);
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  if (document.activeElement === el || el.getAttribute('data-focusable') === 'true') {
    syncTvFocusedClass(el);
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

function getTopModal(): HTMLElement | null {
  const modals = document.querySelectorAll<HTMLElement>('[data-focus-scope="modal"]');
  return modals.length > 0 ? modals[modals.length - 1] : null;
}

function getFocusableScopeRoot(): ParentNode {
  return getTopModal() || document;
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
  const autoFocus = candidates.find((el) => el.getAttribute('data-auto-focus') === 'true');
  if (autoFocus) return autoFocus;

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

function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = el.parentElement;
  while (cur && cur !== document.body) {
    const style = window.getComputedStyle(cur);
    if (
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      cur.scrollHeight > cur.clientHeight + 4
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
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

function getScopeKey(screenKey: string | undefined, root: ParentNode): string {
  const activeCat = findActiveCategory(root);
  const catIdx = activeCat ? activeCat.getAttribute('data-nav-index') || '0' : 'none';
  return `${screenKey || 'app'}:${catIdx}`;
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
  const screenKeyRef = useRef(screenKey);
  screenKeyRef.current = screenKey;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (keyInterceptorStack.length > 0) {
        const topInterceptor = keyInterceptorStack[keyInterceptorStack.length - 1];
        if (topInterceptor.fn(e)) {
          return;
        }
      }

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
        if (backHandlerStack.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          backHandlerStack[backHandlerStack.length - 1].fn();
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
            safeFocus(initial, 'smooth');
          }
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        if (active.getAttribute('data-nav-group') === 'categories') {
          const scopePrefix = `${screenKeyRef.current || 'app'}:`;
          const clickedCatIdx = active.getAttribute('data-nav-index') || '0';
          lastContentIndexByScope.delete(`${scopePrefix}${clickedCatIdx}`);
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
          safeFocus(initial, 'smooth');
        }
        return;
      }

      const isRtl = document.documentElement.dir === 'rtl';
      const toContentDir: Direction = isRtl ? 'left' : 'right';
      const nextInRowDir: Direction = isRtl ? 'left' : 'right';
      const prevInRowDir: Direction = isRtl ? 'right' : 'left';
      const navGroup = active.getAttribute('data-nav-group');
      const scopeKey = getScopeKey(screenKeyRef.current, root);

      // Case A: Categories Sidebar (strict linear index navigation)
      if (navGroup === 'categories') {
        const idx = Number(active.getAttribute('data-nav-index'));
        const catItems = getGroupElements(root, 'categories');

        if (dir === 'down') {
          const target = findByNavIndex(catItems, idx + 1);
          if (target) safeFocus(target, 'smooth');
          return;
        }

        if (dir === 'up') {
          if (idx > 0) {
            const target = findByNavIndex(catItems, idx - 1);
            if (target) safeFocus(target, 'smooth');
            return;
          }
          const above = pickNextElement(active, candidates, 'up');
          if (above) safeFocus(above, 'smooth');
          return;
        }

        if (dir === toContentDir) {
          const contentItems = getGroupElements(root, 'content');
          const rememberedIdx = lastContentIndexByScope.get(scopeKey);
          const rememberedTarget =
            rememberedIdx !== undefined ? findByNavIndex(contentItems, rememberedIdx) : null;
          const target =
            rememberedTarget ||
            findFirstVisibleContent(root) ||
            pickNextElement(active, candidates, dir);
          if (target) safeFocus(target, 'smooth');
          return;
        }

        return;
      }

      // Case B: Content List / Grid
      if (navGroup === 'content') {
        const idx = Number(active.getAttribute('data-nav-index'));
        const cols = Math.max(1, Number(active.getAttribute('data-nav-cols')) || 1);
        const total = Number(active.getAttribute('data-nav-total') || 0);
        const col = active.hasAttribute('data-nav-col')
          ? Number(active.getAttribute('data-nav-col'))
          : idx % cols;
        const contentItems = getGroupElements(root, 'content');

        const focusContent = (target: HTMLElement) => {
          const nextIdx = Number(target.getAttribute('data-nav-index'));
          if (Number.isFinite(nextIdx)) {
            lastContentIndexByScope.set(scopeKey, nextIdx);
          }
          safeFocus(target, 'smooth');
        };

        if (dir === 'down') {
          const targetIdx = idx + cols;
          let target = findByNavIndex(contentItems, targetIdx);
          if (!target && cols > 1) {
            const nextRow = Math.floor(idx / cols) + 1;
            const nextRowItems = contentItems.filter(
              (el) => Math.floor(Number(el.getAttribute('data-nav-index')) / cols) === nextRow,
            );
            if (nextRowItems.length > 0) {
              target = nextRowItems[nextRowItems.length - 1];
            }
          }
          if (target) {
            focusContent(target);
            return;
          }
          // Virtualized list catch-up on fast key repeat
          if (total > 0 && targetIdx < total) {
            const scroller = findScrollableAncestor(active);
            if (scroller) {
              scroller.scrollTop += Math.max(120, active.offsetHeight || 120);
              window.requestAnimationFrame(() => {
                const refreshed = getGroupElements(root, 'content');
                const hit =
                  findByNavIndex(refreshed, targetIdx) || refreshed[refreshed.length - 1];
                if (hit) focusContent(hit);
              });
            }
          }
          return;
        }

        if (dir === 'up') {
          if (idx >= cols) {
            const targetIdx = idx - cols;
            const target = findByNavIndex(contentItems, targetIdx);
            if (target) {
              focusContent(target);
              return;
            }
            const scroller = findScrollableAncestor(active);
            if (scroller) {
              scroller.scrollTop = Math.max(
                0,
                scroller.scrollTop - Math.max(120, active.offsetHeight || 120),
              );
              window.requestAnimationFrame(() => {
                const refreshed = getGroupElements(root, 'content');
                const hit = findByNavIndex(refreshed, targetIdx) || refreshed[0];
                if (hit) focusContent(hit);
              });
            }
            return;
          }
          const above = pickNextElement(active, candidates, 'up');
          if (above) safeFocus(above, 'smooth');
          return;
        }

        if (dir === prevInRowDir) {
          if (col > 0) {
            const target = findByNavIndex(contentItems, idx - 1);
            if (target) focusContent(target);
            return;
          }
          lastContentIndexByScope.set(scopeKey, idx);
          const activeCat =
            findActiveCategory(root) || pickNextElement(active, candidates, dir);
          if (activeCat) safeFocus(activeCat, 'smooth');
          return;
        }

        if (dir === nextInRowDir) {
          if (cols > 1) {
            if (col < cols - 1) {
              const target = findByNavIndex(contentItems, idx + 1);
              if (target) focusContent(target);
            }
            return;
          }
          // For single-column rows (Live TV), allow navigating horizontally to Favorite / Play buttons
        }
      }

      // Case C: Fallback spatial navigation
      const next = pickNextElement(active, candidates, dir);
      if (next) {
        if (next.getAttribute('data-nav-group') === 'content') {
          const nextIdx = Number(next.getAttribute('data-nav-index'));
          if (Number.isFinite(nextIdx)) {
            lastContentIndexByScope.set(scopeKey, nextIdx);
          }
        }
        safeFocus(next, 'smooth');
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [enabled, onBack]);

  // Global focusin / focusout sync so .tv-focused is always accurate across all LG webOS engines
  useEffect(() => {
    if (!enabled) return;

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      syncTvFocusedClass(target);
    };

    const handleFocusOut = (e: FocusEvent) => {
      const related = e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
      if (!related) {
        syncTvFocusedClass(null);
      }
    };

    const initialActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (initialActive && initialActive.getAttribute('data-focusable') === 'true') {
      syncTvFocusedClass(initialActive);
    }

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
    };
  }, [enabled]);

  // Auto-focus first meaningful element whenever a screen mounts or transitions
  useEffect(() => {
    if (!enabled || !screenKey) return;

    const ensureInitialFocus = () => {
      if (getTopModal()) return;

      const candidates = getFocusableElements(document);
      if (candidates.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      const hasVisibleCategories = getGroupElements(document, 'categories').length > 0;
      const mainEl = document.querySelector('main');
      const needsCategoryFocus =
        hasVisibleCategories && (!active || !mainEl || !mainEl.contains(active));
      const hasExplicitAutoFocus = candidates.some(
        (el) => el.getAttribute('data-auto-focus') === 'true',
      );

      const isFocusLost =
        !active ||
        active === document.body ||
        active === document.documentElement ||
        !candidates.includes(active);

      if (!isFocusLost && !needsCategoryFocus && !hasExplicitAutoFocus) {
        syncTvFocusedClass(active);
        return;
      }
      if (active && mainEl && mainEl.contains(active) && candidates.includes(active) && !needsCategoryFocus) {
        syncTvFocusedClass(active);
        return;
      }

      const initial = findPreferredInitialElement(document, candidates);
      if (initial) {
        safeFocus(initial, 'auto');
      }
    };

    const timer1 = window.setTimeout(ensureInitialFocus, 60);
    const timer2 = window.setTimeout(ensureInitialFocus, 180);

    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
    };
  }, [enabled, screenKey]);

  // Modal focus trapping & restoration when modals mount/unmount
  useEffect(() => {
    if (!enabled || typeof MutationObserver === 'undefined') return;

    const restoreStack: Array<{ modal: HTMLElement; opener: HTMLElement | null }> = [];
    let currentTopModal: HTMLElement | null = getTopModal();
    let timerId: number | null = null;

    const focusTopModal = (modal: HTMLElement) => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        if (!modal.isConnected || getTopModal() !== modal) return;
        const active = document.activeElement as HTMLElement | null;
        if (active && modal.contains(active) && isElementVisible(active)) return;
        const candidates = getFocusableElements(modal);
        const preferred = findPreferredInitialElement(modal, candidates);
        if (preferred) {
          safeFocus(preferred, 'auto');
        }
      }, 30);
    };

    if (currentTopModal) {
      restoreStack.push({
        modal: currentTopModal,
        opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      });
      focusTopModal(currentTopModal);
    }

    const observer = new MutationObserver(() => {
      const nextTopModal = getTopModal();
      if (nextTopModal === currentTopModal) return;

      if (nextTopModal) {
        const existingIdx = restoreStack.findIndex((item) => item.modal === nextTopModal);
        if (existingIdx >= 0) {
          // Top modal closed, revealed an underlying modal
          while (restoreStack.length > existingIdx + 1) {
            restoreStack.pop();
          }
        } else {
          const prevActive =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          restoreStack.push({ modal: nextTopModal, opener: prevActive });
        }
        currentTopModal = nextTopModal;
        focusTopModal(nextTopModal);
      } else {
        // All modals closed; restore opener focus if valid, else focus main screen preferred element
        let openerToRestore: HTMLElement | null = null;
        while (restoreStack.length > 0) {
          const popped = restoreStack.pop()!;
          if (popped.opener && isElementVisible(popped.opener)) {
            openerToRestore = popped.opener;
          }
        }
        currentTopModal = null;
        if (timerId !== null) window.clearTimeout(timerId);
        timerId = window.setTimeout(() => {
          if (getTopModal()) return;
          if (openerToRestore && isElementVisible(openerToRestore)) {
            safeFocus(openerToRestore, 'auto');
            return;
          }
          const candidates = getFocusableElements(document);
          const preferred = findPreferredInitialElement(document, candidates);
          if (preferred) safeFocus(preferred, 'auto');
        }, 30);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [enabled]);
}
