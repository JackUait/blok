import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../contexts/I18nContext';
import { VIEWS } from '../../film/demos';
import { Shot } from '../../film/Shot';
import { stepAt } from '../../film/scene-math';
import { useScene } from '../../film/useScene';

/** Scroll given to each view, in hundredths of the window's height. */
const SCROLL_PER_VIEW = 50;
/** The pressed name keeps a part of the one before it in sight. */
const NAME_LEAD = 80;

/** One database that changes its view as the page scrolls. */
export const ViewsSection: React.FC = () => {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  useScene(ref, (_, { p }) => setAt(stepAt(p, VIEWS.length)));

  useEffect(() => {
    const name = names.current?.children[at];

    if (name instanceof HTMLElement) names.current?.scrollTo?.({ left: name.offsetLeft - NAME_LEAD, behavior: 'smooth' });
  }, [at]);

  const show = (index: number): void => {
    const scene = ref.current;

    if (scene === null) return;

    const { top, height } = scene.getBoundingClientRect();

    window.scrollTo({ top: window.scrollY + top + (height - window.innerHeight) * ((index + 0.5) / VIEWS.length), behavior: 'instant' });
  };

  return (
    <section
      ref={ref}
      className="f-pin f-views dark"
      data-blok-theme="dark"
      data-blok-testid="views-section"
      style={{ '--h': `${100 + VIEWS.length * SCROLL_PER_VIEW}vh` } as React.CSSProperties}
    >
      <div className="f-stage">
        <div className="f-wrap f-center">
          <h2>{t('home.views.title')}</h2>
          <div ref={names} className="f-tabs" role="group" aria-label={t('home.views.groupLabel')}>
            {VIEWS.map((view, index) => (
              <button key={view} type="button" aria-pressed={index === at} onClick={() => show(index)}>
                {t(`home.views.names.${view}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="f-stack">
          {VIEWS.map((view, index) => (
            <Shot
              key={view}
              demo={`db-${view}`}
              alt={t('home.views.alt').replace('{view}', t(`home.views.names.${view}`))}
              width={900}
              phoneWidth={520}
              className={index === at ? 'is-on' : undefined}
              liveClassName="f-full"
            />
          ))}
        </div>
      </div>
    </section>
  );
};
