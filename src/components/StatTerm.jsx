import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Info } from 'lucide-react';
import { findStatEntry } from '../data/statDictionary.js';
import './StatTerm.css';

/**
 * Shared context connecting inline <StatTerm /> tooltips to the global <GlossaryDrawer />.
 */
export const GlossaryContext = createContext({
  openGlossary: () => {},
  closeGlossary: () => {},
  activeSport: undefined,
});

export function useGlossary() {
  return useContext(GlossaryContext);
}

/**
 * Inline stat term wrapper with a portal-rendered, viewport-clamped Obsidian tooltip.
 * Automatically falls back to plain children if the term is not found in statDictionary.js.
 *
 * Props:
 * - term: string (stat id, abbreviation, or label matched via findStatEntry)
 * - sport?: 'football' | 'mbb' | 'wbb' | 'wvb' | 'wsoc' | 'general'
 * - children?: React.ReactNode (defaults to term or entry.abbr)
 * - showIcon?: boolean (optional subtle info icon)
 * - className?: string
 * - openOnClick?: boolean (default true; set false inside sortable table headers)
 * - onOpenGlossary?: (termId: string, sport?: string) => void
 */
export default function StatTerm({
  term,
  sport,
  children,
  showIcon = false,
  className = '',
  openOnClick = true,
  onOpenGlossary,
}) {
  const glossaryCtx = useGlossary();
  const resolvedSport = sport || glossaryCtx?.activeSport || undefined;
  const lookupKey =
    term || (typeof children === 'string' ? children : '');
  const entry = lookupKey ? findStatEntry(lookupKey, resolvedSport) : null;

  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState({
    top: -9999,
    left: -9999,
    placement: 'top',
    arrowLeft: 140,
  });

  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const closeTimerRef = useRef(null);
  const tooltipId = useId();

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeNow = useCallback(() => {
    clearCloseTimer();
    setIsOpen(false);
  }, [clearCloseTimer]);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setIsOpen(false);
    }, 150);
  }, [clearCloseTimer]);

  const openNow = useCallback(() => {
    clearCloseTimer();
    setIsOpen(true);
  }, [clearCloseTimer]);

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const popEl = popoverRef.current;
    if (!triggerEl || !popEl || typeof window === 'undefined') return;

    const rect = triggerEl.getBoundingClientRect();
    const popRect = popEl.getBoundingClientRect();
    const popW = popRect.width || 300;
    const popH = popRect.height || 130;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 10;

    // Flip below if trigger is too close to the top of the viewport
    const fitsAbove = rect.top >= popH + gap + margin;
    const fitsBelow = vh - rect.bottom >= popH + gap + margin;
    const placement = fitsAbove || !fitsBelow ? 'top' : 'bottom';

    let top = placement === 'top' ? rect.top - popH - gap : rect.bottom + gap;
    top = Math.max(margin, Math.min(vh - popH - margin, top));

    const centerX = rect.left + rect.width / 2;
    const left = Math.max(margin, Math.min(vw - popW - margin, centerX - popW / 2));
    const arrowLeft = Math.max(18, Math.min(popW - 18, centerX - left));

    setCoords({ top, left, placement, arrowLeft });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    updatePosition();

    const onScrollOrResize = () => updatePosition();
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeNow();
    };

    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, updatePosition, closeNow]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
    };
  }, [clearCloseTimer]);

  if (!entry) {
    return <>{children ?? term}</>;
  }

  const handleOpenGuide = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    closeNow();
    const opener = onOpenGlossary || glossaryCtx?.openGlossary;
    if (typeof opener === 'function') {
      opener(entry.id, resolvedSport);
    }
  };

  const handleTriggerClick = (e) => {
    if (!openOnClick) return;
    handleOpenGuide(e);
  };

  const handleTriggerKeyDown = (e) => {
    if (e.key === 'Escape') {
      closeNow();
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && openOnClick) {
      handleOpenGuide(e);
    }
  };

  const handleTriggerBlur = (e) => {
    const next = e.relatedTarget;
    if (next && popoverRef.current && popoverRef.current.contains(next)) {
      return;
    }
    scheduleClose();
  };

  const popover =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            id={tooltipId}
            role="tooltip"
            className={`stat-term-popover stat-term-popover--${coords.placement}`}
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
            onMouseEnter={openNow}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
          >
            <span
              className="stat-term-popover__arrow"
              style={{ left: `${coords.arrowLeft - 5}px` }}
              aria-hidden="true"
            />

            <div className="stat-term-popover__head">
              <span className="stat-term-popover__name">{entry.name}</span>
              {entry.abbr && <span className="stat-term-popover__abbr">{entry.abbr}</span>}
            </div>

            <p className="stat-term-popover__short">
              {entry.short || entry.plainEnglish}
            </p>

            {entry.benchmark && (
              <div className="stat-term-popover__bench">
                <strong>Benchmark</strong>
                <span>{entry.benchmark}</span>
              </div>
            )}

            <div className="stat-term-popover__foot">
              <span className="stat-term-popover__cat">{entry.category || 'Metric'}</span>
              <button
                type="button"
                className="stat-term-popover__link"
                onClick={handleOpenGuide}
              >
                <span>Open in Stat Guide</span>
                <ArrowRight size={11} aria-hidden="true" />
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <span
        ref={triggerRef}
        role={openOnClick ? 'button' : 'term'}
        tabIndex={0}
        aria-describedby={isOpen ? tooltipId : undefined}
        className={`stat-term ${openOnClick ? 'stat-term--clickable' : ''} ${className}`.trim()}
        onMouseEnter={openNow}
        onMouseLeave={scheduleClose}
        onFocus={openNow}
        onBlur={handleTriggerBlur}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{children ?? entry.abbr ?? term}</span>
        {showIcon && <Info size={11} className="stat-term__icon" aria-hidden="true" />}
      </span>
      {popover}
    </>
  );
}
