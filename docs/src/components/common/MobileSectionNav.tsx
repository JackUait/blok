import { useState, useRef, useEffect } from 'react';
import { Link } from './Link';
import { useI18n } from '../../contexts/I18nContext';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';
import type { SidebarSection } from '../common/Sidebar';
import { DropChevron } from '../api/OnThisPage';

interface MobileSectionNavProps {
  sections: SidebarSection[];
  activeSection: string;
  /**
   * Maps a section id to the route that serves it. When given, items render as
   * router links; otherwise they are in-page anchors that scroll to the id.
   * Either way they are real `<a href>`, which is the only form a crawler
   * follows — below `lg` this dropdown is the sole docs navigation on screen.
   */
  buildHref?: (id: string) => string;
}

export const MobileSectionNav: React.FC<MobileSectionNavProps> = ({
  sections,
  activeSection,
  buildHref,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const { t } = useI18n();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  // Find current section label
  const currentLabel = sections
    .flatMap((s) => s.links)
    .find((link) => link.id === activeSection)?.label ?? t('common.selectSection');
    
  // Find current section title
  const currentSectionTitle = sections.find((s) =>
    s.links.some((link) => link.id === activeSection)
  )?.title;

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  // Close dropdown on escape key
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      return () => document.removeEventListener('keydown', handleEscape);
    }
  }, [isOpen]);

  const handleLinkClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string,
  ): void => {
    setIsOpen(false);
    // Jumping sections only changes the hash, which page-view tracking ignores.
    trackEvent(ANALYTICS_EVENTS.docsSectionJump, {
      section_id: sectionId,
      surface: 'mobile_nav',
    });
    if (buildHref) return;
    // Anchor mode: the browser's own hash jump is instant, so take it over and
    // scroll smoothly instead — the href stays as the crawlable address.
    const element = document.getElementById(sectionId);
    if (element) {
      event.preventDefault();
      window.history.pushState(null, '', `#${sectionId}`);
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div ref={containerRef} className="d-drop d-drop-nav" data-blok-testid="mobile-section-nav">
      <button
        className="d-drop-btn"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        type="button"
        data-blok-testid="mobile-section-nav-trigger"
      >
        <span>
          {currentSectionTitle && <small>{currentSectionTitle}</small>}
          <span>{currentLabel}</span>
        </span>
        <DropChevron />
      </button>

      {isOpen && (
        <div
          ref={dropdownRef}
          className="d-drop-list"
          role="listbox"
          data-blok-testid="mobile-section-nav-dropdown"
        >
          {sections.map((section) => (
            <div key={section.title}>
              <div className="d-drop-group">{section.title}</div>
              {section.links.map((link) => {
                const isActive = activeSection === link.id;
                const itemProps = {
                  className: isActive ? 'cur' : undefined,
                  onClick: (event: React.MouseEvent<HTMLAnchorElement>) =>
                    handleLinkClick(event, link.id),
                  role: 'option',
                  'aria-selected': isActive,
                  'data-blok-testid': `mobile-section-nav-item-${link.id}`,
                };
                return buildHref ? (
                  <Link key={link.id} to={buildHref(link.id)} {...itemProps}>
                    {link.label}
                  </Link>
                ) : (
                  <a key={link.id} href={`#${link.id}`} {...itemProps}>
                    {link.label}
                  </a>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
