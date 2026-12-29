import {
  COMPATIBILITY_GROUPS,
  CSS_MAPPINGS,
  DIFF_CHANGES,
  MIGRATION_STEPS,
  type CompatibilityGroup,
} from "./migration-data";
import { MigrationSectionHeader } from "./MigrationSectionHeader";
import { Diff } from "./Diff";
import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";
import { Prose } from '../common/Prose';

const stepNumber = (id: string): number =>
  MIGRATION_STEPS.findIndex((step) => step.id === id) + 1;

/** The block color says how much work a group is. */
const GROUP_HUE: Record<CompatibilityGroup["id"], string> = {
  "drop-in": "fern",
  auto: "honey",
  "not-bundled": "tang",
};

const Arrow: React.FC = () => (
  <svg viewBox="0 0 40 24" width="26" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 12h33M27 4l9 8-9 8" />
  </svg>
);

/** Steps 2–5 of the migration guide. */
export const MigrationSteps: React.FC = () => {
  const { t } = useI18n();

  return (
    <>
      <section id="changes" className="mr-sec" data-blok-testid="changes-section">
        <MigrationSectionHeader
          step={stepNumber("changes")}
          title={t('migration.sectionChangesTitle')}
          description={t('migration.sectionChangesDescription')}
        />

        <div className="tile cw mr-diffs" data-blok-testid="changes-diff">
          {DIFF_CHANGES.map((change) => (
            <div key={change.titleKey} data-blok-testid="change-row">
              <h3><Typo>{t(change.titleKey)}</Typo></h3>
              <Diff removed={change.removed} added={change.added} />
            </div>
          ))}
        </div>
      </section>

      <section id="css" className="mr-sec" data-blok-testid="css-reference-section">
        <MigrationSectionHeader
          step={stepNumber("css")}
          title={t('migration.sectionCssTitle')}
          description={t('migration.sectionCssDescription')}
        />

        <div className="tile cw mr-map" data-blok-testid="migration-table">
          <div className="mg-ren">
            <span className="mg-ren-head"><Typo>{t('migration.heroFromEditorJS')}</Typo></span>
            <span aria-hidden />
            <span className="mg-ren-head">{t('migration.heroBlok')}</span>
            {CSS_MAPPINGS.flatMap((mapping) => [
              <code key={`${mapping.editorjs}-old`} className="mg-o">{mapping.editorjs}</code>,
              <Arrow key={`${mapping.editorjs}-arrow`} />,
              <code key={`${mapping.editorjs}-new`} className="mg-n">{mapping.blok}</code>,
            ])}
          </div>
        </div>
      </section>

      <section id="tools" className="mr-sec" data-blok-testid="custom-tools-section">
        <MigrationSectionHeader
          step={stepNumber("tools")}
          title={t('migration.sectionToolsTitle')}
          description={t('migration.sectionToolsDescription')}
        />

        <div className="mr-sec" data-blok-testid="custom-tools-grid">
          <article className="tile cw mr-dark" data-blok-testid="custom-tool-card">
            <h3><Typo>{t('migration.customInlineToolTitle')}</Typo></h3>
            <Diff
              removed={t('migration.customInlineToolBefore')}
              added={t('migration.customInlineToolAfter')}
            />
          </article>

          <div className="mr-two">
            <article className="tile pg-card" data-blok-testid="custom-tool-card">
              <h3><Typo>{t('migration.customInlineToolFastPathTitle')}</Typo></h3>
              <p><Typo>{t('migration.customInlineToolFastPathNote')}</Typo></p>
              <code className="pg-code">{t('migration.customInlineToolFastPathCode')}</code>
            </article>

            <article className="tile pg-card" data-blok-testid="custom-tool-card">
              <h3><Typo>{t('migration.customBlockToolTitle')}</Typo></h3>
              <p><Typo>{t('migration.customBlockToolNote')}</Typo></p>
            </article>
          </div>
        </div>

        <div className="mr-sec" data-blok-testid="dropped-fields-note">
          <div className="tile pg-card">
            <h3><Typo>{t('migration.droppedFieldsTitle')}</Typo></h3>
            <Prose text={t('migration.droppedFieldsWarning')} className="mr-prose" />
          </div>
          <div className="tile cw mr-table">
            <div>
              <span><Typo>{t('migration.droppedFieldsColBlock')}</Typo></span>
              <span><Typo>{t('migration.droppedFieldsColFields')}</Typo></span>
            </div>
            {([
              ['droppedFieldsQuoteBlock', 'droppedFieldsQuoteFields'],
              ['droppedFieldsImageBlock', 'droppedFieldsImageFields'],
              ['droppedFieldsLinkToolBlock', 'droppedFieldsLinkToolFields'],
              ['droppedFieldsListBlock', 'droppedFieldsListFields'],
              ['droppedFieldsAttachesBlock', 'droppedFieldsAttachesFields'],
              ['droppedFieldsMarkerBlock', 'droppedFieldsMarkerFields'],
            ] as const).map(([blockKey, fieldsKey]) => (
              <div key={blockKey}>
                <code>{t(`migration.${blockKey}`)}</code>
                <span><Typo>{t(`migration.${fieldsKey}`)}</Typo></span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="verify" className="mr-sec" data-blok-testid="supported-versions-section">
        <MigrationSectionHeader
          step={stepNumber("verify")}
          title={t('migration.sectionVerifyTitle')}
          description={t('migration.sectionVerifyDescription')}
        />

        <aside className="tile pg-card" data-blok-testid="supported-versions-target">
          <h3><Typo>{t('migration.supportedVersionsTargetTitle')}</Typo></h3>
          <p><Typo>{t('migration.supportedVersionsTarget')}</Typo></p>
        </aside>

        <div className="mr-sec" data-blok-testid="compatibility-matrix">
          {COMPATIBILITY_GROUPS.map((group) => (
            <div key={group.id} className="tile wash mr-compat" data-hue={GROUP_HUE[group.id]} data-blok-testid="compatibility-group">
              <h3><Typo>{t(group.titleKey)}</Typo></h3>
              <p><Typo>{t(group.hintKey)}</Typo></p>
              <ul>
                {group.tools.map((tool) => (
                  <li key={tool}>
                    <code>{tool}</code>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="tile pg-card">
          <p className="mr-stub" data-blok-testid="compatibility-stub-note">
            <Typo>{t('migration.supportedVersionsStubNote')}</Typo>
          </p>
        </div>
      </section>
    </>
  );
};
