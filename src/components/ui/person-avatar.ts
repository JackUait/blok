import { createLazyImage } from '../utils/near-viewport';
import { safeImageSrc } from '../utils/sanitize-url';

/** Notion's avatar sizes: 18 on a to-do, 20 in a menu row, 56 on the profile card. */
export type PersonAvatarSize = 18 | 20 | 56;

const BOX_CLASSES: Record<PersonAvatarSize, string> = {
  18: 'size-[18px]',
  20: 'size-5',
  56: 'size-14',
};

const LETTER_CLASSES: Record<PersonAvatarSize, string> = {
  18: 'text-[10px] leading-[18px]',
  20: 'text-[11px] leading-5',
  56: 'text-[24.5px] leading-[56px]',
};

/**
 * A round avatar: the photo, or the first letter on the surface with a thin
 * ring, as Notion draws a person without a photo.
 * @param person - the name, and the photo if any
 * @param size - the box in px
 * @param options - how the photo loads
 * @param options.lazy - for a person in the document, who may be far below the screen
 */
export const personAvatar = (person: { name: string; avatarUrl?: string }, size: PersonAvatarSize, { lazy = false }: { lazy?: boolean } = {}): HTMLElement => {
  const src = person.avatarUrl === undefined ? null : safeImageSrc(person.avatarUrl);
  const box = `${BOX_CLASSES[size]} flex-none rounded-full`;

  if (src !== null) {
    const img = lazy ? createLazyImage(src) : document.createElement('img');

    if (!lazy) img.src = src;
    img.alt = '';
    img.className = `${box} object-cover bg-popover-fill`;
    img.setAttribute('data-blok-person-avatar', '');

    return img;
  }
  const letter = document.createElement('span');

  // Drawn by CSS from the attribute, so the row's text stays the name alone.
  letter.className = `${box} flex items-center justify-center bg-popover-fill text-(--blok-icon-soft) outline outline-1 -outline-offset-1 outline-(--blok-line-soft-overlay) before:content-[attr(data-blok-person-initial)] ${LETTER_CLASSES[size]}`;
  letter.setAttribute('data-blok-person-initial', Array.from(person.name.trim())[0]?.toUpperCase() ?? '');
  letter.setAttribute('aria-hidden', 'true');

  return letter;
};
