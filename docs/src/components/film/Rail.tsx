import { useRef } from 'react';
import { useI18n } from '../../contexts/I18nContext';

interface RailProps {
  label: string;
  className: string;
  children: React.ReactNode;
}

const ARROWS = [
  { by: -1, key: 'common.previous', d: 'm12 4-6 6 6 6' },
  { by: 1, key: 'common.next', d: 'm8 4 6 6-6 6' },
];

/** A row of cards that scrolls sideways, with two arrows under it. */
export const Rail: React.FC<RailProps> = ({ label, className, children }) => {
  const { t } = useI18n();
  const rail = useRef<HTMLDivElement>(null);

  const go = (by: number): void => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    rail.current?.scrollBy({ left: window.innerWidth * 0.7 * by, behavior: still ? 'auto' : 'smooth' });
  };

  return (
    <>
      <div ref={rail} className={className} data-film-rail role="region" aria-label={label} tabIndex={0}>
        {children}
      </div>
      <div className="f-wrap f-arrows">
        {ARROWS.map(({ by, key, d }) => (
          <button key={key} type="button" aria-label={t(key)} onClick={() => go(by)}>
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={d} />
            </svg>
          </button>
        ))}
      </div>
    </>
  );
};
