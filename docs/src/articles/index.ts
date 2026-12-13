import { parseArticle, type Article } from './markdown';
import openSourceEditors from './open-source-block-editors-compared.md?raw';

/**
 * Every published article. An article is a Markdown file in this folder named by its slug;
 * import it here and it gets its /articles/<slug> page.
 */
export const ARTICLES: Article[] = [parseArticle(openSourceEditors)];
