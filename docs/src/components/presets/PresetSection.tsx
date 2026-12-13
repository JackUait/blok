// docs/src/components/presets/PresetSection.tsx
import { CodeBlock } from '../common/CodeBlock';
import { Typo } from '../common/Typo';
import { Prose } from '../common/Prose';
import { useI18n } from '../../contexts/I18nContext';
import type { PresetSection as PresetSectionType } from './presets-data';

interface PresetSectionProps {
  section: PresetSectionType;
}

export const PresetSection: React.FC<PresetSectionProps> = ({ section }) => {
  const { t } = useI18n();

  return (
    <section
      id={section.id}
      className="d-art"
      data-blok-testid={`presets-section-${section.id}`}
      aria-label={section.title}
    >
      <h2 className="d-h">
        <Typo>{section.title}</Typo>
      </h2>
      <div className="d-prose d-h-lead">
        <Prose text={section.description} />
      </div>

      <div className="d-call">
        <p><b>{t('presets.reHosting')}</b></p>
        <div>
          <Prose text={section.uploadByUrlNote} />
        </div>
      </div>

      {!section.productionReady && section.productionNote && (
        <div className="d-call" data-c="warn">
          <p><b>{t('presets.notForProduction')}</b></p>
          <div>
            <Prose text={section.productionNote} />
          </div>
        </div>
      )}

      {section.configOptions.length > 0 && (
        <div className="d-sub">
          <h3>
            {t('tools.configuration')}
          </h3>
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
                                        data-blok-testid={`presets-config-${section.id}-${opt.option}`}
                  >
                    <td>
                      <code>
                        {opt.option}
                      </code>
                    </td>
                    <td data-l={t('tools.type')}>
                      <code>
                        {opt.type}
                      </code>
                    </td>
                    <td data-l={t('tools.default')}>
                      <code>
                        {opt.default}
                      </code>
                    </td>
                    <td>
                      <Prose text={opt.description} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="d-sub">
        <h3>
          {t('presets.storageSetup')}
        </h3>
        <ul className="d-list">
          {section.storageSetup.map((step) => (
            <li key={step}>
              <Typo>{step}</Typo>
            </li>
          ))}
        </ul>
      </div>

      <div className="d-sub">
        <h3>
          {t('tools.usageExample')}
        </h3>
        <CodeBlock code={section.usageExample} language="typescript" />
      </div>
    </section>
  );
};
