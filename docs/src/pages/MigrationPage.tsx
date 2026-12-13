import { Nav } from "../components/layout/Nav";
import { PageMain } from "../components/layout/PageMain";
import { Footer } from "../components/layout/Footer";
import { MigrationHero } from "../components/migration/MigrationHero";
import { MigrationWalls } from "../components/migration/MigrationWalls";
import { MigrationObjections } from "../components/migration/MigrationObjections";
import { MigrationMove } from "../components/migration/MigrationMove";
import { NAV_LINKS } from "../utils/constants";

/** The Editor.js → Blok persuasion page: hero → walls → objections → move. */
export const MigrationContent: React.FC = () => (
  <div className="s-wrap">
    <div className="bento">
      <MigrationHero />
      <MigrationWalls />
      <MigrationObjections />
      <MigrationMove />
    </div>
  </div>
);

export const MigrationPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <MigrationContent />
    </PageMain>
    <Footer />
  </>
);
