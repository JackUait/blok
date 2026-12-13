import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";
import { Prose } from "../common/Prose";
import { MIGRATION_OBJECTIONS } from "./migration-data";

const Check: React.FC = () => (
  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </svg>
);

/** "You keep almost all of your Editor.js code" — the switching-cost objection,
 *  answered before the reader asks. Checklist + the one-line alias swap. */
export const MigrationObjections: React.FC = () => {
  const { t } = useI18n();
  return (
    <>
      <div className="b-sec wide">
        <h2><Typo>{t("migration.objectionHeading")}</Typo></h2>
      </div>

      <div className="tile mg-keep">
        <ul>
          {MIGRATION_OBJECTIONS.map((key) => (
            <li key={key}>
              <i className="pg-chip"><Check /></i>
              <div><Prose text={t(key)} /></div>
            </li>
          ))}
        </ul>
      </div>

      <div className="tile cw mg-alias">
        <pre><code>{t("migration.aliasNoteCode")}</code></pre>
        <p><Typo>{t("migration.objectionAliasCaption")}</Typo></p>
      </div>
    </>
  );
};
