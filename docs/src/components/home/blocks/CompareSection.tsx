import { useId } from 'react';
import { siAngular, siReact, siSolid, siSvelte, siVuedotjs } from 'simple-icons';
import { useI18n } from '../../../contexts/I18nContext';
import { DEMO_BASE } from '../../film/demos';

/** A key under home.whyBlok.cells, or `true` for "Yes". */
type CellValue = string | true;

interface Row {
  /** A key under home.whyBlok. */
  label: string;
  /** Blok, Editor.js, TipTap, Lexical. */
  cells: [CellValue, CellValue, CellValue, CellValue];
}

/** Product names are proper nouns and stay untranslated. */
const PRODUCTS = ['Blok', 'Editor.js', 'TipTap', 'Lexical'] as const;

const ROWS: Row[] = [
  { label: 'rowOutput', cells: ['typedJson', 'json', 'htmlOrJson', 'json'] },
  { label: 'rowEverythingBlock', cells: [true, 'flat', 'nodes', 'nodes'] },
  { label: 'rowBlocks', cells: ['builtInCount', 'paragraphOnly', 'basicsOnly', 'primitives'] },
  { label: 'rowMarkdown', cells: ['builtIn', 'plugin', 'addOn', 'addOn'] },
  { label: 'rowTypeScript', cells: [true, true, true, true] },
  { label: 'rowBindings', cells: ['reactVueSvelteSolidAngular', 'community', 'reactVueSvelte', 'react'] },
  { label: 'rowI18n', cells: ['locales', 'manual', 'manual', 'manual'] },
  { label: 'rowA11y', cells: ['builtIn', 'limited', 'diy', 'firstClass'] },
];

/** The cell keys that carry a hint. Each has a text under home.whyBlok.tips. */
const HINTED = ['typedJson', 'flat', 'nodes', 'basicsOnly', 'primitives', 'plugin', 'addOn'];

const ADAPTERS = [siReact, siVuedotjs, siSvelte, siSolid, siAngular];

/** What Blok says in his own column, louder than the rest: "25 built-in" leads with its number. */
const Loud: React.FC<{ value: string; text: string }> = ({ value, text }) => {
  if (value === 'reactVueSvelteSolidAngular') {
    return (
      <>
        <span className="sr-only">{text}</span>
        <span className="cx-logos" aria-hidden="true">
          {ADAPTERS.map(({ slug, path }) => (
            <svg key={slug} viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d={path} /></svg>
          ))}
        </span>
      </>
    );
  }

  const [, number, rest] = /^(\d+)( .+)$/.exec(text) ?? [];

  return number === undefined ? text : <><b className="cx-num">{number}</b>{rest}</>;
};

/** Built from rows that share the table's column tracks, so it can carry table roles. */
export const CompareSection: React.FC = () => {
  const { t } = useI18n();
  const tipId = useId();

  const renderValue = (value: CellValue, loud: boolean): React.ReactNode => {
    if (value === true) {
      return (
        <span className="cx-yes">
          <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m4.5 10.5 3.8 3.8 7.2-8" />
          </svg>
          {t('home.whyBlok.yes')}
        </span>
      );
    }

    const text = t(`home.whyBlok.cells.${value}`);

    if (!HINTED.includes(value)) return loud ? <Loud value={value} text={text} /> : text;

    return (
      <span className="cx-q" tabIndex={0} data-tip={t(`home.whyBlok.tips.${value}`)} aria-describedby={`${tipId}-${value}`}>
        {text}
      </span>
    );
  };

  return (
    <section className="f-pad" data-blok-testid="compare-section">
      <div className="f-wrap">
        <h2>{t('home.whyBlok.title')}</h2>
        <div className="cx" role="table">
          {/* The hint is drawn from data-tip and has no text of its own. These carry it to a screen reader. */}
          <div hidden>
            {HINTED.map((key) => (
              <span key={key} id={`${tipId}-${key}`}>
                {t(`home.whyBlok.tips.${key}`)}
              </span>
            ))}
          </div>
          <div className="cx-row cx-head" role="row">
            <div className="cx-lab" role="columnheader">
              {t('home.whyBlok.colCapability')}
            </div>
            {PRODUCTS.map((name, index) => (
              <div key={name} className={index === 0 ? 'cx-blok' : undefined} role="columnheader">
                {index === 0 && <img src={`${DEMO_BASE}blok/06.webp`} alt="" width={1040} height={1040} loading="lazy" />}
                {name}
              </div>
            ))}
          </div>
          {ROWS.map((row) => (
            <div key={row.label} className="cx-row" role="row">
              <div className="cx-lab" role="rowheader">
                {t(`home.whyBlok.${row.label}`)}
              </div>
              {row.cells.map((value, index) => (
                <div key={PRODUCTS[index]} className={index === 0 ? 'cx-blok' : undefined} role="cell">
                  {renderValue(value, index === 0)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
