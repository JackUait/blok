// docs/src/pages/PresetsPage.tsx
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { Typo } from '../components/common/Typo';
import { PageToc } from '../components/api/OnThisPage';
import { PresetSection } from '../components/presets/PresetSection';
import { usePresetsTranslations } from '../hooks/usePresetsTranslations';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { getRouteMetadata } from '../seo/route-metadata';
import { localizedPath } from '../seo/locales';

const ENGLISH_H1 = 'Storage presets';

/** The storage-presets documentation body — summary table, then one section per preset. */
export const PresetsContent: React.FC = () => {
  const { locale, t } = useI18n();
  const presets = usePresetsTranslations();
  // See ToolSection: the descriptive H1 lives in route-metadata.ts.
  const heading = getRouteMetadata(localizedPath('/presets', locale))?.h1 ?? ENGLISH_H1;

  return (
    <div className="s-wrap d-grid d-solo" data-blok-testid="presets-docs">
      <div className="d-main">
        <article className="d-art">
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
        </article>

        {presets.map((preset) => (
          <PresetSection key={preset.id} section={preset} />
        ))}
      </div>
      <PageToc items={presets.map((preset) => ({ id: preset.id, label: preset.title }))} />
    </div>
  );
};

export const PresetsPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <PresetsContent />
    </PageMain>
    <Footer />
  </>
);
