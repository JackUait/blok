import { useMemo } from "react";
import { CopyKey } from "../common/CopyKey";
import { CODEMOD_APPLY_COMMAND, CODEMOD_DRY_RUN_COMMAND } from "./migration-data";
import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";

/**
 * The codemod as a terminal session: preview first, then apply — sequential,
 * the way the real workflow runs — followed by the CLI options and the
 * drop-in EditorJS alias note.
 */
export const CodemodCard: React.FC = () => {
  const { t } = useI18n();

  const codemodOptions = useMemo(() => [
    { flag: "--dry-run", description: t('migration.codemodDryRunDescription') },
    { flag: "--verbose", description: t('migration.codemodVerboseDescription') },
    { flag: "--use-library-i18n", description: t('migration.codemodI18nDescription') },
  ], [t]);

  const sessionSteps = useMemo(() => [
    {
      id: "dry-run",
      label: t('migration.codemodStepDryRun'),
      hint: t('migration.codemodPreviewLabel'),
      command: CODEMOD_DRY_RUN_COMMAND,
    },
    {
      id: "apply",
      label: t('migration.codemodStepApply'),
      hint: t('migration.codemodApplyLabel'),
      command: CODEMOD_APPLY_COMMAND,
    },
  ], [t]);

  return (
    <div className="mr-sec" data-blok-testid="codemod-card">
      {/* One terminal block, two prompts — not two stacked blocks. */}
      <div className="tile cw mr-term mg-steps" data-blok-testid="codemod-session">
        {sessionSteps.map((step, index) => (
          <div key={step.id} className="mg-step" data-blok-testid={`codemod-step-${step.id}`}>
            <i className="pg-chip">{index + 1}</i>
            <div>
              <small><b>{step.label}</b><Typo>{step.hint}</Typo></small>
              <span className="in-cmd"><span className="p">$</span> <span>{step.command}</span></span>
            </div>
            <CopyKey text={step.command} />
          </div>
        ))}
      </div>

      <div className="tile mr-rows" data-blok-testid="codemod-options">
        <h3>{t('migration.codemodOptionsTitle')}</h3>
        <dl>
          {codemodOptions.map((option) => (
            <div key={option.flag}>
              <dt>{option.flag}</dt>
              <dd><Typo>{option.description}</Typo></dd>
            </div>
          ))}
        </dl>
      </div>

      <aside className="tile pg-card" data-blok-testid="alias-note">
        <h3><Typo>{t('migration.aliasNoteTitle')}</Typo></h3>
        <p><Typo>{t('migration.aliasNoteDescription')}</Typo></p>
        <code className="pg-code">{t('migration.aliasNoteCode')}</code>
      </aside>
    </div>
  );
};
