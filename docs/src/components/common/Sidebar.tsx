import { useRef, useEffect, useLayoutEffect, useState, useCallback, type ReactNode } from 'react';
import { Link } from './Link';
import { useI18n } from '../../contexts/I18nContext';
import { cn } from '@/lib/utils';

export interface SidebarLink {
  id: string;
  label: string;
}

export interface SidebarSection {
  title: string;
  links: SidebarLink[];
  /** Not drawn by the sidebar. Search uses it for its own groups. */
  icon?: ReactNode;
  iconAnimation?: string;
}

export type SidebarVariant = 'api' | 'tools';

interface SidebarProps {
  sections: SidebarSection[];
  activeSection: string;
  variant: SidebarVariant;
  linkMode?: 'anchor' | 'route';
  buildHref?: (id: string) => string;
  /** Optional content pinned above the navigation, inside the sidebar column. */
  header?: ReactNode;
}

export const Sidebar: React.FC<SidebarProps> = ({
  sections,
  activeSection,
  variant,
  linkMode = 'anchor',
  buildHref,
  header,
}) => {
  const { t } = useI18n();
  const navRef = useRef<HTMLElement>(null);

  // Fade the scroll container's content toward the page background at whichever
  // edge has more menu off-screen — a small "haze" that signals scrollability.
  const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false });

  const updateScrollEdges = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    const top = el.scrollTop > 1;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setScrollEdges((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
    );
  }, []);

  // Collapsible groups. Collapsed by default, except the group that holds the
  // current page so the user's location stays visible.
  const activeTitle = sections.find((s) => s.links.some((l) => l.id === activeSection))?.title;
  const [openGroups, setOpenGroups] = useState<Set<string>>(
    () => new Set(activeTitle ? [activeTitle] : []),
  );

  // Landing on a module (via nav, search, or prev/next) opens its group; groups
  // the user already opened stay open.
  useEffect(() => {
    if (!activeTitle) return;
    setOpenGroups((prev) => (prev.has(activeTitle) ? prev : new Set(prev).add(activeTitle)));
  }, [activeTitle]);

  const toggleGroup = useCallback((title: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  }, []);

  // Keep the scroll haze in sync after layout and on group open/close (which
  // shifts content height) and on resize.
  useLayoutEffect(() => {
    updateScrollEdges();
  }, [updateScrollEdges, sections, openGroups, header]);

  useEffect(() => {
    window.addEventListener('resize', updateScrollEdges);
    return () => window.removeEventListener('resize', updateScrollEdges);
  }, [updateScrollEdges]);

  // Fade the scroll container's content toward the page background at
  // whichever edge has more menu off-screen — a "haze" that signals
  // scrollability instead of a hard cut. A content mask (not an extra
  // overlay element) so it can't add DOM nodes that mess with this
  // component's CSS Grid column sizing — an earlier sticky-positioned
  // overlay attempt shrank the grid row's intrinsic height by ~1 line,
  // producing a phantom scrollbar with dead space below the last link. The
  // fade distance has to be generous (not the ~1.75rem you'd guess): against
  // solid text, a mask-image needs real distance before it's perceptible —
  // under ~4rem it doesn't visibly soften the boundary at all.
  const fade = '5rem';
  const hazeMask = `linear-gradient(to bottom, ${
    scrollEdges.top ? 'transparent' : '#000'
  } 0, #000 ${fade}, #000 calc(100% - ${fade}), ${
    scrollEdges.bottom ? 'transparent' : '#000'
  } 100%)`;

  const linkClass = (id: string) => (activeSection === id ? 'cur' : undefined);

  return (
    <aside className="d-side" data-blok-testid={`${variant}-sidebar`}>
      {header && (
        <div className="d-side-head" data-blok-testid={`${variant}-sidebar-header`}>
          {header}
        </div>
      )}
      <nav
        ref={navRef}
        onScroll={updateScrollEdges}
        className="d-side-scroll"
        style={{ maskImage: hazeMask, WebkitMaskImage: hazeMask }}
        aria-label={t('common.docsSections')}
        data-blok-testid={`${variant}-sidebar-nav`}
        data-blok-haze-top={scrollEdges.top}
        data-blok-haze-bottom={scrollEdges.bottom}
      >
        {sections.map((section, idx) => {
          const isOpen = openGroups.has(section.title);
          const regionId = `${variant}-sidebar-group-${idx}`;
          return (
            <div key={section.title} data-blok-testid={`${variant}-sidebar-section`}>
              <button
                type="button"
                onClick={() => toggleGroup(section.title)}
                aria-expanded={isOpen}
                aria-controls={regionId}
                className={cn('d-group', isOpen && 'open')}
                data-blok-testid={`${variant}-sidebar-section-toggle-${idx}`}
              >
                {section.title}
                <svg
                  viewBox="0 0 20 20"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={isOpen ? 'm6 8 4 4 4-4' : 'm8 6 4 4-4 4'} />
                </svg>
              </button>
              <div id={regionId} hidden={!isOpen} className="d-items">
                {section.links.map((link) =>
                  linkMode === 'route' && buildHref ? (
                    <Link
                      key={link.id}
                      to={buildHref(link.id)}
                      className={linkClass(link.id)}
                      aria-current={activeSection === link.id ? 'page' : undefined}
                      data-blok-testid={`${variant}-sidebar-link-${link.id}`}
                    >
                      {link.label}
                    </Link>
                  ) : (
                    <a
                      key={link.id}
                      href={`#${link.id}`}
                      className={linkClass(link.id)}
                      aria-current={activeSection === link.id ? 'page' : undefined}
                      data-blok-testid={`${variant}-sidebar-link-${link.id}`}
                    >
                      {link.label}
                    </a>
                  )
                )}
              </div>
            </div>
          );
        })}
      </nav>
    </aside>
  );
};
