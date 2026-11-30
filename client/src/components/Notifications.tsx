import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLive } from '../live/live';
import { GlassCard } from './GlassCard';
import { BellIcon } from './icons';
import { TransactionList } from './TransactionList';

/** The least room the open list leaves at the screen's left edge, in px (the header's padding). */
const SCREEN_MARGIN = 16;

/**
 * RT-4: a bell in the signed-in header that counts the money received during this visit, and opens
 * a list of it. The list lives in memory: a reload or sign-out empties it.
 */
export function Notifications() {
  const live = useLive();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const panelId = useId();
  const lookAtArrivals = live?.lookAtArrivals;

  // Escape or a press outside closes the list. What it showed has been seen.
  useEffect(() => {
    if (!open) return;
    const close = (refocus: boolean) => {
      setOpen(false);
      lookAtArrivals?.();
      if (refocus) button.current?.focus();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    const onPointer = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, lookAtArrivals]);

  // Where the bell sits depends on how the header wraps (the email's length, the screen's width),
  // so the open list is moved right just enough to keep it on screen.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!panel.current || !button.current) return;
      panel.current.style.translate = '';
      const left = button.current.getBoundingClientRect().right - panel.current.offsetWidth;
      if (left < SCREEN_MARGIN) panel.current.style.translate = `${SCREEN_MARGIN - left}px 0`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  if (!live) return null;
  const { items, unseen } = live.arrivals;
  // While the list is open, whatever arrives is in front of the user.
  const count = open ? 0 : unseen;

  function toggle() {
    setNow(new Date());
    setOpen((wasOpen) => !wasOpen);
    lookAtArrivals?.();
  }

  return (
    <div className="notifications" ref={box}>
      <button
        ref={button}
        type="button"
        className="button-ghost bell"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={count > 0 ? `Money received, ${count} new` : 'Money received'}
        onClick={toggle}
      >
        <BellIcon />
        {count > 0 && (
          <span className="bell-count" aria-hidden="true">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>
      {open && (
        <div id={panelId} ref={panel} className="notifications-panel">
          <GlassCard className="notifications-card" labelledBy={titleId}>
            <h2 id={titleId} className="tx-title">
              Received this visit
            </h2>
            {items.length > 0 ? (
              <TransactionList items={items} now={now} labelledBy={titleId} />
            ) : (
              <p className="notifications-empty">
                Money sent to you while the bank is open shows up here.
              </p>
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
}
