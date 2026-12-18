import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';

interface ListScrollControlsProps {
  scrollRef: React.RefObject<HTMLElement | null>;
  contentKey?: string | number;
  testIdPrefix?: string;
  className?: string;
}

interface ScrollState {
  hasOverflow: boolean;
  canScrollUp: boolean;
  canScrollDown: boolean;
}

export const ListScrollControls: React.FC<ListScrollControlsProps> = ({
  scrollRef,
  contentKey,
  testIdPrefix,
  className = '',
}) => {
  const lang = useAppStore((s) => s.language);
  const t = getTranslator(lang);

  const [scrollState, setScrollState] = useState<ScrollState>({
    hasOverflow: false,
    canScrollUp: false,
    canScrollDown: false,
  });

  const holdTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const didHoldRef = useRef(false);
  const holdDirRef = useRef<-1 | 1 | 0>(0);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setScrollState((prev) =>
        !prev.hasOverflow && !prev.canScrollUp && !prev.canScrollDown
          ? prev
          : { hasOverflow: false, canScrollUp: false, canScrollDown: false },
      );
      return;
    }

    const overflowPx = el.scrollHeight - el.clientHeight;
    const hasOverflow = overflowPx > 4;
    const canScrollUp = hasOverflow && el.scrollTop > 2;
    const canScrollDown = hasOverflow && el.scrollTop < overflowPx - 2;

    setScrollState((prev) => {
      if (
        prev.hasOverflow === hasOverflow &&
        prev.canScrollUp === canScrollUp &&
        prev.canScrollDown === canScrollDown
      ) {
        return prev;
      }
      return { hasOverflow, canScrollUp, canScrollDown };
    });
  }, [scrollRef]);

  const stopHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastTsRef.current = null;
    holdDirRef.current = 0;
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const onScroll = () => measure();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
    }

    const rafId = window.requestAnimationFrame(measure);
    const settleId = window.setTimeout(measure, 120);

    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleId);
    };
  }, [scrollRef, measure, contentKey]);

  useEffect(() => {
    const handleGlobalRelease = () => stopHold();
    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    window.addEventListener('mouseup', handleGlobalRelease);
    return () => {
      stopHold();
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
      window.removeEventListener('mouseup', handleGlobalRelease);
    };
  }, [stopHold]);

  const startHold = (dir: -1 | 1) => {
    stopHold();
    didHoldRef.current = false;
    holdDirRef.current = dir;

    holdTimerRef.current = window.setTimeout(() => {
      didHoldRef.current = true;
      lastTsRef.current = null;

      const tick = (ts: number) => {
        const el = scrollRef.current;
        if (!el || holdDirRef.current !== dir) {
          stopHold();
          return;
        }
        if (lastTsRef.current === null) {
          lastTsRef.current = ts;
        }
        const dtSec = Math.min(0.05, Math.max(0.008, (ts - lastTsRef.current) / 1000));
        lastTsRef.current = ts;
        const speedPxPerSec = Math.max(650, el.clientHeight * 1.4);
        el.scrollTop += dir * speedPxPerSec * dtSec;
        measure();
        rafRef.current = window.requestAnimationFrame(tick);
      };

      rafRef.current = window.requestAnimationFrame(tick);
    }, 220);
  };

  const handleClickStep = (dir: -1 | 1) => {
    if (didHoldRef.current) {
      didHoldRef.current = false;
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(160, Math.round(el.clientHeight * 0.7));
    try {
      if (typeof el.scrollBy === 'function') {
        el.scrollBy({ top: dir * step, behavior: 'smooth' });
      } else {
        el.scrollTop += dir * step;
      }
    } catch {
      el.scrollTop += dir * step;
    }
    window.setTimeout(measure, 180);
  };

  if (!scrollState.hasOverflow) return null;

  const usePointerEvents = typeof window !== 'undefined' && 'PointerEvent' in window;

  return (
    <div
      className={`tv-hide absolute bottom-3 end-3 z-20 flex flex-col gap-2 pointer-events-none ${className}`}
    >
      <button
        type="button"
        disabled={!scrollState.canScrollUp}
        data-testid={testIdPrefix ? `${testIdPrefix}-scroll-up` : undefined}
        aria-label={t.scrollUp}
        title={t.scrollUp}
        onClick={() => handleClickStep(-1)}
        onPointerDown={usePointerEvents ? () => startHold(-1) : undefined}
        onPointerUp={usePointerEvents ? stopHold : undefined}
        onPointerLeave={usePointerEvents ? stopHold : undefined}
        onPointerCancel={usePointerEvents ? stopHold : undefined}
        onMouseDown={!usePointerEvents ? () => startHold(-1) : undefined}
        onMouseUp={!usePointerEvents ? stopHold : undefined}
        onMouseLeave={!usePointerEvents ? stopHold : undefined}
        className={`pointer-events-auto w-11 h-11 min-w-[44px] min-h-[44px] rounded-2xl border-2 flex items-center justify-center shadow-lg transition ${
          scrollState.canScrollUp
            ? 'bg-[#0F172A] hover:bg-[#162033] border-[#06B6D4] text-[#67E8F9] cursor-pointer'
            : 'bg-[#0B1221] border-[#1E293B] text-[#475569] opacity-45 cursor-not-allowed'
        }`}
      >
        <ChevronUp className="w-6 h-6" />
      </button>

      <button
        type="button"
        disabled={!scrollState.canScrollDown}
        data-testid={testIdPrefix ? `${testIdPrefix}-scroll-down` : undefined}
        aria-label={t.scrollDown}
        title={t.scrollDown}
        onClick={() => handleClickStep(1)}
        onPointerDown={usePointerEvents ? () => startHold(1) : undefined}
        onPointerUp={usePointerEvents ? stopHold : undefined}
        onPointerLeave={usePointerEvents ? stopHold : undefined}
        onPointerCancel={usePointerEvents ? stopHold : undefined}
        onMouseDown={!usePointerEvents ? () => startHold(1) : undefined}
        onMouseUp={!usePointerEvents ? stopHold : undefined}
        onMouseLeave={!usePointerEvents ? stopHold : undefined}
        className={`pointer-events-auto w-11 h-11 min-w-[44px] min-h-[44px] rounded-2xl border-2 flex items-center justify-center shadow-lg transition ${
          scrollState.canScrollDown
            ? 'bg-[#0F172A] hover:bg-[#162033] border-[#06B6D4] text-[#67E8F9] cursor-pointer'
            : 'bg-[#0B1221] border-[#1E293B] text-[#475569] opacity-45 cursor-not-allowed'
        }`}
      >
        <ChevronDown className="w-6 h-6" />
      </button>
    </div>
  );
};
