import { useI18n } from "../../contexts/I18nContext";
import { Link } from "../common/Link";
import { BlokLogo } from "../../brand/BlokLogo";

const REPO = "https://github.com/JackUait/blok";

export const Footer: React.FC = () => {
  const { t } = useI18n();
  const external = { target: "_blank", rel: "noopener noreferrer" };

  return (
    <footer className="s-wrap s-foot">
      <div className="tile t-foot">
        <div data-blok-testid="footer-brand">
          <Link to="/" className="t-foot-logo">
            <BlokLogo size={30} />
          </Link>
        </div>

        <div>
          <b>{t("footer.docColumnTitle")}</b>
          <Link to="/docs/quick-start">{t("footer.quickStart")}</Link>
          <Link to="/docs">{t("footer.apiReference")}</Link>
          <Link to="/migration">{t("footer.migrationGuide")}</Link>
        </div>
        <div>
          <b>{t("footer.resourcesColumnTitle")}</b>
          <a href={REPO} {...external} data-blok-testid="github-link">
            {t("footer.github")}
          </a>
          <a href="https://www.npmjs.com/package/@bloklabs/core" {...external}>
            {t("footer.npm")}
          </a>
          <Link to="/demo">{t("footer.liveDemo")}</Link>
        </div>
        <div>
          <b>{t("footer.communityColumnTitle")}</b>
          <a href={`${REPO}/issues`} {...external}>
            {t("footer.issues")}
          </a>
          <a href={`${REPO}/discussions`} {...external}>
            {t("footer.discussions")}
          </a>
          <a href={`${REPO}/blob/main/CONTRIBUTING.md`} {...external}>
            {t("footer.contributing")}
          </a>
        </div>

        <div className="end" data-blok-testid="footer-bottom">
          <span data-blok-testid="footer-copyright">
            {t("footer.copyrightYear")}{" "}
            <a href="https://t.me/jackuait" {...external} data-blok-testid="author-link">
              {t("footer.author")}
            </a>
            {" · "}
            {t("footer.licensedUnder")}{" "}
            <a href="https://www.apache.org/licenses/LICENSE-2.0" {...external} data-blok-testid="license-link">
              Apache 2.0
            </a>
          </span>
          <p className="legal">{t("footer.legal")}</p>
        </div>
      </div>
    </footer>
  );
};
