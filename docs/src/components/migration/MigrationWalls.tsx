import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";
import { MIGRATION_WALLS, type MigrationWall } from "./migration-data";

/** One hue per wall. Sky is the hero's. */
const WALL_HUE: Record<MigrationWall["id"], string> = {
  flat: "honey",
  plugins: "berry",
  engine: "fern",
  framework: "tang",
};

/** The gains section: each Editor.js ceiling paired with how Blok clears it.
 *  No eyebrow/kicker — the heading stands alone (repo copy rule). */
export const MigrationWalls: React.FC = () => {
  const { t } = useI18n();
  return (
    <>
      {/* The heading is the anchor: the first wall then lands in view under it. */}
      <div id="walls" className="b-sec wide mr-sec">
        <h2><Typo>{t("migration.wallsHeading")}</Typo></h2>
      </div>

      {MIGRATION_WALLS.map((wall) => (
        <div key={wall.id} className="mg-wall" data-blok-testid={`wall-${wall.id}`}>
          <div className="tile mg-was">
            <span className="mg-tag">{t("migration.wallOldLabel")}</span>
            <h3><Typo>{t(wall.oldTitleKey)}</Typo></h3>
            <p><Typo>{t(wall.oldDescKey)}</Typo></p>
          </div>
          <div className="tile wash mg-now" data-hue={WALL_HUE[wall.id]}>
            <span className="mg-tag">{t("migration.wallNewLabel")}</span>
            <h3><Typo>{t(wall.newTitleKey)}</Typo></h3>
            <p><Typo>{t(wall.newDescKey)}</Typo></p>
          </div>
        </div>
      ))}
    </>
  );
};
