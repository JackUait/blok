import { IconHelp20, IconHelp16 } from '../../components/icons';
import { safeHref } from '../../components/utils/sanitize-url';

/**
 * A host help URL as Notion's "Learn about…" link: (?) icon, label, new tab.
 * Null without a URL or for an unsafe one, so the caller shows nothing.
 * `small` is for a 16px icon slot.
 */
export const helpLink = (url: string | undefined, label: string, attribute: string, small = false): HTMLAnchorElement | null => {
  const href = url === undefined ? null : safeHref(url);

  if (href === null || href.trim() === '') {
    return null;
  }
  const link = document.createElement('a');
  const text = document.createElement('span');

  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute(attribute, '');
  link.innerHTML = small ? IconHelp16 : IconHelp20;
  text.textContent = label;
  link.appendChild(text);

  return link;
};
