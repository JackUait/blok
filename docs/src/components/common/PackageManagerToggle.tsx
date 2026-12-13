import { useState } from "react";
import { useI18n } from '../../contexts/I18nContext';
import { trackEvent, ANALYTICS_EVENTS } from "@/lib/analytics";

export type PackageManager = "yarn" | "npm" | "bun";

interface PackageManagerToggleProps {
  onChange?: (manager: PackageManager) => void;
}

const PACKAGE_MANAGERS: PackageManager[] = ["yarn", "npm", "bun"];

export const PackageManagerToggle: React.FC<PackageManagerToggleProps> = ({
  onChange,
}) => {
  const [selected, setSelected] = useState<PackageManager>("yarn");
  const { t } = useI18n();

  const handleClick = (manager: PackageManager) => {
    // Re-clicking the active segment changes nothing, so it is not a selection.
    if (manager !== selected) {
      trackEvent(ANALYTICS_EVENTS.selectPackageManager, { manager });
    }
    setSelected(manager);
    onChange?.(manager);
  };

  return (
    <div className="d-pm" data-package-manager-toggle>
      {PACKAGE_MANAGERS.map((manager) => {
        const isActive = selected === manager;
        return (
          <button
            key={manager}
            type="button"
            className={isActive ? "on" : undefined}
            onClick={() => handleClick(manager)}
            aria-pressed={isActive}
            aria-label={`${t('packageManagerToggle.switchAriaPrefix')} ${manager}`}
          >
            {manager}
          </button>
        );
      })}
    </div>
  );
};

/**
 * Returns the install command for a given package and manager
 */
export const getInstallCommand = (
  packageName: string,
  manager: PackageManager,
): string => {
  switch (manager) {
    case "yarn":
      return `yarn add ${packageName}`;
    case "npm":
      return `npm install ${packageName}`;
    case "bun":
      return `bun add ${packageName}`;
    default:
      return `npm install ${packageName}`;
  }
};
