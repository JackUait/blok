import { useRef } from 'react';
import { Link } from '../common/Link';
import { useI18n } from '../../contexts/I18nContext';
import { DEMO_BASE } from './demos';
import { useScene } from './useScene';

/** Pictures of him from one side to the other, 6° apart. The middle one faces the reader. */
const TURNS = 13;
const MIDDLE = 6;
const SIZE = 1040;
/** Slow enough to read as him looking around. */
const PACE_MS = 1500;

const src = (turn: number): string => `${DEMO_BASE}blok/${String(turn).padStart(2, '0')}.webp`;

/** Blok himself, looking around, and the way in. */
export const EndSection: React.FC = () => {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const pictures = useRef<HTMLImageElement[]>([]);

  useScene(ref, (el, { now, still }) => {
    const canvas = el.querySelector('canvas');
    const pen = canvas?.getContext('2d');

    if (canvas === null || pen === null || pen === undefined) return;
    if (pictures.current.length === 0) {
      pictures.current = Array.from({ length: TURNS }, (_, turn) => Object.assign(new Image(), { src: src(turn) }));
    }

    const turn = still ? MIDDLE : MIDDLE + Math.round(Math.sin(now / PACE_MS) * MIDDLE);
    const picture = pictures.current[turn];

    if (canvas.dataset.turn === String(turn) || !picture.complete || picture.naturalWidth === 0) return;
    canvas.dataset.turn = String(turn);
    pen.clearRect(0, 0, SIZE, SIZE);
    pen.drawImage(picture, 0, 0);
  });

  return (
    <section ref={ref} className="f-pad f-end dark" data-blok-theme="dark" data-blok-testid="end-section">
      <div className="f-wrap">
        <canvas width={SIZE} height={SIZE} aria-hidden="true" />
        <h2>{t('home.end.title')}</h2>
        <div className="f-acts">
          <Link to="/docs/quick-start" className="btn btn-main">{t('home.hero.ctaGetStarted')}</Link>
          <Link to="/demo" className="btn btn-line">{t('home.hero.ctaTryItOut')}</Link>
        </div>
      </div>
    </section>
  );
};
