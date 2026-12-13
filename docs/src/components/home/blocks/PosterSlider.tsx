import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../contexts/I18nContext';
import { BlocksCard } from './cards/BlocksCard';
import { LanguagesCard } from './cards/LanguagesCard';
import { ServicesCard } from './cards/ServicesCard';
import { dragTarget, placeOf } from './poster-slider-math';

const CARDS = [
  { name: 'home.slider.languages', Card: LanguagesCard },
  { name: 'home.slider.blocks', Card: BlocksCard },
  { name: 'home.slider.services', Card: ServicesCard },
];

/** A dot is 34px wide and the next one starts 8px after it. The stylesheet sets both. */
const DOT_STEP = 42;
/** A mouse press becomes a drag once it has moved this far. */
const DRAG_START = 8;
/** A scroll that has been quiet this long has settled. */
const SETTLE_MS = 140;

const chevron = (d: string): React.ReactElement => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d={d} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A place where the arrow keys and a mouse drag belong to the text, not to the slider. */
const inTextField = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null;

/** The slider of big-number cards under the live editor: one card at a time, the next one peeking in. */
export const PosterSlider: React.FC = () => {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const go = useRef<(k: number) => void>(() => undefined);
  const at = useRef(0);

  useEffect(() => {
    const sl = root.current, view = sl?.querySelector<HTMLElement>('.sl-view'), track = sl?.querySelector<HTMLElement>('.sl-track'), pin = sl?.querySelector<HTMLElement>('.sl-pin');

    if (!sl || !view || !track || !pin) return undefined;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const off = new AbortController(), on = { signal: off.signal };
    // A filled slot is only a wrapper with no box of its own: the card inside is what has a place.
    const slides = (): Element[] => Array.from(track.children, (slot) => slot.firstElementChild ?? slot);
    // The last card stops at the right edge, so the one before it shows on the left.
    const stops = (): number[] => {
      const start = track.getBoundingClientRect().left, far = view.scrollWidth - view.clientWidth;

      return slides().map((slide) => Math.min(slide.getBoundingClientRect().left - start, far));
    };
    // Set while a press on an arrow or dot is still scrolling, so a second press counts from where it is going.
    let goal: number | null = null, frame = 0, settle = 0, moved = 0;
    let drag: { x: number; from: number; on: boolean; dx: number } | null = null;

    const place = (): number => placeOf(view.scrollLeft, stops());
    const paint = (): void => {
      frame = 0;

      const p = place();

      at.current = goal ?? Math.round(p);
      pin.style.transform = `translateX(${p * DOT_STEP}px)`;
      setShown(at.current);
    };

    go.current = (k) => {
      const all = stops();

      goal = Math.max(0, Math.min(all.length - 1, k));
      view.scrollTo({ left: all[goal], behavior: still ? 'auto' : 'smooth' });
      paint();
    };

    // The view is a real scroll area, so trackpad and touch swipes move it. The marker follows every frame.
    view.addEventListener('scroll', () => {
      if (!frame) frame = window.requestAnimationFrame(paint);
      window.clearTimeout(settle);
      settle = window.setTimeout(() => { goal = null; paint(); }, SETTLE_MS);
    }, on);
    view.addEventListener('wheel', () => { goal = null; }, { ...on, passive: true });
    view.addEventListener('touchstart', () => { goal = null; }, { ...on, passive: true });
    sl.addEventListener('keydown', (e) => {
      if (inTextField(e.target)) return;
      if (e.key === 'ArrowRight') go.current(at.current + 1);
      if (e.key === 'ArrowLeft') go.current(at.current - 1);
    }, on);
    view.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && e.pointerType === 'mouse' && !inTextField(e.target)) drag = { x: e.clientX, from: view.scrollLeft, on: false, dx: 0 };
    }, on);
    view.addEventListener('pointermove', (e) => {
      if (!drag) return;

      const dx = e.clientX - drag.x;

      if (!drag.on) {
        if (Math.abs(dx) < DRAG_START) return;
        drag.on = true;
        view.setPointerCapture(e.pointerId);
        view.classList.add('drag');
      }
      view.scrollLeft = drag.from - dx;
      drag.dx = dx;
    }, on);

    const end = (): void => {
      const d = drag;

      drag = null;
      if (!d?.on) return;
      track.dataset.moved = '1';
      window.clearTimeout(moved);
      moved = window.setTimeout(() => { delete track.dataset.moved; }, 0);

      const p = place();

      view.classList.remove('drag');
      go.current(dragTarget(d.dx, p));
    };

    view.addEventListener('pointerup', end, on);
    view.addEventListener('pointercancel', end, on);
    // A drag must not also count as a press on the greeting.
    view.addEventListener('click', (e) => { if (track.dataset.moved) { e.stopPropagation(); delete track.dataset.moved; } }, { ...on, capture: true });
    paint();

    return () => {
      off.abort();
      window.cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      window.clearTimeout(moved);
      delete track.dataset.moved;
    };
  }, []);

  return (
    <div className="sl" ref={root}>
      <div className="sl-view">
        <div className="sl-track">
          {CARDS.map(({ name, Card }) => <div className="sl-slot" key={name}><Card /></div>)}
        </div>
      </div>
      <div className="sl-bar">
        <div className="sl-dots">
          {CARDS.map(({ name }, k) => (
            <button type="button" key={name} aria-label={t(name)} aria-current={k === shown} onClick={() => go.current(k)} />
          ))}
          <i className="sl-pin" />
        </div>
        <div className="sl-arrows">
          <button type="button" aria-label={t('home.slider.previous')} disabled={shown === 0} onClick={() => go.current(at.current - 1)}>
            {chevron('M12 4.5 6.5 10l5.5 5.5')}
          </button>
          <button type="button" aria-label={t('home.slider.next')} disabled={shown === CARDS.length - 1} onClick={() => go.current(at.current + 1)}>
            {chevron('M8 4.5 13.5 10 8 15.5')}
          </button>
        </div>
      </div>
    </div>
  );
};
