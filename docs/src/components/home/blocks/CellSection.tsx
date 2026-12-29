import { useCallback, useEffect, useRef } from 'react';
import { useI18n } from '../../../contexts/I18nContext';
import { Shot } from '../../film/Shot';
import { ease, mix, segment } from '../../film/scene-math';
import { useScene } from '../../film/useScene';

/** The text of the cell the camera flies into. */
const TARGET = 'Launch film';
const CLOSEST = 5;

interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the cell sits in its picture, measured with the zoom off. */
const findCell = (shot: HTMLElement): Spot | null => {
  const zoom = shot.style.transform;

  shot.style.transform = '';

  const text = [...shot.querySelectorAll('*')].find((el) => el.children.length === 0 && el.textContent === TARGET);
  const cell = text?.closest('td, [role="cell"], [role="gridcell"], [data-blok-table-cell]');
  const frame = shot.getBoundingClientRect();
  const box = cell?.getBoundingClientRect();

  shot.style.transform = zoom;

  return box === undefined
    ? null
    : { x: box.left - frame.left + box.width / 2, y: box.top - frame.top + box.height / 2, width: box.width, height: box.height };
};

/** A flight into one table cell. */
export const CellSection: React.FC = () => {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const spot = useRef<Spot | null>(null);
  const forget = useCallback(() => {
    spot.current = null;
  }, []);

  useEffect(() => {
    window.addEventListener('resize', forget);

    return () => window.removeEventListener('resize', forget);
  }, [forget]);

  useScene(ref, (el, { p }) => {
    const shot = el.querySelector<HTMLElement>('.f-shot');
    const text = el.querySelector<HTMLElement>('h2');
    const note = el.querySelector<HTMLElement>('.f-note');

    if (shot === null || text === null || note === null) return;

    spot.current ??= findCell(shot);

    const { offsetWidth: w, offsetHeight: h } = shot;
    const cell = spot.current ?? { x: w / 2, y: h / 2, width: w * 0.36, height: h * 0.28 };
    const zoom = Math.min((window.innerWidth * 0.8) / cell.width, (window.innerHeight * 0.5) / cell.height, CLOSEST);
    const t1 = ease(segment(p, 0.12, 0.72));
    const seen = ease(segment(p, 0.7, 0.84));

    shot.style.transformOrigin = `${cell.x}px ${cell.y}px`;
    shot.style.transform = `translate(${(w / 2 - cell.x) * t1}px, ${(h / 2 - cell.y - window.innerHeight * 0.05) * t1}px) scale(${mix(1, zoom, t1)})`;
    text.style.opacity = String(1 - segment(p, 0.12, 0.32));
    text.style.transform = `translateY(${-t1 * 90}px)`;
    note.style.opacity = String(seen);
    note.style.transform = `translateY(${(1 - seen) * 24}px)`;
  });

  return (
    <section ref={ref} className="f-pin f-cell" data-blok-testid="cell-section">
      <div className="f-stage">
        <h2>{t('home.cell.title')}</h2>
        <Shot demo="rich" alt={t('home.cell.alt')} width={900} phoneWidth={900} auto onReady={forget} />
        <p className="f-note">{t('home.cell.note')}</p>
      </div>
    </section>
  );
};
