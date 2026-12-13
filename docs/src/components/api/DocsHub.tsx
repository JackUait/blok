import { Link } from '../common/Link';
import { Typo } from '../common/Typo';
import { useI18n } from '../../contexts/I18nContext';
import { useDocsSidebarSections } from '../../hooks/useDocsSidebarSections';
import { localizedPath } from '../../seo/locales';
import { getRouteMetadata } from '../../seo/route-metadata';
import { DOCS_HUB_SUMMARIES } from './docs-hub-summaries';

/** The square before a group's name takes the block colors in turn. */
const GROUP_COLORS = ['yellow', 'blue', 'green', 'pink', 'orange'] as const;

/**
 * The `/docs` landing page. It used to be a client-side redirect, which left
 * every one of the ~57 reference pages without a crawlable parent — the only
 * thing linking them was a sidebar that is `display: none` below `lg`. Listing
 * them here, grouped and described, gives the whole reference one plain-HTML
 * entry point.
 */
export const DocsHub: React.FC = () => {
  const { t, locale } = useI18n();
  const sidebarSections = useDocsSidebarSections();

  // Fall back to English when the hub's own strings have no translation yet, so
  // a missing key never surfaces as a raw `api.hub.*` token on the page.
  const copy = (key: string, fallback: string): string => {
    const translated = t(key);
    return translated === key ? fallback : translated;
  };

  // Same as ApiSection: route-metadata owns the H1 for every locale, so the
  // heading a reader sees is the one the metadata, sitemap and JSON-LD declare.
  const heading =
    getRouteMetadata(localizedPath('/docs', locale))?.h1 ??
    copy('api.hub.title', 'Blok documentation');

  // No fallback to the full description or to English: either one brings back
  // a whole article (or English prose) inside every prerendered card.
  const summaries = DOCS_HUB_SUMMARIES[locale];

  return (
    <div className="hub-main" data-blok-testid="docs-hub">
      <div className="tile hub-top" data-toy="yellow">
        <h1>
          <Typo>{heading}</Typo>
        </h1>
        <p>
          <Typo>
            {copy(
              'api.hub.intro',
              'Guides, the full API reference, and every built-in block and inline tool. New here? Start with the quick start and have an editor running in five minutes.',
            )}
          </Typo>
        </p>
      </div>

      {sidebarSections.map((group, index) => (
        <section key={group.title}>
          <h2 className="hub-lbl" data-dot={GROUP_COLORS[index % GROUP_COLORS.length]}>
            <Typo>{group.title}</Typo>
          </h2>
          <ul>
            {group.links.map((link) => (
              <li key={link.id} data-blok-testid={`docs-hub-entry-${link.id}`}>
                <Link to={`/docs/${link.id}`} className="tile hub-card">
                  <b>
                    <Typo>{link.label}</Typo>
                  </b>
                  {summaries[link.id] && (
                    <span>
                      <Typo>{summaries[link.id]}</Typo>
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
