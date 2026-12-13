import { MoonIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTheme } from "@/hooks/useTheme";
import { useI18n } from "../../contexts/I18nContext";
import { trackEvent, ANALYTICS_EVENTS } from "@/lib/analytics";

/**
 * Theme toggle button that cycles between light and dark modes.
 * Displays appropriate icon based on current theme.
 */
export const ThemeToggle: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();

  // The server cannot know the theme, so the first render names the light one.
  // The icon needs no such wait: CSS picks it from the attribute on <html>.
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const label = mounted && theme === "dark" ? t("theme.dark") : t("theme.light");

  const handleClick = () => {
    // Report the theme the reader is moving TO — that is the choice being made.
    // `source` separates this from the demo settings panel, which can change the
    // site theme too; without it the totals silently merge two different flows.
    trackEvent(ANALYTICS_EVENTS.toggleTheme, {
      theme: theme === "dark" ? "light" : "dark",
      source: "nav",
    });
    toggleTheme();
  };

  const swap = "animate-in fade-in zoom-in-95 spin-in-45 fill-mode-both duration-300 ease-out motion-reduce:animate-none";

  return (
    <button
      type="button"
      onClick={handleClick}
      className="s-tool"
      aria-label={`${t("theme.toggleAriaPrefix")} ${label}`}
      title={label}
    >
      <MoonIcon className={`s-moon ${swap}`} size={19} strokeWidth={1.9} aria-hidden="true" />
      <svg className={`s-sun ${swap}`} viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <circle cx="10" cy="10" r="3.4" />
        <path d="M10 2.5v1.6M10 15.9v1.6M2.5 10h1.6M15.9 10h1.6M4.7 4.7l1.1 1.1M14.2 14.2l1.1 1.1M4.7 15.3l1.1-1.1M14.2 5.8l1.1-1.1" />
      </svg>
    </button>
  );
};
