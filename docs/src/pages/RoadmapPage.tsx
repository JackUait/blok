import { useRef, useState } from 'react';
import { EndSection } from '../components/film/EndSection';
import { FilmPage } from '../components/film/FilmPage';
import { LiveBlok } from '../components/film/LiveBlok';
import { Rail } from '../components/film/Rail';
import { TiltHero } from '../components/film/TiltHero';
import { comingGlow, stepAt } from '../components/film/scene-math';
import { useScene } from '../components/film/useScene';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { useI18n } from '../contexts/I18nContext';
import { AREAS, COMING, COMPARISONS, type Comparison } from '../roadmap/roadmap-data';
import { NAV_LINKS } from '../utils/constants';

const FILTERS = ['all', 'new'] as const;
type Filter = (typeof FILTERS)[number];

const FEATURES = AREAS.flatMap((area) => area.features);
const NEW = FEATURES.filter((feature) => feature.status === 'new');
const HUES = { building: 'honey', planned: 'iris' };

/** The coming features light up one by one while the page scrolls. */
const ComingScene: React.FC = () => {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const [at, setAt] = useState(0);

  useScene(ref, (el, { p }) => {
    el.querySelectorAll<HTMLElement>('h2').forEach((title, index) => title.style.setProperty('--k', comingGlow(p, index, COMING.length).toFixed(3)));
    setAt(stepAt(p, COMING.length));
  });

  return (
    <section ref={ref} className="f-pin f-coming dark" data-blok-testid="coming-section">
      <div className="f-stage">
        <ul className="f-wrap">
          {COMING.map(({ title, text, status }, index) => (
            <li key={title} className={index === at ? 'is-on' : undefined}>
              <h2>{title}</h2>
              <div>
                <span className="pill" data-hue={HUES[status]}>{t(`roadmap.status.${status}`)}</span>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

interface BetterProps {
  item: Comparison;
  className?: string;
  /** What fills the top of the card. */
  children: React.ReactNode;
  /** The top of the card already says it. */
  said?: boolean;
}

const Better: React.FC<BetterProps> = ({ item, className, children, said = false }) => {
  const { t } = useI18n();

  return (
    <article className={className}>
      {children}
      <h3>{item.title}</h3>
      {!said && <p>{item.blok}.</p>}
      <small>
        {t('roadmap.notion').replace('{text}', item.notion[0].toLowerCase() + item.notion.slice(1))}{' '}
        <a href={item.source} target="_blank" rel="noopener noreferrer" aria-label={`${t('roadmap.source')}: ${item.title}`}>
          {t('roadmap.source')}
        </a>
      </small>
    </article>
  );
};

export const RoadmapContent: React.FC = () => {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>('all');
  const [cells, languages, direction, offline] = COMPARISONS;

  const areas = AREAS.map((area) => ({
    ...area,
    features: area.features.filter((feature) => filter === 'all' || feature.status === filter),
  })).filter((area) => area.features.length > 0);

  return (
    <FilmPage>
      <TiltHero demo="road" alt={t('roadmap.boardAlt')} className="f-hero-road">
        <h1>{t('roadmap.title')}</h1>
        <p>{t('roadmap.lead')}</p>
      </TiltHero>

      <ComingScene />

      <section className="f-pad" data-blok-testid="better-section">
        <div className="f-wrap">
          <h2>{t('roadmap.comparisonTitle')}</h2>
          <div className="f-better">
            <Better item={cells} className="is-wide"><LiveBlok demo="rich" auto width={900} phoneWidth={900} /></Better>
            <Better item={languages} className="is-main" said><b>{languages.blok}</b></Better>
            <Better item={direction}><LiveBlok demo="rtl" auto width={300} phoneWidth={300} /></Better>
            <Better item={offline} className="is-wide"><b>{t('roadmap.offline')}</b></Better>
          </div>
        </div>
      </section>

      <section className="f-pad f-follow" data-blok-testid="new-section">
        <h2 className="f-wrap">{t('roadmap.newTitle')}</h2>
        <Rail label={t('roadmap.newLabel')} className="f-fresh">
          {NEW.map(({ title, text, needsSetup }) => (
            <article key={title}>
              <h3>{title}</h3>
              <p>{text}{needsSetup === true && ` ${t('roadmap.needsSetup')}`}</p>
            </article>
          ))}
        </Rail>
      </section>

      <section className="f-pad f-follow" data-blok-testid="all-section">
        <div className="f-wrap">
          <div className="f-all">
            <h2>{t('roadmap.featuresTitle').replace('{count}', String(FEATURES.length))}</h2>
            <div className="f-tabs" role="group" aria-label={t('roadmap.filterLabel')}>
              {FILTERS.map((id) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {t(`roadmap.filter.${id}`)}
                </button>
              ))}
            </div>
          </div>
          {areas.map(({ id, title, features }) => (
            <section key={id} className="f-area">
              <h3>{title}</h3>
              <ul>
                {features.map((feature) => (
                  <li key={feature.title}>
                    <h4>{feature.title}</h4>
                    {feature.status === 'new' && <span className="pill" data-hue="sky">{t('roadmap.status.new')}</span>}
                    <p>
                      {feature.text}
                      {feature.needsSetup === true && ` ${t('roadmap.needsSetup')}`}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>

      <EndSection />
    </FilmPage>
  );
};

const RoadmapPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <RoadmapContent />
    </PageMain>
    <Footer />
  </>
);

export default RoadmapPage;
