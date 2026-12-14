import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useLocation } from "react-router";
import { Link } from "../common/Link";
import { BlokLogo } from "../../brand/BlokLogo";
import { Search } from "../common/Search";
import { ThemeToggle } from "../common/ThemeToggle";
import { GitHubLink } from "../common/GitHubLink";
import { VersionPicker } from "../../versioning/VersionPicker";
import { VersionBanner } from "../../versioning/VersionBanner";
import { MAIN_CONTENT_ID } from "./PageMain";
import { useBarFollows } from "./useBarFollows";
import { useI18n } from "../../contexts/I18nContext";
import { splitLocalePath } from "../../seo/locales";
import type { NavLink } from "@/types/navigation";
import { cn } from "@/lib/utils";
import { trackEvent, ANALYTICS_EVENTS } from "@/lib/analytics";

interface NavProps {
  links: NavLink[];
}

export const Nav: React.FC<NavProps> = ({ links }) => {
  const location = useLocation();
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFloats, setSearchFloats] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const barHidden = useBarFollows(barRef, menuOpen || searchOpen);

  // NAV_LINKS carry unprefixed addresses, so compare against the locale-stripped path.
  const linksWithActive = useMemo(() => {
    const path = splitLocalePath(location.pathname).path;

    return links.map((link) => {
      if (link.external) return link;
      const linkPath = link.href.replace(/\/#.*$/, "");
      const isActive = path === linkPath || path.startsWith(`${linkPath}/`);
      return { ...link, active: isActive };
    });
  }, [links, location.pathname]);

  // Close menu on route change
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Close menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;

    const handlePointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };

    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  // Opened with the field off screen, the panel is pinned to the screen instead.
  // A bar that slid away comes back for the search, so that one does not count.
  const openSearch = useCallback(() => {
    const field = searchTriggerRef.current;
    setSearchFloats(!barHidden && field !== null && field.getBoundingClientRect().bottom <= 0);
    setSearchOpen(true);
  }, [barHidden]);

  // Handle Cmd/Ctrl + K to open search. Closing is the panel's own job.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        if (!searchOpen) openSearch();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [searchOpen, openSearch]);

  const renderLink = (link: NavLink, inMenu: boolean) => {
    const label = link.i18nKey ? t(link.i18nKey) : link.label;
    const role = inMenu ? "menuitem" : undefined;

    if (link.external) {
      return (
        <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" role={role}>
          {label}
        </a>
      );
    }

    return (
      <Link
        key={link.href}
        to={link.href}
        role={role}
        className={cn(link.active && "active")}
        aria-current={link.active ? "page" : undefined}
        onClick={() => {
          // External links are covered by the global outbound tracker; only
          // internal destinations are reported here. The untranslated label
          // keeps the GA dimension stable across locales.
          trackEvent(ANALYTICS_EVENTS.navLinkClick, {
            label: link.label,
            to: link.href,
          });
          setMenuOpen(false);
        }}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      {/* Keyboard-only escape hatch past the many nav/sidebar links to the
          actual page content. Hidden until it receives focus (first Tab
          stop), then pops into view. */}
      <a
        href={`#${MAIN_CONTENT_ID}`}
        // Focus explicitly: jsdom never focuses a fragment target, so the
        // skip-link test can only check this handler.
        onClick={() => document.getElementById(MAIN_CONTENT_ID)?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-[12px] focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {t("common.skipToContent")}
      </a>
      <div ref={barRef} className="s-wrap s-top" data-blok-testid="top-bar" data-hidden={barHidden ? "" : undefined}>
        <VersionBanner />
        <nav className="s-nav" data-nav data-blok-testid="nav">
          <Link
            to="/"
            className="nav-brand flex shrink-0 items-center"
          >
            <BlokLogo size={30} />
          </Link>

          <div className="s-links">{linksWithActive.map((link) => renderLink(link, false))}</div>
          <span className="s-gap" />

          <div className="s-search-slot" data-float={searchOpen && searchFloats ? "" : undefined}>
            <button
              ref={searchTriggerRef}
              type="button"
              className={cn("s-search", searchOpen && "is-open")}
              onClick={openSearch}
              aria-label={t("nav.searchAriaLabel")}
              aria-expanded={searchOpen}
            >
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <circle cx="9" cy="9" r="5.5" />
                <path d="m13.2 13.2 3.6 3.6" />
              </svg>
              <span className="s-search-text">{t("search.placeholder")}</span>
              <kbd>⌘K</kbd>
            </button>

            <Search
              open={searchOpen}
              onClose={() => setSearchOpen(false)}
              tinted={searchFloats}
              triggerRef={searchTriggerRef}
            />
          </div>

          <div className="s-tools">
            <VersionPicker />
            <GitHubLink />
            <ThemeToggle />

            {/* Only below 1024px, where the links do not fit in the bar. */}
            <div className="s-burger" ref={menuRef}>
              <button
                type="button"
                className="s-tool"
                aria-label={t("nav.toggleMenu")}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                data-nav-toggle
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
                </svg>
              </button>

              {menuOpen && (
                <div className="s-menu" role="menu" aria-label={t("nav.toggleMenu")}>
                  {linksWithActive.map((link) => renderLink(link, true))}
                </div>
              )}
            </div>
          </div>
        </nav>
      </div>
    </>
  );
};
