import { useEffect, useState } from 'react';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { Inline, MEASURES, OUTSIDE, articleDate, entryId, parseScore, type Article, type ArticleBlock, type Entry } from '../articles/markdown';
import { markSvg } from '../brand/logo-geometry';
import { ArticleCover, Crown, logoOf, MeasureCards, NumberSteps, ScoresChart, SourceList } from '../articles/figures';

/** The ranks cycle through the toy colors, top to bottom. */
// A fixed ink: the tile is light in both themes. Body only: the crown sits where the tuft would be.
const BLOK_MARK = { __html: markSvg('#1f2328', { doodle: false }) };

/** "**License:** MIT" — a list made only of these reads as facts. */
const FACT = /^\*\*(.+?):\*\*\s*(.*)$/;

/** A score as 13 cells, colored by the measure each point came from. */
const GROUP_NAMES = ['The project', 'What you get'];

/** The score as one bar per group of measures: earned points as a solid block, the rest as an empty slot. */
const ScoreBar: React.FC<{ text: string }> = ({ text }) => {
  const score = parseScore(text);
  if (!score) return <Inline text={text} />;
  const runs = GROUP_NAMES.map((name, group) => ({
    name,
    group,
    points: MEASURES.reduce((sum, m, i) => sum + (m.group === group ? score.parts[i] : 0), 0),
    max: MEASURES.reduce((sum, m) => sum + (m.group === group ? m.max : 0), 0),
  }));
  return (
    <div className="ar-score-bar" data-blok-testid="score-bar" role="img"
      aria-label={runs.map((r) => `${r.name}: ${r.points} of ${r.max}`).join('. ')}>
      {runs.map((r) => (
        <div key={r.name} className="ar-score-run" data-blok-testid="score-run" data-group={r.group} data-points={r.points} data-max={r.max}
          style={{ '--pts': r.points, '--max': r.max } as React.CSSProperties}>
          <span className="ar-score-slot" aria-hidden="true"><span className="ar-score-fill" /></span>
          <span className="ar-score-name">{r.name}</span>
          <span className="ar-score-num">{r.points}<small>/{r.max}</small></span>
        </div>
      ))}
    </div>
  );
};

/** "≈39.3k as of 2026-12-14" → "39.3k". */
const shortStars = (value: string): string => /([\d.]+k?)/.exec(value)?.[1] ?? value;

/** "yes. Last npm release `@tiptap/core` 3.35.2 on 2026-12-07." → its date and its package line. */
const releaseOf = (value: string): { date: string; what: string } | null => {
  const found = /release\s+(.+?)\s+on\s+(\d{4}-\d{2}-\d{2})/.exec(value);
  return found ? { date: articleDate(found[2]), what: found[1].replace(/`/g, '') } : null;
};

/** The five measures of what you get, each as reached (full), partly reached (part) or missed (none). */
const GETS = MEASURES.map((m, i) => ({ ...m, index: i })).filter((m) => m.group === 1);
const levelOf = (points: number, max: number): 'full' | 'part' | 'none' => (points >= max ? 'full' : points > 0 ? 'part' : 'none');

/** An entry's facts: what a reader picks on first, what they get, then the longer facts as rows. */
const EntryFacts: React.FC<{ facts: { label: string; value: string }[] }> = ({ facts }) => {
  const get = (label: string) => facts.find((fact) => fact.label === label)?.value;
  const score = parseScore(get('Score') ?? '');
  const stars = get('GitHub stars');
  const release = releaseOf(get('Maintained') ?? '');
  const savesAs = get('Saves as');
  const worksWith = get('Works with');
  // "MPL-2.0, except the …" → "MPL-2.0": the full license is a row below.
  const license = get('License')?.split(/[ ,(]/)[0];
  const free = score ? score.parts[MEASURES.findIndex((m) => m.label === 'No paid parts')] > 0 : undefined;
  const rows = [
    // Data format is left out: "Saves as" above already says it.
    ...['Frameworks', 'License', 'Collaboration', 'Activity'].flatMap((label) => {
      const value = get(label);
      return value ? [{ label, value }] : [];
    }),
    ...(stars ? [{ label: 'GitHub stars', value: `${shortStars(stars)} on Dec 14, 2026` }] : []),
    ...(release ? [{ label: 'Last release', value: `${release.date} · \`${release.what}\`` }] : []),
  ];

  return (
    <div className="ar-facts">
      <div className="ar-stats">
        {score && (
          <div className="ar-stat ar-stat-score" data-blok-testid="entry-stat" data-label="Score">
            <span className="ar-stat-label">Score</span>
            <span className="ar-stat-value">{score.total}<small>/{/ of (\d+)/.exec(get('Score') ?? '')?.[1]}</small></span>
            <ScoreBar text={get('Score') ?? ''} />
          </div>
        )}
        {savesAs && (
          <div className="ar-stat" data-blok-testid="entry-stat" data-label="Saves as">
            <span className="ar-stat-label">Saves as</span>
            <span className="ar-stat-value ar-stat-text"><Inline text={savesAs} /></span>
          </div>
        )}
        {worksWith && (
          <div className="ar-stat" data-blok-testid="entry-stat" data-label="Works with">
            <span className="ar-stat-label">Works with</span>
            <span className="ar-stat-value ar-stat-text"><Inline text={worksWith} /></span>
          </div>
        )}
        {free !== undefined && (
          <div className="ar-stat" data-blok-testid="entry-stat" data-label="Free to use">
            <span className="ar-stat-label">Free to use</span>
            <span className="ar-stat-value ar-stat-text">{free ? 'Free, no paid parts' : 'Has paid parts'}</span>
            {license && <span className="ar-stat-note">{license}</span>}
          </div>
        )}
      </div>
      {score && (
        <ul className="ar-gets" aria-label="What you get">
          {GETS.map((m) => {
            const level = levelOf(score.parts[m.index], m.max);
            return (
              <li key={m.label} data-blok-testid="entry-get" data-label={m.label} data-level={level}>
                <span className="ar-get-mark" aria-hidden="true">
                  {level === 'none' ? (
                    <svg data-blok-testid="get-cross" viewBox="0 0 10 10" width="10" height="10"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" /></svg>
                  ) : level === 'full' ? '✓' : '½'}
                </span>
                {m.label}
                <span className="sr-only">{level === 'full' ? ': yes' : level === 'part' ? ': partly' : ': no'}</span>
              </li>
            );
          })}
        </ul>
      )}
      <dl className="ar-rows">
        {rows.map((fact) => (
          <div key={fact.label} data-blok-testid="entry-fact" data-label={fact.label}>
            <dt>{fact.label}</dt>
            <dd><Inline text={fact.value} /></dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

const VERDICT = /^\*\*(Pick it if|Skip it if|Good to know)\*\*\s+(.*)$/;
const VERDICT_KINDS = [['Pick it if', 'pick'], ['Skip it if', 'skip'], ['Good to know', 'know']] as const;

const Cross: React.FC = () => (
  <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" /></svg>
);

/** An entry's verdict: when to pick it and when to skip it side by side, then the facts worth knowing. */
const Verdict: React.FC<{ items: string[] }> = ({ items }) => {
  const parsed = items.map((item) => VERDICT.exec(item)).flatMap((m) => (m ? [{ label: m[1], text: m[2] }] : []));
  const group = (label: string) => parsed.filter((p) => p.label === label).map((p) => p.text);
  return (
    <div className="ar-verdict" data-blok-testid="entry-verdict">
      {VERDICT_KINDS.map(([label, kind]) => (
        <section key={kind} className="ar-verdict-part" data-kind={kind}>
          <h4>{label}</h4>
          <ul>
            {group(label).map((text) => (
              <li key={text}>
                {kind !== 'know' && <span className="ar-verdict-mark" aria-hidden="true">{kind === 'pick' ? '✓' : <Cross />}</span>}
                <span><Inline text={text} /></span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

const SHOT_WIDTHS = [1920, 2560, 3840] as const;

/** A screenshot sized by screen density (1080p at 1x, 2K at 2x, 4K at 3x), in the best format the browser decodes. */
const ShotPicture: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const base = src.replace(/\.(webp|avif|jpe?g|png)$/, '');
  const set = (ext: string) => SHOT_WIDTHS.map((w, i) => `${base}-${w}.${ext} ${i + 1}x`).join(', ');
  return (
    <picture>
      <source type="image/avif" srcSet={set('avif')} />
      <source type="image/webp" srcSet={set('webp')} />
      <img src={`${base}-1920.jpg`} srcSet={set('jpg')} alt={alt} width={1920} height={1200} loading="lazy" decoding="async" />
    </picture>
  );
};

const Block: React.FC<{ block: ArticleBlock; entries: Entry[] }> = ({ block, entries }) => {
  switch (block.t) {
    case 'figure':
      if (block.name === 'scores') return <ScoresChart entries={entries} />;
      return null;
    case 'img':
      return (
        <figure className="ar-shot">
          {/* Each screenshot ships at 1920, 2560 and 3840 wide (16:10) in AVIF, WebP and JPEG; docs/scripts/article-images.mjs
              makes them, and ArticlesPage.test.tsx checks the files. */}
          <ShotPicture src={block.src} alt={block.alt} />
          {block.caption && <figcaption><Inline text={block.caption} /></figcaption>}
        </figure>
      );
    case 'p':
      return <p className={block.text.startsWith('**Pick it if**') ? 'ar-pick' : undefined}><Inline text={block.text} /></p>;
    case 'ul': {
      if (block.items.every((item) => /^<https?:\/\//.test(item))) return <SourceList items={block.items} />;
      if (block.items.every((item) => /^\*\*\d+\*\* /.test(item))) return <NumberSteps items={block.items} />;
      if (block.items.every((item) => VERDICT.test(item))) return <Verdict items={block.items} />;
      const facts = block.items.map((item) => FACT.exec(item));
      if (facts.every(Boolean)) {
        return (
          <EntryFacts facts={facts.flatMap((fact) => (fact ? [{ label: fact[1], value: fact[2] }] : []))} />
        );
      }
      return <ul>{block.items.map((item) => <li key={item}><Inline text={item} /></li>)}</ul>;
    }
    case 'table':
      if (block.head.join('|') === 'Measure|Points|How we scored it') return <MeasureCards rows={block.rows} entries={entries} />;
      return (
        <div className="ar-table-scroll">
          <table className="ar-table">
            <thead>
              <tr>{block.head.map((cell) => <th key={cell} scope="col"><Inline text={cell} /></th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row.join('|')}>
                  {row.map((cell, index) => (index === 0
                    ? <th key={index} scope="row"><Inline text={cell} /></th>
                    : <td key={index}><Inline text={cell} /></td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return null;
  }
};

/** A big title must not break "open-source" at its hyphen on a phone. */
const keepHyphenated = (text: string): React.ReactNode =>
  text.split(/(\S+-\S+)/).map((part, i) => (i % 2 ? <span key={i} className="ar-nowrap">{part}</span> : part));

/** A second sentence of a title starts its own line. */
const titleParts = (title: string): React.ReactNode => {
  const [head, ...rest] = title.split(/(?<=\.)\s+/);
  return (
    <>
      {keepHyphenated(head)}
      {rest.length > 0 && <> <span className="ar-title-tail">{rest.join(' ')}</span></>}
    </>
  );
};

/** Back to the title, once the reader is a screen down. Hidden, it is inert: no Tab stop, no screen reader. */
const ScrollTop: React.FC<{ label: string }> = ({ label }) => {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const toTop = () => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    document.querySelector<HTMLElement>('.ar-head h1')?.focus({ preventScroll: true });
  };
  return (
    <button
      type="button"
      className="ar-top"
      aria-label={label}
      data-shown={shown}
      inert={!shown}
      aria-hidden={shown ? undefined : true}
      onClick={toTop}
    >
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 15.5v-11M5 9l5-5 5 5" />
      </svg>
    </button>
  );
};

/**
 * One article. Each h2 opens a section; the blocks under it share one tile,
 * except ranked entries, which are tiles of their own.
 */
export const ArticleView: React.FC<{ article: Article }> = ({ article }) => {
  const { t } = useI18n();
  const entries = article.blocks.flatMap((block) => (block.t === 'entry' ? [block] : []));
  const out: React.ReactNode[] = [];
  let tile: ArticleBlock[] = [];
  let seenSection = false;
  const flush = () => {
    if (tile.length === 0) return;
    const blocks = tile;
    const intro = !seenSection;
    out.push(
      <section
        key={`tile-${out.length}`}
        className={intro ? 'tile pg-card ar-prose ar-intro ar-wide' : 'tile pg-card ar-prose ar-wide'}
        data-blok-testid={intro ? 'article-intro' : undefined}
      >
        {blocks.map((block, index) => <Block key={index} block={block} entries={entries} />)}
      </section>,
    );
    tile = [];
  };

  for (const block of article.blocks) {
    if (block.t === 'figure' && block.name === 'cover') {
      flush();
      out.push(<ArticleCover key="cover" entries={entries} slug={article.meta.slug} />);
    } else if (block.t === 'h2') {
      flush();
      seenSection = true;
      out.push(<div key={`h-${out.length}`} className="b-sec wide"><h2><Inline text={block.text} /></h2></div>);
    } else if (block.t === 'entry') {
      flush();
      out.push(
        <article key={`e-${block.rank}`} id={entryId(block)} className="tile ar-entry" aria-label={`${block.rank}. ${block.name}`}>
          <span className="ar-rank ar-logo" data-blok-testid="entry-logo" data-face={entryId(block) === 'blok' ? '' : undefined} aria-hidden="true">
            {block.rank === 1 && <Crown className="ar-rank-crown" />}
            {entryId(block) === 'blok'
              ? <span className="ar-logo-mark" dangerouslySetInnerHTML={BLOK_MARK} />
              : logoOf(block, article.meta.slug)
                ? <img src={logoOf(block, article.meta.slug)} alt="" loading="lazy" decoding="async" />
                : block.name.charAt(0)}
          </span>
          <div className="ar-body">
            <h3>
              <span className="ar-h3-rank" data-blok-testid="entry-rank">{block.rank}.</span>
              <a href={block.url} {...OUTSIDE}>{block.name}</a>
            </h3>
            {block.body.map((child, index) => <Block key={index} block={child} entries={entries} />)}
          </div>
        </article>,
      );
    } else {
      tile.push(block);
    }
  }
  flush();

  return (
    <div className="s-wrap">
      <div className="bento ar-page">
        <header className="pg-head ar-head">
          <h1 className="ar-title" tabIndex={-1}>{titleParts(article.meta.title)}</h1>
          <p className="ar-meta">
            {articleDate(article.meta.date)} · {article.meta.readingMinutes}-{t('articles.minuteRead')}
          </p>
        </header>
        {out}
      </div>
      <ScrollTop label={t('articles.toTop')} />
    </div>
  );
};

const ArticlePage: React.FC<{ article: Article }> = ({ article }) => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <ArticleView article={article} />
    </PageMain>
    <Footer />
  </>
);

export default ArticlePage;
