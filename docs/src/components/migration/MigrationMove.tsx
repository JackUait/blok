import { Link } from "../common/Link";
import { CopyKey } from "../common/CopyKey";
import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";
import { MIGRATION_MOVE_STEPS, CODEMOD_DRY_RUN_COMMAND } from "./migration-data";

/** The calm close: one command, three steps, and a link to the full reference. */
export const MigrationMove: React.FC = () => {
  const { t } = useI18n();
  return (
    <>
      <div id="move" className="b-sec wide mr-sec">
        <h2><Typo>{t("migration.moveHeading")}</Typo></h2>
      </div>

      <div className="tile t-inst mg-run">
        <span className="in-cmd">
          <span className="p">$</span> <span>{CODEMOD_DRY_RUN_COMMAND}</span>
        </span>
        <CopyKey text={CODEMOD_DRY_RUN_COMMAND} />
      </div>

      {MIGRATION_MOVE_STEPS.map((key, i) => (
        <div key={key} className="tile mg-stepb">
          <i className="pg-chip">{i + 1}</i>
          <span><Typo>{t(key)}</Typo></span>
        </div>
      ))}

      <Link to="/migration/reference" className="tile pg-go" data-toy="blue">
        <span><Typo>{t("migration.moveReferenceLink")}</Typo></span>
        <svg viewBox="0 0 40 24" width="40" height="24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 12h33M27 4l9 8-9 8" />
        </svg>
      </Link>
    </>
  );
};
