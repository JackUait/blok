import { useEffect, useMemo, useRef } from 'react';
import { useI18n } from '../../../../contexts/I18nContext';
import { EMBED_SERVICES, serviceKinds, type EmbedService, type ServiceKind } from '../../embed-services';
import { KIND_ICONS } from './services/kind-icons';
import { layWall } from './services/wall-layout';
import { wireServices, type ServicesText } from './services/wire';

const KINDS = serviceKinds();
const KIND_ORDER = KINDS.map(({ kind }) => kind);
const ALL_KINDS: readonly ServiceKind[] = Object.keys(KIND_ICONS) as ServiceKind[];

// Sorted by kind, so a kind grows from where it already sits.
const SERVICES: readonly EmbedService[] = [...EMBED_SERVICES].sort(
  (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
);

// The wall's box in the 988 by 540 card. The server lays the icons for it;
// the script lays them again for the box it measures.
const FIRST_WALL = layWall(526, 424, SERVICES.length);

const tilePlace = (at: number): React.CSSProperties => {
  const [x, y] = FIRST_WALL.places[at];
  const vars: Record<string, string> = { '--s': `${FIRST_WALL.size}px`, '--x': `${x}px`, '--y': `${y}px` };

  return vars;
};

const Chevron: React.FC<{ d: string }> = ({ d }) => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d={d} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const ServiceMark: React.FC<{ service: EmbedService }> = ({ service }) => {
  if (service.img) {
    return <img alt="" className={service.cover ? undefined : 'pad'} src={service.img} draggable={false} />;
  }

  if (service.path) {
    const box = service.vb ?? 24;

    return (
      <svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true">
        <path d={service.path} fill={service.fg ?? '#fff'} />
      </svg>
    );
  }

  return (
    <svg className="ec-letter" viewBox="0 0 24 24" aria-hidden="true">
      <text x="12" y="12" textAnchor="middle" dominantBaseline="central">
        {service.title.charAt(0)}
      </text>
    </svg>
  );
};

/** The slider card with the wall of services that embed from a pasted link. */
export const ServicesCard: React.FC = () => {
  const { t } = useI18n();
  const card = useRef<HTMLDivElement>(null);
  const total = SERVICES.length;

  const text = useMemo<ServicesText>(() => {
    const named = (group: string): Record<ServiceKind, string> => {
      const names: Partial<Record<ServiceKind, string>> = {};

      ALL_KINDS.forEach((kind) => {
        names[kind] = t(`home.servicesCard.${group}.${kind}`);
      });

      return names as Record<ServiceKind, string>;
    };

    return {
      caption: t('home.servicesCard.caption'),
      captionOne: t('home.servicesCard.captionOne'),
      counter: t('home.servicesCard.counter'),
      kinds: named('kinds'),
      kindOne: named('kindOne'),
    };
  }, [t]);

  useEffect(() => {
    if (!card.current) {
      return undefined;
    }

    return wireServices(card.current, SERVICES, text);
  }, [text]);

  return (
    <div ref={card} className="tile nc slide ec ec-kind" data-toy="green">
      <div className="nc-head">
        <div className="ec-top">
          <b className="ec-num" aria-label={String(total)}>
            <span className="ec-strut" aria-hidden="true">
              0
            </span>
            <span className="ec-n">{total}</span>
          </b>
          <span className="ec-kw out" />
        </div>
        <h3>{text.caption}</h3>
        <div className="ec-kinds" role="group" aria-label={t('home.servicesCard.kindsLabel')}>
          <button type="button" data-k="" aria-pressed="true">
            {t('home.servicesCard.all')} <i>{total}</i>
          </button>
          {KINDS.map(({ kind, count }) => (
            <button type="button" key={kind} data-k={kind} data-n={count} aria-pressed="false">
              <span className="ec-ki" dangerouslySetInnerHTML={{ __html: KIND_ICONS[kind] }} />
              {text.kinds[kind]} <i>{count}</i>
            </button>
          ))}
        </div>
      </div>
      <div className="nc-body">
        <div
          className="ec-wall"
          role="group"
          aria-label={t('home.servicesCard.wallLabel').replace('{count}', String(total))}
        >
          {SERVICES.map((service, at) => (
            <button
              type="button"
              className="ec-t"
              key={service.title}
              data-i={at}
              data-n={service.title}
              data-k={service.kind}
              aria-label={service.title}
              style={tilePlace(at)}
            >
              <span className="app" style={{ background: service.hex }}>
                <ServiceMark service={service} />
              </span>
              <span className="ec-l">{service.title}</span>
            </button>
          ))}
        </div>
        <div className="ec-say" aria-live="polite">
          <span className="ec-idle">{t('home.servicesCard.idle')}</span>
        </div>
      </div>
      <div className="es es-flood" role="dialog" aria-label={t('home.servicesCard.sheetLabel')}>
        <div className="es-bg" aria-hidden="true" />
        <div className="es-in">
          <div className="es-l">
            <div className="es-k" />
            <b className="es-nm" />
            <div className="es-facts">
              <small>{t('home.servicesCard.youPaste')}</small>
              <code className="es-a" />
              <small>{t('home.servicesCard.blokLoads')}</small>
              <code className="es-b" />
            </div>
            <div className="es-nav">
              <button type="button" data-d="-1" aria-label={t('home.servicesCard.previous')}>
                <Chevron d="M12 4.5 6.5 10l5.5 5.5" />
              </button>
              <button type="button" data-d="1" aria-label={t('home.servicesCard.next')}>
                <Chevron d="M8 4.5 13.5 10 8 15.5" />
              </button>
              <i />
            </div>
          </div>
          <div className="es-g" aria-hidden="true" />
        </div>
        <button type="button" className="es-x" aria-label={t('home.servicesCard.close')}>
          <Chevron d="M5 5l10 10M15 5 5 15" />
        </button>
      </div>
    </div>
  );
};
