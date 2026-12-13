import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { Prose } from "../common/Prose";


// Part names are pinned by api-data.embed-safety.test.ts.
const SECTIONS = ["whatBlokDoes", "frameSrc", "ownPages", "popups", "permissions", "uploads", "frameCheck", "measured"] as const;

export const EmbedSafetyContent: React.FC = () => {
  const { t } = useI18n();

  return (
    <div>
      {SECTIONS.map((section) => (
        <div key={section} className="d-sec">
          <h2>
            <Typo>{t(`api.embedSafety.${section}.title`)}</Typo>
          </h2>
          <Prose text={t(`api.embedSafety.${section}.body`)} className="d-prose" />
        </div>
      ))}
    </div>
  );
};
