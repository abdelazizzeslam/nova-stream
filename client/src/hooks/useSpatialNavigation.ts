import { useEffect } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getFocusableScopeRoot(): ParentNode {
  const modals = document.querySelectorAll<HTMLElement>('[data-focus-scope="modal"]');
  if (modals.length > 0) {
    return modals[modals.length - 1];
  }
  return document;
}

function getFocusableElements(): HTMLElement[] {
  const root = getFocusableScopeRoot();
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-focusable="true"]'));
  return nodes.filter(isElementVisible);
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
 * Handles ArrowUp/Down/Left/Right, Enter, and Escape/Backspace.
 */
export function useSpatialNavigation(options: {
  enabled?: boolean;
  onBack?: () => void;
}) {
  const { enabled = true, onBack } = options;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const isTextInput =
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT');

      if (e.key === 'Escape' || (e.key === 'Backspace' && !isTextInput)) {
        if (isTextInput && e.key === 'Escape') {
          active.blur();
          e.preventDefault();
          return;
        }
        if (onBack) {
          e.preventDefault();
          onBack();
        }
        return;
      }

      if (isTextInput) {
        // Allow horizontal cursor movement inside inputs; allow Up/Down to escape input
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter') {
          return;
        }
      }

      const dirMap: Record<string, Direction | undefined> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
      };

      const dir = dirMap[e.key];
      if (!dir) return;

      const candidates = getFocusableElements();
      if (candidates.length === 0) return;

      e.preventDefault();

      if (!active || !candidates.includes(active)) {
        const first = candidates[0];
        first.focus({ preventScroll: true });
        first.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        return;
      }

      const next = pickNextElement(active, candidates, dir);
      if (next) {
        next.focus({ preventScroll: true });
        next.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, onBack]);
}
