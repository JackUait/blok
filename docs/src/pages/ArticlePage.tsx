import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { Inline, OUTSIDE, articleDate, type Article, type ArticleBlock } from '../articles/markdown';

/** The ranks cycle through the toy colors, top to bottom. */
const RANK_TOYS = ['yellow', 'pink', 'blue', 'green', 'orange'] as const;

/** "**License:** MIT" — a list made only of these reads as facts. */
const FACT = /^\*\*(.+?):\*\*\s*(.*)$/;

const Block: React.FC<{ block: ArticleBlock }> = ({ block }) => {
  switch (block.t) {
    case 'p':
      return <p className={block.text.startsWith('**Pick it if**') ? 'ar-pick' : undefined}><Inline text={block.text} /></p>;
    case 'ul': {
      const facts = block.items.map((item) => FACT.exec(item));
      if (facts.every(Boolean)) {
        return (
          <dl className="ar-facts">
            {facts.map((fact) => fact && (
              <div key={fact[1]}>
                <dt>{fact[1]}</dt>
                <dd><Inline text={fact[2]} /></dd>
              </div>
            ))}
          </dl>
        );
      }
      return <ul>{block.items.map((item) => <li key={item}><Inline text={item} /></li>)}</ul>;
    }
    case 'table':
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

/**
 * One article. Each h2 opens a section; the blocks under it share one tile,
 * except ranked entries, which are tiles of their own.
 */
export const ArticleView: React.FC<{ article: Article }> = ({ article }) => {
  const { t } = useI18n();
  const out: React.ReactNode[] = [];
  let tile: ArticleBlock[] = [];
  const flush = () => {
    if (tile.length === 0) return;
    const blocks = tile;
    out.push(
      <section key={`tile-${out.length}`} className="tile pg-card ar-prose ar-wide">
        {blocks.map((block, index) => <Block key={index} block={block} />)}
      </section>,
    );
    tile = [];
  };

  for (const block of article.blocks) {
    if (block.t === 'h2') {
      flush();
      out.push(<div key={`h-${out.length}`} className="b-sec wide"><h2><Inline text={block.text} /></h2></div>);
    } else if (block.t === 'entry') {
      flush();
      out.push(
        <article key={`e-${block.rank}`} className="tile ar-entry" aria-label={`${block.rank}. ${block.name}`}>
          <span className="ar-rank" data-toy={RANK_TOYS[(block.rank - 1) % RANK_TOYS.length]} aria-hidden="true">{block.rank}</span>
          <div className="ar-body">
            <h3><a href={block.url} {...OUTSIDE}>{block.name}</a></h3>
            {block.body.map((child, index) => <Block key={index} block={child} />)}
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
          <h1>{article.meta.title}</h1>
          <p className="ar-meta">
            {articleDate(article.meta.date)} · {article.meta.readingMinutes} {t('articles.minRead')}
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
