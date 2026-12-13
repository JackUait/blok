// docs/src/components/server/ServerPathSection.tsx
import { CodeBlock } from '../common/CodeBlock';
import { Link } from '../common/Link';
import { Typo } from '../common/Typo';
import { Prose } from '../common/Prose';
import { useI18n } from '../../contexts/I18nContext';
import type { ServerCodeSample, ServerPath } from './server-data';

interface ServerPathSectionProps {
  section: ServerPath;
}

const SampleGroup: React.FC<{ heading: string; samples: ServerCodeSample[] }> = ({
  heading,
  samples,
}) => (
  <div className="d-sub">
    <h3>{heading}</h3>
    <div>
      {samples.map((sample) => (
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
  </div>
);

export const ServerPathSection: React.FC<ServerPathSectionProps> = ({ section }) => {
  const { t } = useI18n();

  return (
    <section
      id={section.id}
      className="d-sec"
      data-blok-testid={`server-section-${section.id}`}
      aria-label={section.title}
    >
      <h2 className="d-h">
        <Typo>{section.title}</Typo>
      </h2>
      <p className="d-situation">
        <Typo>{section.situation}</Typo>
      </p>
      <div className="d-prose d-h-lead">
        <Prose text={section.description} />
      </div>

      {section.presetsPath !== undefined && (
        <Link
          to={section.presetsPath}
          className="btn btn-line"
        >
          {t('server.presetsLink')}
        </Link>
      )}

      {section.whatToRun.length > 0 && (
        <SampleGroup heading={t('server.whatToRun')} samples={section.whatToRun} />
      )}

      {section.appRoute.length > 0 && (
        <SampleGroup heading={t('server.appRoute')} samples={section.appRoute} />
      )}

      <SampleGroup heading={t('server.editorConfig')} samples={[section.editorConfig]} />

      <div className="d-sub">
        <h3>
          {t('server.failureModes')}
        </h3>
        <div className="d-table wide">
          <table>
            <thead>
              <tr>
                <th>
                  {t('server.failureSymptom')}
                </th>
                <th>
                  {t('server.failureCause')}
                </th>
                <th>{t('server.failureFix')}</th>
              </tr>
            </thead>
            <tbody>
              {section.failureModes.map((mode) => (
                <tr key={mode.symptom}>
                  <td className="ink">
                    <Typo>{mode.symptom}</Typo>
                  </td>
                  <td data-l={t('server.failureCause')}>
                    <Prose text={mode.cause} />
                  </td>
                  <td data-l={t('server.failureFix')}>
                    <Typo>{mode.fix}</Typo>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
