import { useParams } from 'react-router';
import ArticlePage from '../pages/ArticlePage';
import NotFound from './not-found';
import { ARTICLES } from '../articles';

/** /articles/<slug>: the article, or the 404 page for a slug that names none. */
const ArticleRoute: React.FC = () => {
  const { slug } = useParams();
  const article = ARTICLES.find((item) => item.meta.slug === slug);

  return article ? <ArticlePage article={article} /> : <NotFound />;
};

export default ArticleRoute;
