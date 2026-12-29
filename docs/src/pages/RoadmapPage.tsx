import { useState } from 'react';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { useI18n } from '../contexts/I18nContext';
import { AREAS, COMING, COMPARISONS } from '../roadmap/roadmap-data';
import { NAV_LINKS } from '../utils/constants';

const FILTERS = ['all', 'new'] as const;
type Filter = (typeof FILTERS)[number];

export const RoadmapContent: React.FC = () => {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>('all');

  const areas = AREAS.map((area) => ({
    ...area,
    features: area.features.filter((feature) => filter === 'all' || feature.status === filter),
  })).filter((area) => area.features.length > 0);

  return (
    <div className="s-wrap rm">
      <header className="rm-head">
        <h1>{t('roadmap.title')}</h1>
        <p>{t('roadmap.lead')}</p>
      </header>

      <section aria-label={t('roadmap.comingLabel')}>
        <ul className="rm-next">
          {COMING.map(({ title, text, status }) => (
            <li key={title} className="tile wash" data-hue={status === 'building' ? 'honey' : 'iris'}>
              <span className="pill">{t(`roadmap.status.${status}`)}</span>
              <h2>{title}</h2>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="rm-h">{t('roadmap.comparisonTitle')}</h2>
        <div className="rm-scroll">
          <table>
            <thead>
              <tr>
                <td />
                <th scope="col" className="rm-us">Blok</th>
                <th scope="col">Notion</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISONS.map(({ title, blok, notion, source }) => (
                <tr key={title}>
                  <th scope="row">{title}</th>
                  <td className="rm-us">{blok}</td>
                  <td>
                    {notion}{' '}
                    <a href={source} target="_blank" rel="noopener noreferrer" aria-label={`${t('roadmap.source')}: ${title}`}>
                      {t('roadmap.source')}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="rm-all">
          <h2 className="rm-h">{t('roadmap.featuresTitle')}</h2>
          <div className="tabs" role="group" aria-label={t('roadmap.filterLabel')}>
            {FILTERS.map((id) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {t(`roadmap.filter.${id}`)}
              </button>
            ))}
          </div>
        </div>
        {areas.map(({ id, title, features }) => (
          <section key={id} className="rm-area">
            <h3>{title}</h3>
            <ul>
              {features.map((feature) => (
                <li key={feature.title}>
                  <h4>{feature.title}</h4>
                  <p>
                    {feature.text}
                    {feature.needsSetup === true && ` ${t('roadmap.needsSetup')}`}
                  </p>
                  {feature.status === 'new' && <span className="pill" data-hue="sky">{t('roadmap.status.new')}</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>
    </div>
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
