// docs/src/pages/ServerPage.tsx
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { Typo } from '../components/common/Typo';
import { Prose } from '../components/common/Prose';
import { PageToc } from '../components/api/OnThisPage';
import { ServerPathSection } from '../components/server/ServerPathSection';
import { CodeBlock } from '../components/common/CodeBlock';
import { useServerTranslations } from '../hooks/useServerTranslations';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { getRouteMetadata } from '../seo/route-metadata';
import { localizedPath } from '../seo/locales';

const ENGLISH_H1 = 'Uploads and link previews';

/**
 * The deployment-paths page. Order is load-bearing: the coverage limit is stated
 * before anything is chosen, and the path that runs no service comes first —
 * an extra service to run is the single biggest reason someone installs nothing.
 */
export const ServerContent: React.FC = () => {
  const { locale, t } = useI18n();
  const { coverageNote, paths: serverPaths, limits: serverLimits, mcpIntro, mcpBuilds, mcpDifferences } = useServerTranslations();
  // See PresetsContent: the descriptive H1 lives in route-metadata.ts.
  const heading = getRouteMetadata(localizedPath('/server', locale))?.h1 ?? ENGLISH_H1;

  return (
    <div className="s-wrap d-grid d-solo" data-blok-testid="server-docs">
      <div className="d-main">
        <article className="d-art">
          <h1>
            <Typo>{heading}</Typo>
          </h1>
          <div className="d-lead">
            <Prose text={t('server.intro')} />
          </div>

          <div className="d-call d-sec" data-blok-testid="server-coverage-note">
            <p><b>{t('server.coverageLabel')}</b></p>
            <div>
              <Prose text={coverageNote} />
            </div>
          </div>

          <div className="d-table">
            <table data-blok-testid="server-table">
              <thead>
                <tr>
                  <th>{t('server.tablePath')}</th>
                  <th>{t('server.tableAppRoute')}</th>
                  <th>{t('server.tableRunsService')}</th>
                </tr>
              </thead>
              <tbody>
                {serverPaths.map((path) => (
                  <tr key={path.id} data-blok-testid={`server-summary-${path.id}`}>
                    <td className="ink">
                      <a href={`#${path.id}`}>
                        <Typo>{path.title}</Typo>
                      </a>
                    </td>
                    <td>{path.appRoute.length > 0 ? t('server.yes') : t('server.none')}</td>
                    <td>{path.runsService ? t('server.yes') : t('server.no')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        <article id="limits" className="d-art" data-blok-testid="server-limits">
          <h2 className="d-h">{t('server.limitsHeading')}</h2>
          {serverLimits.map((limit) => (
            <div key={limit.id} className="d-sub" data-blok-testid={`server-limit-${limit.id}`}>
              <h3>
                <Typo>{limit.title}</Typo>
              </h3>
              <div className="d-prose">
                <Prose text={limit.body} />
              </div>
              {limit.samples?.map((sample) => (
                <div key={sample.label} className="d-sample">
                  <p className="d-lbl">
                    <Typo>{sample.label}</Typo>
                  </p>
                  <CodeBlock code={sample.code} language={sample.language} />
                </div>
              ))}
            </div>
          ))}
        </article>

        <div className="d-main" data-blok-testid="server-paths">
          {serverPaths.map((path) => (
            <ServerPathSection key={path.id} section={path} />
          ))}
        </div>

        <section id="mcp" className="d-art" data-blok-testid="server-mcp" aria-label={t('server.mcpHeading')}>
          <h2 className="d-h">
            <Typo>{t('server.mcpHeading')}</Typo>
          </h2>
          <div className="d-prose d-h-lead">
            <Prose text={mcpIntro} />
          </div>
          {mcpBuilds.map((build) => (
            <div key={build.id} id={`mcp-${build.id}`} className="d-sec" data-blok-testid={`server-mcp-${build.id}`}>
              <h3 className="d-h3">
                <Typo>{build.title}</Typo>
              </h3>
              <div className="d-prose">
                <Prose text={build.description} />
              </div>
              {build.samples.map((sample) => (
                <div key={sample.label} className="d-sample">
                  <p className="d-lbl">
                    <Typo>{sample.label}</Typo>
                  </p>
                  <CodeBlock
                    code={sample.code}
                    language={sample.language}
                    copyKind={sample.install ? 'install' : undefined}
                  />
                </div>
              ))}
            </div>
          ))}
          <div className="d-prose d-sec" data-blok-testid="server-mcp-differences">
            <Prose text={mcpDifferences} />
          </div>
        </section>
      </div>
      <PageToc
        items={[
          { id: 'limits', label: t('server.limitsHeading') },
          ...serverPaths.map((path) => ({ id: path.id, label: path.title })),
          { id: 'mcp', label: t('server.mcpHeading') },
        ]}
      />
    </div>
  );
};

export const ServerPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <ServerContent />
    </PageMain>
    <Footer />
  </>
);
