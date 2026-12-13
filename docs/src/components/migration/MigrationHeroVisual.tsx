import { useI18n } from "../../contexts/I18nContext";

/** A static mock of a Blok page showing what Editor.js structurally can't do:
 *  a nested toggle, a two-column block, and a database row. */
export const MigrationHeroVisual: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="mg-page" data-blok-testid="migration-hero-visual" aria-hidden>
      <div>
        <b>{t("migration.heroVisualPageTitle")}</b>{" "}
        <small>· {t("migration.heroVisualPageTag")}</small>
      </div>
      <div>{t("migration.heroVisualLine")}</div>
      <div className="mg-page-in">
        <div>▸ {t("migration.heroVisualToggle")}</div>
        <div className="mg-page-cols">
          <span>{t("migration.heroVisualColA")}</span>
          <span>{t("migration.heroVisualColB")}</span>
        </div>
      </div>
      <div className="mg-page-db">{t("migration.heroVisualDatabase")}</div>
    </div>
  );
};
