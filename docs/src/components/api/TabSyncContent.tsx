import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { Prose } from "../common/Prose";


export const TabSyncContent: React.FC = () => {
  const { t } = useI18n();

  const sections = ["whatItDoes", "documentId", "whatSyncs", "saving", "toggles", "limits"] as const;

  return (
    <div>
      {sections.map((section) => (
        <div key={section} className="d-sec">
          <h2>
            <Typo>{t(`api.tabSync.${section}.title`)}</Typo>
          </h2>
          <Prose text={t(`api.tabSync.${section}.body`)} className="d-prose" />
        </div>
      ))}
    </div>
  );
};
