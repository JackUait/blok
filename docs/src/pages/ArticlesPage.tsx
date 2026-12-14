import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { Link } from '../components/common/Link';
import { Typo } from '../components/common/Typo';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { ARTICLES } from '../articles';
import { articleDate, type Article } from '../articles/markdown';

/** Every article, newest first, each a block that links to it. */
export const ArticlesList: React.FC<{ articles: Article[] }> = ({ articles }) => {
  const { t } = useI18n();
  const newestFirst = [...articles].sort((a, b) => b.meta.date.localeCompare(a.meta.date));

  return (
    <div className="s-wrap">
      <div className="bento">
        <div className="pg-head">
          <h1>{t('articles.title')}</h1>
        </div>
        {newestFirst.map(({ meta }) => (
          <Link key={meta.slug} to={`/articles/${meta.slug}`} className="tile ar-card">
            <span className="ar-meta">{articleDate(meta.date)} · {meta.readingMinutes}-{t('articles.minuteRead')}</span>
            <h2><Typo>{meta.title}</Typo></h2>
            <p><Typo>{meta.description}</Typo></p>
          </Link>
        ))}
      </div>
    </div>
  );
};

const ArticlesPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <ArticlesList articles={ARTICLES} />
    </PageMain>
    <Footer />
  </>
);

export default ArticlesPage;
