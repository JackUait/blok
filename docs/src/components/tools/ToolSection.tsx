// docs/src/components/tools/ToolSection.tsx
import { CodeBlock } from '../common/CodeBlock';
import { Typo } from '../common/Typo';
import { Prose } from '../common/Prose';
import type { ToolSection as ToolSectionType } from './tools-data';
import { useI18n } from '../../contexts/I18nContext';
import { useFramework } from '../../contexts/FrameworkContext';
import { adaptExample } from '../common/framework-adapt';
import { getRouteMetadata } from '../../seo/route-metadata';
import { localizedPath } from '../../seo/locales';

interface ToolSectionProps {
  section: ToolSectionType;
}

export const ToolSection: React.FC<ToolSectionProps> = ({ section }) => {
  const { t, locale } = useI18n();
  const { framework } = useFramework();
  const usage = adaptExample(section.usageExample, framework);
  // See ApiSection: the descriptive H1 lives in route-metadata.ts, which keys
  // off the locale in the path — so ask it in the reader's own tree.
  const heading = getRouteMetadata(localizedPath(`/docs/${section.id}`, locale))?.h1 ?? section.title;

  return (
    <section
      id={section.id}
      data-blok-testid={`tools-section-${section.id}`}
      aria-label={section.title}
    >
      <h1>
        <Typo>{heading}</Typo>
      </h1>
      <div className="d-lead">
        <Prose text={section.description} />
      </div>

      <div className="d-sec">
        <h2>
          {t('tools.import')}
        </h2>
        <CodeBlock code={section.importExample} language="typescript" />
      </div>

      {section.configOptions.length > 0 && (
        <div className="d-sec">
          <h2>
            {t('tools.configuration')}
          </h2>
          <div className="d-table wide">
            <table>
              <thead>
                <tr>
                  <th>{t('tools.option')}</th>
                  <th>{t('tools.type')}</th>
                  <th>{t('tools.default')}</th>
                  <th>{t('tools.description')}</th>
                </tr>
              </thead>
              <tbody>
                {section.configOptions.map((opt) => (
                  <tr
                    key={opt.option}
                                        data-blok-testid={`tools-config-${section.id}-${opt.option}`}
                  >
                    <td><code>{opt.option}</code></td>
                    <td data-l={t('tools.type')}><code>{opt.type}</code></td>
                    <td data-l={t('tools.default')}><code>{opt.default}</code></td>
                    <td><Prose text={opt.description} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="d-sec">
        <h2>
          <Typo>{t('tools.saveData')}</Typo>
        </h2>
        <CodeBlock code={section.saveDataShape} language="typescript" />
        <CodeBlock code={section.saveDataExample} language="json" />
      </div>

      <div className="d-sec">
        <h2>
          <Typo>{t('tools.usageExample')}</Typo>
        </h2>
        <CodeBlock code={usage.code} language={usage.language} />
      </div>
    </section>
  );
};
