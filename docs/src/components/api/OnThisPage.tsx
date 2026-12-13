import { useEffect, useRef, useState } from 'react';
import { Typo } from '../common/Typo';
import { useI18n } from '../../contexts/I18nContext';
import type { ApiSection } from './api-data';
import { generateMethodId, generatePropertyId, generateOptionId } from './api-anchors';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';

/** Hash-only jumps are invisible to page-view tracking, so record them here. */
const trackSectionJump = (sectionId: string, surface: 'rail' | 'dropdown'): void => {
  trackEvent(ANALYTICS_EVENTS.docsSectionJump, { section_id: sectionId, surface });
};

export interface OnThisPageItem {
  id: string;
  label: string;
}

/** The quick start has steps, not methods. Each step heading carries its id. */
export const QUICK_START_STEPS = ['install', 'configure', 'save'] as const;

export const quickStartStepId = (step: (typeof QUICK_START_STEPS)[number]): string => `quick-start-${step}`;

export const getOnThisPageItems = (section: ApiSection): OnThisPageItem[] => {
  const items: OnThisPageItem[] = [];
  section.methods?.forEach((m) => items.push({ id: generateMethodId(section.id, m.name), label: m.name }));
  section.properties?.forEach((p) => items.push({ id: generatePropertyId(section.id, p.name), label: p.name }));
  section.table?.forEach((r) => items.push({ id: generateOptionId(section.id, r.option), label: r.option }));
  return items;
};

/** Scroll-spy state shared by both the persistent sidebar list (xl+) and the
    compact dropdown fallback (lg). */
const useOnThisPage = (section: ApiSection) => {
  const { t } = useI18n();
  const items =
    section.customType === 'quick-start'
      ? QUICK_START_STEPS.map((step) => ({
          id: quickStartStepId(step),
          label: t(`api.quickStartSteps.${step}.title`),
        }))
      : getOnThisPageItems(section);
  const [activeId, setActiveId] = useState<string>(items[0]?.id ?? '');

  useEffect(() => {
    if (items.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length > 0) setActiveId(visible[0].target.id);
      },
      { rootMargin: '0px 0px -66% 0px', threshold: 0 },
    );
    items.forEach((it) => {
      const el = document.getElementById(it.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
    // re-observe when the module (and thus its items) changes
  }, [section.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return { items, activeId };
};

export const OnThisPage: React.FC<{ section: ApiSection }> = ({ section }) => {
  const { t } = useI18n();
  const { items, activeId } = useOnThisPage(section);

  if (items.length === 0) return null;

  return (
    <nav className="d-toc" aria-label={t('api.onThisPage')} data-blok-testid="on-this-page">
      <b><Typo>{t('api.onThisPage')}</Typo></b>
      {items.map((it) => (
        <a
          key={it.id}
          href={`#${it.id}`}
          onClick={() => trackSectionJump(it.id, 'rail')}
          className={activeId === it.id ? 'cur' : undefined}
        >
          {it.label}
        </a>
      ))}
    </nav>
  );
};

/**
 * "On this page" for a page built of sections with no scroll tracking: the
 * presets and the server pages. Same block, no current item.
 */
export const PageToc: React.FC<{ items: OnThisPageItem[] }> = ({ items }) => {
  const { t } = useI18n();

  return (
    <nav className="d-toc" aria-label={t('api.onThisPage')} data-blok-testid="page-toc">
      <b><Typo>{t('api.onThisPage')}</Typo></b>
      {items.map((it) => (
        <a key={it.id} href={`#${it.id}`}>
          <Typo>{it.label}</Typo>
        </a>
      ))}
    </nav>
  );
};

/**
 * The drop-down that stands in for the "On this page" block when the screen
 * has no column for it. CSS shows it (`.d-drop-toc`). Same parts as MobileSectionNav.
 */
export const OnThisPageDropdown: React.FC<{ section: ApiSection }> = ({ section }) => {
  const { t } = useI18n();
  const { items, activeId } = useOnThisPage(section);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen]);

  if (items.length === 0) return null;

  const activeLabel = items.find((it) => it.id === activeId)?.label ?? items[0]?.label;

  return (
    <div ref={containerRef} className="d-drop d-drop-toc" data-blok-testid="on-this-page-dropdown">
      <button
        type="button"
        className="d-drop-btn"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        data-blok-testid="on-this-page-dropdown-trigger"
      >
        <span>
          <small><Typo>{t('api.onThisPage')}</Typo></small>
          <span>{activeLabel}</span>
        </span>
        <DropChevron />
      </button>

      {isOpen && (
        <div
          className="d-drop-list"
          role="listbox"
          aria-label={t('api.onThisPage')}
          data-blok-testid="on-this-page-dropdown-list"
        >
          {items.map((it) => (
            <a
              key={it.id}
              href={`#${it.id}`}
              role="option"
              aria-selected={it.id === activeId}
              onClick={() => {
                trackSectionJump(it.id, 'dropdown');
                setIsOpen(false);
              }}
              data-blok-testid={`on-this-page-dropdown-item-${it.id}`}
            >
              {it.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
};

/** The sidebar's chevron, for the drop-down triggers. */
export const DropChevron: React.FC = () => (
  <svg
    viewBox="0 0 20 20"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 8 4 4 4-4" />
  </svg>
);
