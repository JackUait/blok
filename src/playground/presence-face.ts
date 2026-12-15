/**
 * One face in the header's presence stack, built from a `collaboration:status`
 * row.
 *
 * This is HOST code: it reads the published participant shape and nothing
 * else, so it stays a working example of what a consumer can build. Blok ships
 * the data and no presence UI of its own outside the block gutter.
 *
 * The silhouette is a CSS image that src/styles/presence.css keys off
 * `data-blok-presence-glyph`, so writing the event's glyph name into that
 * attribute, and the colour into `--_blok-presence-color`, IS the whole
 * integration — the artwork is already on the page.
 */
import { onHover } from '../components/utils/tooltip';

import type { CollaborationParticipant } from '../../types/events/editor-events';

/** The attribute presence.css turns into a silhouette. */
const GLYPH_ATTR = 'data-blok-presence-glyph';

/** The colour presence.css washes a silhouette face with. */
const COLOR_PROPERTY = '--_blok-presence-color';

/** What an anonymous participant is called when no translator labelled them. */
const UNLABELLED = 'Anonymous';

/**
 * Draw one participant.
 * @param person - a row from `collaboration:status`
 * @param now - the clock the "last active" age is measured against
 */
export const buildPresenceFace = (
  person: CollaborationParticipant,
  now: number = Date.now()
): HTMLElement => {
  const face = document.createElement('span');
  const { name, color, glyph, label } = person.user;

  face.className = 'playground-presence-face';

  // A nameless participant wears the silhouette the editor picked for them.
  // A monogram here would be the initial of a name nobody published, which is
  // what drew a question mark on every anonymous face.
  if (glyph === null) {
    face.style.background = color;
    face.textContent = (Array.from(name)[0] ?? '').toUpperCase();
  } else {
    // No inline background: it would beat the wash presence.css paints.
    face.style.setProperty(COLOR_PROPERTY, color);
    face.setAttribute(GLYPH_ATTR, glyph);
  }

  const who = name === '' ? label ?? UNLABELLED : name;
  const caption = person.lastActiveAt === null
    ? who
    : `${who} · ${Math.round((now - person.lastActiveAt) / 1000)}s ago`;

  // Blok's own tooltip, never `title`: the browser draws that one itself, half
  // a second late and in the platform's styling, which is the wrong bubble on a
  // page wearing Blok's chrome. Assistive tech never hovers, so it reads the
  // label instead.
  face.setAttribute('aria-label', caption);
  onHover(face, caption);

  return face;
};
