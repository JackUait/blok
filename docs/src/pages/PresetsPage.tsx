// docs/src/pages/PresetsPage.tsx
import { Typo } from '../components/common/Typo';
import { PageToc } from '../components/api/OnThisPage';
import { PresetSection } from '../components/presets/PresetSection';
import { usePresetsTranslations } from '../hooks/usePresetsTranslations';
import { useI18n } from '../contexts/I18nContext';
import { getRouteMetadata } from '../seo/route-metadata';
import { localizedPath } from '../seo/locales';

const ENGLISH_H1 = 'Storage presets';

/**
 * The storage-presets body: summary table, then one section per preset. It
 * renders inside the docs page's article at /docs/presets.
 */
export const PresetsContent: React.FC = () => {
  const { locale, t } = useI18n();
  const presets = usePresetsTranslations();
  // See ToolSection: the descriptive H1 lives in route-metadata.ts.
  const heading = getRouteMetadata(localizedPath('/docs/presets', locale))?.h1 ?? ENGLISH_H1;

  return (
    <div data-blok-testid="presets-docs">
      <h1>
        <Typo>{heading}</Typo>
      </h1>
      <p className="d-lead">
        <Typo>{t('presets.intro')}</Typo>
      </p>

      <div className="d-table d-sec">
        <table data-blok-testid="presets-table">
          <thead>
            <tr>
              <th>{t('presets.tablePreset')}</th>
              <th>{t('presets.tableRehosts')}</th>
              <th>{t('presets.tableProduction')}</th>
            </tr>
          </thead>
          <tbody>
            {presets.map((preset) => (
              <tr key={preset.id} data-blok-testid={`presets-summary-${preset.id}`}>
                <td className="ink">
                  <a href={`#${preset.id}`}>{preset.title}</a>
                </td>
                <td>{preset.supportsUploadByUrl ? t('presets.yes') : t('presets.no')}</td>
                <td>{preset.productionReady ? t('presets.yes') : t('presets.no')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {presets.map((preset) => (
        <PresetSection key={preset.id} section={preset} />
      ))}
    </div>
  );
};

/** The "On this page" column for /docs/presets. */
export const PresetsToc: React.FC = () => {
  const presets = usePresetsTranslations();
  return <PageToc items={presets.map((preset) => ({ id: preset.id, label: preset.title }))} />;
};
