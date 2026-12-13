import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { Prose } from "../common/Prose";


/**
 * The audit-optics threat-model disclosure for the dev override seam every
 * published `@bloklabs/core` entry ships with. Design:
 * docs/plans/2026-08-19-blok-version-override-extension-design.md (gitignored,
 * local to the blok repo).
 */
export const DevOverrideSeamContent: React.FC = () => {
  const { t } = useI18n();

  const sections = ["whatItIs", "whySafe", "optOut"] as const;

  return (
    <div>
      {sections.map((section) => (
        <div key={section} className="d-sec">
          <h2>
            <Typo>{t(`api.devOverrideSeam.${section}.title`)}</Typo>
          </h2>
          <Prose text={t(`api.devOverrideSeam.${section}.body`)} className="d-prose" />
        </div>
      ))}
    </div>
  );
};
