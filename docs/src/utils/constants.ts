import type { NavLink } from '@/types/navigation';
import rootPkg from '../../../package.json';

/**
 * The published @bloklabs/core version, derived from the root package.json so
 * doc snippets (CDN pins, save() output examples) can't silently drift stale.
 */
export const BLOK_VERSION: string = rootPkg.version;

// Unified navigation links used across all pages
// Active state is determined by current path, not by this config
export const NAV_LINKS: NavLink[] = [
  { href: '/docs', label: 'Docs', i18nKey: 'nav.docs' },
  { href: '/presets', label: 'Presets', i18nKey: 'nav.presets' },
  { href: '/server', label: 'Server', i18nKey: 'nav.server' },
  { href: '/demo', label: 'Editor', i18nKey: 'nav.demo' },
  { href: '/migration', label: 'Migration', i18nKey: 'nav.migration' },
  { href: '/changelog', label: 'Changelog', i18nKey: 'nav.changelog' },
];
