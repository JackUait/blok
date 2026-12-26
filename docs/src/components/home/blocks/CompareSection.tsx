import { useId } from 'react';
import { useI18n } from '../../../contexts/I18nContext';

/** A key under home.whyBlok.cells, or `true` for a check mark. */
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

const Yes: React.FC<{ label: string }> = ({ label }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label}>
    <path d="m4.5 10.5 3.5 3.5 7.5-8" />
  </svg>
);

/**
 * The "Everything the others leave to you" heading and the dark comparison table.
 *
 * The lab builds the table column by column. Here it is built row by row, so it
 * can carry table roles, and the rows share the table's column tracks.
 */
export const CompareSection: React.FC = () => {
  const { t } = useI18n();
  const tipId = useId();

  const renderValue = (value: CellValue): React.ReactNode => {
    if (value === true) return <Yes label={t('home.whyBlok.yes')} />;

    const text = t(`home.whyBlok.cells.${value}`);

    if (!HINTED.includes(value)) return text;

    return (
      <span className="cx-q" tabIndex={0} data-tip={t(`home.whyBlok.tips.${value}`)} aria-describedby={`${tipId}-${value}`}>
        {text}
      </span>
    );
  };

  return (
    <>
      <div className="b-sec cmp-head">
        <h2>
          {t('home.whyBlok.title')} <u className="ub">{t('home.whyBlok.titleMark')}</u>
        </h2>
      </div>
      <div className="cx cx-dark" role="table">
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
                {renderValue(value)}
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
};
