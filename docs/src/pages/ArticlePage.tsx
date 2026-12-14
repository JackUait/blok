import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { Inline, MEASURES, OUTSIDE, articleDate, entryId, parseScore, type Article, type ArticleBlock, type Entry } from '../articles/markdown';
import { markSvg } from '../brand/logo-geometry';
import { ArticleCover, Crown, MeasureCards, NumberSteps, ScoresChart, SourceList, StarsChart } from '../articles/figures';

/** The ranks cycle through the toy colors, top to bottom. */
const RANK_TOYS = ['yellow', 'pink', 'blue', 'green', 'orange'] as const;

/** Official logo files, by entry id, each from the project's own repo or site. Mina Rich Editor has no logo. */
const LOGOS: Record<string, string> = {
  'editor-js': 'editor-js.svg', blocknote: 'blocknote.svg', tiptap: 'tiptap.svg', milkdown: 'milkdown.svg',
  gutenberg: 'gutenberg.svg', trix: 'trix.svg', 'yoopta-editor': 'yoopta-editor.png', lexical: 'lexical.svg',
  prosemirror: 'prosemirror.svg', univer: 'univer.svg', notectl: 'notectl.svg', 'wangeditor-next': 'wangeditor-next.png', yiitap: 'yiitap.svg',
};
// A fixed ink: the tile is light in both themes.
const BLOK_MARK = { __html: markSvg('#1f2328') };

/** "**License:** MIT" — a list made only of these reads as facts. */
const FACT = /^\*\*(.+?):\*\*\s*(.*)$/;

/** A score as 13 cells, colored by the measure each point came from. */
const ScoreCells: React.FC<{ text: string; bare?: boolean }> = ({ text, bare }) => {
  const score = parseScore(text);
  if (!score) return <Inline text={text} />;
  return (
    <span className="ar-cells" role="img" aria-label={text}>
      {!bare && <b>{score.total}</b>}
      <span>
        {MEASURES.flatMap((m, i) => Array.from({ length: m.max }, (_, n) => (
          <i key={`${i}-${n}`} data-group={m.group} data-on={n < score.parts[i]} />
        )))}
      </span>
    </span>
  );
};

/** "≈39.3k as of 2026-12-14" → "39.3k". */
const shortStars = (value: string): string => /([\d.]+k?)/.exec(value)?.[1] ?? value;

/** "yes. Last npm release `@tiptap/core` 3.35.2 on 2026-12-07." → its date and its package line. */
const releaseOf = (value: string): { date: string; what: string } | null => {
  const found = /release\s+(.+?)\s+on\s+(\d{4}-\d{2}-\d{2})/.exec(value);
  return found ? { date: articleDate(found[2]), what: found[1].replace(/`/g, '') } : null;
};

/** An entry's facts: four big stats on top, then the longer facts as labeled rows. */
const EntryFacts: React.FC<{ facts: { label: string; value: string }[] }> = ({ facts }) => {
  const get = (label: string) => facts.find((fact) => fact.label === label)?.value;
  const score = parseScore(get('Score') ?? '');
  const stars = get('GitHub stars');
  const license = get('License');
  const release = releaseOf(get('Maintained') ?? '');
  const rest = facts.filter((fact) => !['Score', 'GitHub stars', 'License', 'Maintained'].includes(fact.label));

  return (
    <div className="ar-facts">
      <div className="ar-stats">
        {score && (
          <div className="ar-stat ar-stat-score" data-blok-testid="entry-stat" data-label="Score">
            <span className="ar-stat-label">Score</span>
            <span className="ar-stat-value">{score.total}<small>/{/ of (\d+)/.exec(get('Score') ?? '')?.[1]}</small></span>
            <ScoreCells text={get('Score') ?? ''} bare />
          </div>
        )}
        {stars && (
          <div className="ar-stat" data-blok-testid="entry-stat" data-label="GitHub stars">
            <span className="ar-stat-label">GitHub stars</span>
            <span className="ar-stat-value">{shortStars(stars)}</span>
            <span className="ar-stat-note">on Dec 14, 2026</span>
          </div>
        )}
        {license && (
          <div className="ar-stat" data-blok-testid="entry-stat" data-label="License">
            <span className="ar-stat-label">License</span>
            <span className="ar-stat-value ar-stat-text"><Inline text={license} /></span>
          </div>
        )}
        {release && (
          <div className="ar-stat" data-blok-testid="entry-stat" data-label="Last release">
            <span className="ar-stat-label">Last release</span>
            <span className="ar-stat-value ar-stat-text">{release.date}</span>
            <span className="ar-stat-note ar-stat-code">{release.what}</span>
          </div>
        )}
      </div>
      <dl className="ar-rows">
        {rest.map((fact) => (
          <div key={fact.label} data-blok-testid="entry-fact" data-label={fact.label}>
            <dt>{fact.label}</dt>
            <dd><Inline text={fact.value} /></dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

const Block: React.FC<{ block: ArticleBlock; entries: Entry[] }> = ({ block, entries }) => {
  switch (block.t) {
    case 'figure':
      if (block.name === 'scores') return <ScoresChart entries={entries} />;
      if (block.name === 'stars') return <StarsChart entries={entries} />;
      return null;
    case 'img':
      return (
        <figure className="ar-shot">
          {/* Every article screenshot is 2000×1250, retina at its 936px column; ArticlesPage.test.tsx checks the files. */}
          <img src={block.src} alt={block.alt} width={2000} height={1250} loading="lazy" decoding="async" />
          {block.caption && <figcaption><Inline text={block.caption} /></figcaption>}
        </figure>
      );
    case 'p':
      return <p className={block.text.startsWith('**Pick it if**') ? 'ar-pick' : undefined}><Inline text={block.text} /></p>;
    case 'ul': {
      if (block.items.every((item) => /^<https?:\/\//.test(item))) return <SourceList items={block.items} />;
      if (block.items.every((item) => /^\*\*\d+\*\* /.test(item))) return <NumberSteps items={block.items} />;
      const facts = block.items.map((item) => FACT.exec(item));
      if (facts.every(Boolean)) {
        return (
          <EntryFacts facts={facts.flatMap((fact) => (fact ? [{ label: fact[1], value: fact[2] }] : []))} />
        );
      }
      return <ul>{block.items.map((item) => <li key={item}><Inline text={item} /></li>)}</ul>;
    }
    case 'table':
      if (block.head.join('|') === 'Measure|Points|How we scored it') return <MeasureCards rows={block.rows} />;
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

/** A title that opens with a number gets that number on a toy block. A second sentence starts its own line. */
const titleParts = (title: string): React.ReactNode => {
  const [head, ...rest] = title.split(/(?<=\.)\s+/);
  const match = /^(\d+)\s+(.*)$/.exec(head);
  const lead = match
    ? <><span className="ar-title-num" data-toy="yellow" data-blok-testid="title-number">{match[1]}</span> {keepHyphenated(match[2])}</>
    : keepHyphenated(head);
  return (
    <>
      {lead}
      {rest.length > 0 && <> <span className="ar-title-tail">{rest.join(' ')}</span></>}
    </>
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
      out.push(<ArticleCover key="cover" entries={entries} />);
    } else if (block.t === 'h2') {
      flush();
      seenSection = true;
      out.push(<div key={`h-${out.length}`} className="b-sec wide"><h2><Inline text={block.text} /></h2></div>);
    } else if (block.t === 'entry') {
      flush();
      out.push(
        <article key={`e-${block.rank}`} id={entryId(block)} className="tile ar-entry" aria-label={`${block.rank}. ${block.name}`}>
          <span className="ar-rank ar-logo" data-blok-testid="entry-logo" aria-hidden="true">
            {block.rank === 1 && <Crown className="ar-rank-crown" />}
            {entryId(block) === 'blok'
              ? <span className="ar-logo-mark" dangerouslySetInnerHTML={BLOK_MARK} />
              : LOGOS[entryId(block)]
                ? <img src={`/articles/${article.meta.slug}/logos/${LOGOS[entryId(block)]}`} alt="" loading="lazy" decoding="async" />
                : block.name.charAt(0)}
          </span>
          <div className="ar-body">
            <h3>
              <span className="ar-h3-rank" data-toy={RANK_TOYS[(block.rank - 1) % RANK_TOYS.length]} data-blok-testid="entry-rank">{block.rank}</span>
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
          <h1 className="ar-title">{titleParts(article.meta.title)}</h1>
          <p className="ar-lead" data-blok-testid="article-lead">{article.meta.description}</p>
          <p className="ar-meta">
            {articleDate(article.meta.date)} · {article.meta.readingMinutes}-{t('articles.minuteRead')}
          </p>
        </header>
        {out}
      </div>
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
