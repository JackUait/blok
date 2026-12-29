import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";
import { MigrationHeroVisual } from "./MigrationHeroVisual";

/** "Outgrown Editor.js?" hero. No eyebrow and no lede: the h1 leads. */
export const MigrationHero: React.FC = () => {
  const { t } = useI18n();
  return (
    <>
      <section className="mg-hero">
        <h1>
          {t("migration.persuadeHeroPre")}{" "}
          {t("migration.persuadeHeroBrand")}
          {t("migration.persuadeHeroSuffix")}
        </h1>
        <div className="cta" data-blok-testid="hero-ctas">
          <a href="#walls" className="btn btn-main"><Typo>{t("migration.persuadeHeroCtaWalls")}</Typo></a>
          <a href="#move" className="btn btn-line"><Typo>{t("migration.persuadeHeroCtaMigrate")}</Typo></a>
        </div>
      </section>
      <div className="tile wash mg-show" data-hue="sky">
        <MigrationHeroVisual />
      </div>
    </>
  );
};
