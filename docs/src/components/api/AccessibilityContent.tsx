import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { Prose } from "../common/Prose";

// Part names are pinned by api-data.accessibility.test.ts.
const SECTIONS = ["overview", "keyboard", "announcements", "roles", "focus", "motion", "translate", "customTools", "gaps", "testing"] as const;

export const AccessibilityContent: React.FC = () => {
  const { t } = useI18n();

  return (
    <div>
      {SECTIONS.map((section) => (
        <div key={section} className="d-sec">
          <h2>
            <Typo>{t(`api.accessibility.${section}.title`)}</Typo>
          </h2>
          <Prose text={t(`api.accessibility.${section}.body`)} className="d-prose" />
        </div>
      ))}
    </div>
  );
};
