import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";
import { MigrationHeroVisual } from "./MigrationHeroVisual";

/** "Outgrown Editor.js?" hero. No eyebrow and no lede: the h1 leads. */
export const MigrationHero: React.FC = () => {
  const { t } = useI18n();
  return (
    <>
      <section className="tile mg-hero">
        <h1>
          {t("migration.persuadeHeroPre")}{" "}
          <u className="ub">{t("migration.persuadeHeroBrand")}</u>
          {t("migration.persuadeHeroSuffix")}
        </h1>
        <div className="cta" data-blok-testid="hero-ctas">
          <a href="#walls" className="btn btn-ink"><Typo>{t("migration.persuadeHeroCtaWalls")}</Typo></a>
          <a href="#move" className="btn btn-line"><Typo>{t("migration.persuadeHeroCtaMigrate")}</Typo></a>
        </div>
      </section>
      <div className="tile mg-show" data-toy="blue">
        <MigrationHeroVisual />
      </div>
    </>
  );
};
