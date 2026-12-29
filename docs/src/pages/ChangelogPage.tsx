import { Link } from "../components/common/Link";
import { useMemo } from "react";
// Inlined at build time so the changelog prose lands in the prerendered HTML.
import CHANGELOG_MARKDOWN from "../../../CHANGELOG.md?raw";
import { Nav } from "../components/layout/Nav";
import { PageMain } from "../components/layout/PageMain";
import { Footer } from "../components/layout/Footer";
import { parseChangelog } from "../utils/changelog-parser";
import type { Release } from "@/types/changelog";
import { NAV_LINKS } from "../utils/constants";
import { useI18n } from "../contexts/I18nContext";
import { Typo } from "../components/common/Typo";
import { trackEvent, ANALYTICS_EVENTS } from "@/lib/analytics";

const ExternalIcon: React.FC = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" />
  </svg>
);

/** A release's changes under one heading per kind, breaking first, then in the order the kinds appear. */
const groupByKind = (changes: Release["changes"]): [string, Release["changes"]][] => {
  const written = changes.filter((change) => change.description.trim().length > 0);
  const kinds = [...new Set<string>(written.map((change) => change.category))];
  const ordered = [...kinds.filter((kind) => kind === "breaking"), ...kinds.filter((kind) => kind !== "breaking")];

  return ordered.map((kind) => [kind, written.filter((change) => change.category === kind)]);
};

const LOCALE_MAP: Record<string, string> = {
  en: "en-US",
};

const formatDate = (dateString: string, locale: string): string => {
  // A bare YYYY-MM-DD parses as UTC midnight, which renders as the previous day
  // in any zone behind UTC — so build the date from its parts in local time.
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString(LOCALE_MAP[locale] ?? "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

/**
 * Format a changelog description with proper styling for:
 * - **bold** text (feature names)
 * - `code` backticks
 * - — em-dashes (visual separators)
 */
const formatDescription = (text: string): React.ReactNode => {
  // Split by em-dash to separate title from description
  const parts = text.split(/\s*—\s*/);
  const hasEmDash = parts.length > 1;

  function formatPart(part: string, key: number): React.ReactNode {
    // Match **bold** and `code` patterns
    const regex = /(\*\*[^*]+\*\*)|(`[^`]+`)/g;
    const matches = Array.from(part.matchAll(regex));

    if (matches.length === 0) {
      return part;
    }

    const tokens: React.ReactNode[] = [];
    const buildToken = (matched: string, matchIndex: number): React.ReactNode => {
      const isBold = matched.startsWith("**") && matched.endsWith("**");
      const isCode = matched.startsWith("`") && matched.endsWith("`");

      if (isBold) {
        // A title routinely names an API, so the code spans inside the bold
        // run have to be formatted too rather than printed with their backticks
        return (
          <strong key={`${key}-${matchIndex}`}>
            {formatPart(matched.slice(2, -2), matchIndex)}
          </strong>
        );
      }

      if (isCode) {
        return (
          <code key={`${key}-${matchIndex}`}>
            {matched.slice(1, -1)}
          </code>
        );
      }

      return matched;
    };

    matches.reduce((lastIndex, match) => {
      const matchIndex = match.index ?? 0;
      const matched = match[0];

      if (matchIndex > lastIndex) {
        tokens.push(part.slice(lastIndex, matchIndex));
      }

      tokens.push(buildToken(matched, matchIndex));

      return matchIndex + matched.length;
    }, 0);

    // Add remaining text after last match
    const lastMatch = matches[matches.length - 1];
    const lastMatchEnd = (lastMatch.index ?? 0) + lastMatch[0].length;

    if (lastMatchEnd < part.length) {
      tokens.push(part.slice(lastMatchEnd));
    }

    return tokens;
  }

  if (hasEmDash) {
    return (
      <>
        <span className="cl-lead">{formatPart(parts[0], 0)}</span>
        <span> — </span>
        <span>{formatPart(parts.slice(1).join(" — "), 1)}</span>
      </>
    );
  }

  return formatPart(text, 0);
};

const ChangelogContent: React.FC = () => {
  const { t, locale } = useI18n();
  // `t` returns the key itself when it cannot resolve it, so an unresolved key
  // has to be detected rather than treated as a falsy value.
  const translateOr = (key: string, fallback: string): string => {
    const translated = t(key);
    return translated !== key ? translated : fallback;
  };
  // Parsed from the build-time import, not fetched: prerendering runs no
  // effects, so a runtime fetch would freeze this route's HTML at its loading
  // state and ship the site's largest prose asset to crawlers as "Loading…".
  const releases: Release[] = useMemo(() => parseChangelog(CHANGELOG_MARKDOWN), []);

  const visibleReleases = releases.filter((release) =>
    release.changes.some((c) => c.description.trim().length > 0),
  );

  return (
    <div className="s-wrap">
      <div className="bento">
        <div className="pg-head">
          <h1>{t('changelog.title')}</h1>
        </div>

        {visibleReleases.map((release) => (
          <article key={release.version} className="cl-rel">
            <div className="cl-side">
              <div>
                <h2>
                  {release.releaseUrl ? (
                    <a
                      href={release.releaseUrl}
                      className="cl-ver"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackEvent(ANALYTICS_EVENTS.changelogVersionOpen, {
                          version: release.version,
                          release_type: release.releaseType,
                        })
                      }
                    >
                      v{release.version}
                    </a>
                  ) : (
                    <span className="cl-ver">v{release.version}</span>
                  )}
                </h2>
                <div className="cl-meta">
                  <span>
                    {translateOr(
                      `changelog.releaseType.${release.releaseType}`,
                      release.releaseType,
                    )}
                  </span>
                  {" · "}
                  <span>{formatDate(release.date, locale)}</span>
                </div>
              </div>
            </div>

            <div className="cl-list">
              {groupByKind(release.changes).map(([kind, changes]) => (
                <section key={kind}>
                  <h3 className="cl-kind" data-kind={kind}>
                    {translateOr(`changelog.category.${kind}`, kind)}
                  </h3>
                  <ul>
                    {changes.map((change, index) => (
                      <li key={index}>
                        <p>
                          {formatDescription(change.description)}
                          {change.link && (
                            <Link to={change.link}>
                              <Typo>{t('changelog.viewDocs')}</Typo>
                              <ExternalIcon />
                            </Link>
                          )}
                        </p>
                        {change.details && change.details.length > 0 && (
                          <ul>
                            {change.details.map((detail, detailIndex) => (
                              <li key={detailIndex}>{formatDescription(detail)}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};

const ChangelogPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <ChangelogContent />
    </PageMain>
    <Footer />
  </>
);

export { ChangelogContent };
export default ChangelogPage;
