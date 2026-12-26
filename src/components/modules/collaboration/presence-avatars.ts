import { DATA_ATTR } from '../../constants/data-attributes';
import { loadSheet } from '../../utils/lazy-styles';
import { oncePerFrame } from '../../utils/once-per-frame';
import { onHover } from '../../utils/tooltip';

import { measureLine } from './caret-position';
import { createFarHolders, isInReach } from './far-holders';
import { PRESENCE_COLOR_PROPERTY, initialsOf } from './presence';

/** The identity half of a peer, as both avatar shapes draw it. */
export interface AvatarIdentity {
  /** Already trimmed and length-capped. The empty string means anonymous. */
  name: string;
  /** Already through the hex gate. */
  color: string;
  /**
   * The silhouette a peer who published no name of their own wears, or null
   * for a peer whose name draws a monogram. One of ANONYMOUS_GLYPHS, so it is
   * this client's own value and never a peer's.
   */
  glyph?: string | null;
  /** An agent, not a person: the face is drawn as a rounded square. */
  isAgent?: boolean;
  /** The name the initials come from, when the label says more ("Claude for Ann" → "C"). */
  monogramName?: string;
}

/** What the avatar layer needs to know about a peer, after sanitization. */
export interface AvatarPeer extends AvatarIdentity {
  clientId: number;
  /** The block they are working in, or null when they named none. */
  blockId: string | null;
}

export interface AvatarLayerOptions {
  /** The holder of a block, or null when the id names nothing here. */
  resolveHolder: (blockId: string) => HTMLElement | null;
  /** That block's editable elements; only the first is measured. */
  resolveInputs?: (blockId: string) => HTMLElement[];
  /** How many faces one block shows before it starts counting (default 3). */
  maxFaces?: number;
  /** A block with undrawn faces came near the screen. Draws them when omitted. */
  onNear?: () => void;
}

export interface AvatarLayer {
  /**
   * Park these peers' faces beside their blocks and take everyone else's down.
   * @param peers - sanitized peers, this client's own already filtered out
   */
  render(peers: AvatarPeer[]): void;
  /**
   * The reading half of `render`: measures, and returns the writing half. Lets
   * a caller with several layers read everything before it writes anything.
   * @param peers - as in `render`; the last ones when omitted
   */
  measure(peers?: AvatarPeer[]): () => void;
  /** Undo everything this layer wrote. */
  clear(): void;
}

/** One block's gutter strip. Styled by src/styles/presence.css. */
const GUTTER_ATTR = 'data-blok-presence-gutter';
const FACE_ATTR = 'data-blok-presence-face';
const OVERFLOW_ATTR = 'data-blok-presence-face-overflow';
const AGENT_ATTR = 'data-blok-presence-agent';
/**
 * The monogram (or the `+N`), painted by presence.css through `content:
 * attr()`. An attribute and NOT a text node, because the strip sits inside the
 * holder: block-select → copy sanitizes `holder.innerHTML`, unwraps the strip
 * and keeps every text node it held, so a monogram written as text would paste
 * into the next document.
 */
const INITIALS_ATTR = 'data-blok-presence-initials';

/**
 * Which silhouette a nameless peer wears. presence.css turns it into an image;
 * the shape is never a child node, for the same reason the monogram is not —
 * block copy keeps whatever the holder held.
 */
const GLYPH_ATTR = 'data-blok-presence-glyph';

/**
 * Faces one block shows before it starts counting.
 *
 * Kept small: this strip lives in the gutter beside a single block, and a
 * column of faces taller than the block it belongs to stops pointing at
 * anything.
 */
const DEFAULT_MAX_FACES = 3;

/**
 * Where the face sits when nothing measures at all — neither the first line
 * nor the input's box, which only a hidden input (or a test DOM) gives. One
 * body line, halved by the centring below.
 */
const FALLBACK_LINE_CENTRE = 12;

/**
 * One avatar disc: the peer's colour, their full name, and either their
 * monogram or — for a peer who published no name — a space silhouette.
 * Attribute values are never parsed as markup, so a hostile name is safe.
 *
 * The name reaches the eye through Blok's own tooltip and assistive tech
 * through `aria-label`. Deliberately NOT `title`: the browser draws that one
 * itself, half a second late and in the platform's own styling, so a document
 * with Blok's chrome everywhere else grows one grey system bubble.
 *
 * `monogram` says where the initials go. The gutter face sits INSIDE a block
 * holder, and block copy sanitizes `holder.innerHTML` keeping every text node
 * it held, so the face carries them in an attribute presence.css paints. A
 * caller mounted outside any holder would write them as text instead.
 * @param peer - the peer's sanitized identity
 * @param attr - the attribute that marks this avatar shape
 * @param monogram - where the initials are written
 */
export const buildAvatar = (peer: AvatarIdentity, attr: string, monogram: 'text' | 'attribute'): HTMLElement => {
  const avatar = document.createElement('span');
  const glyph = peer.glyph ?? null;

  avatar.setAttribute(attr, '');
  avatar.style.setProperty(PRESENCE_COLOR_PROPERTY, peer.color);

  if (peer.isAgent === true) {
    avatar.setAttribute(AGENT_ATTR, '');
  }

  // A peer who published no name wears a silhouette instead of a monogram:
  // initials of a name this client generated would be initials of nobody.
  if (glyph !== null) {
    avatar.setAttribute(GLYPH_ATTR, glyph);
  }

  if (peer.name !== '') {
    avatar.setAttribute('aria-label', peer.name);
    onHover(avatar, peer.name, { placement: 'top' });
  }

  if (peer.name !== '' && glyph === null) {
    const initials = initialsOf(peer.monogramName ?? peer.name);

    if (monogram === 'attribute') {
      avatar.setAttribute(INITIALS_ATTR, initials);
    } else {
      avatar.textContent = initials;
    }
  }

  return avatar;
};

/**
 * What one strip draws, so a pass that would draw the same thing leaves it be.
 * @param group - the peers in one block, in arrival order
 * @param maxFaces - how many of them get a face before the rest are counted
 */
const stripSignature = (group: AvatarPeer[], maxFaces: number): string =>
  group
    .slice(0, maxFaces)
    .map((peer) => `${peer.clientId}:${peer.color}:${peer.glyph ?? ''}:${peer.isAgent === true ? 'agent' : ''}:${peer.monogramName ?? ''}:${peer.name}`)
    .concat(group.length > maxFaces ? [`+${group.length - maxFaces}`] : [])
    .join('\u0000');

/**
 * Parks a peer's face in the gutter beside the block they are working in, and
 * moves it as they move — the Notion shape.
 *
 * This is where identity lives, which is why the caret carries none: a coloured
 * line says where in the sentence somebody is, and the face beside the block
 * says who. Putting a name on both would label one person twice.
 *
 * Everything is written on the block HOLDER, which the child-holder decoration
 * law blesses and which is already `position: relative`, so the strip can hang
 * in the gutter without the layer touching layout. Nothing is written at or
 * below a tool root.
 * @param options - how to find a block's holder, and how many faces it shows
 */
export const createAvatarLayer = (options: AvatarLayerOptions): AvatarLayer => {
  // Drawing waits for nothing: until the sheet lands, the elements are empty absolute boxes.
  void loadSheet('presence');
  const { resolveHolder } = options;
  const maxFaces = options.maxFaces ?? DEFAULT_MAX_FACES;

  /** The ledger, keyed by block id — a gutter belongs to a block, not a peer. */
  const strips = new Map<string, HTMLElement>();

  /**
   * What each strip currently shows, so an unchanged one keeps its faces.
   *
   * A peer republishes on every keystroke, so without this every strip in the
   * document would be emptied and refilled ten times a second. The faces would
   * not look different, but each one is a fresh element: a tooltip opened by
   * hovering a face would be left pointing at a node that is no longer in the
   * document, and the bubble would hang there until something else hid it.
   */
  const shown = new WeakMap<HTMLElement, string>();

  const state = { peers: [] as AvatarPeer[] };

  const buildFace = (peer: AvatarPeer): HTMLElement => buildAvatar(peer, FACE_ATTR, 'attribute');

  const buildOverflow = (hidden: number): HTMLElement => {
    const overflow = document.createElement('span');

    // Deliberately NOT a face: it is a count, and anything asking "how many
    // people are on this block" must not get this one back.
    overflow.setAttribute(OVERFLOW_ATTR, '');
    overflow.setAttribute(INITIALS_ATTR, `+${hidden}`);

    return overflow;
  };

  /**
   * Where a strip mounts: the block's own content wrapper.
   *
   * NOT the holder, which spans the editor's full width — the content column is
   * centred inside it, so a strip parked against the holder's edge lands a
   * hundred-odd pixels out in the margin instead of beside the text. The
   * wrapper is the content edge, and the decoration law blesses it alongside
   * the holder. `:scope >` because a container block's holder also contains its
   * CHILDREN's wrappers, and the first one found would be the wrong block's.
   * @param holder - the block's holder
   */
  const mountFor = (holder: HTMLElement): HTMLElement =>
    holder.querySelector<HTMLElement>(`:scope > [${DATA_ATTR.elementContent}]`) ?? holder;

  /**
   * How far below the mount's top edge the block's FIRST LINE is centred.
   *
   * Measured, not assumed: a line does not start at the top of its wrapper —
   * there is half-leading above it — and a heading's line is far taller than a
   * paragraph's, so no fixed offset is right for both. Measured through the
   * same `measureLine` the carets use, so the face and the caret agree about
   * where a line is — including an empty block, where both take the input's
   * box.
   * @param blockId - the block being decorated
   * @param mount - the element the strip is positioned against
   */
  const lineCentreIn = (blockId: string, mount: HTMLElement): number => {
    const input = options.resolveInputs?.(blockId)[0];
    const line = input === undefined ? null : measureLine(input, 0);

    if (line === null || line.height === 0) {
      return FALLBACK_LINE_CENTRE;
    }

    return line.top + line.height / 2 - mount.getBoundingClientRect().top;
  };

  /**
   * The SAME strip is reused while the block still has one in the same place —
   * the leftover sweep compares by identity, so handing back a fresh element
   * for an unchanged block would tear down the strip this pass just filled.
   * @param blockId - the block being decorated
   * @param holder - its holder
   */
  const stripFor = (blockId: string, holder: HTMLElement): HTMLElement => {
    const existing = strips.get(blockId);
    const mount = mountFor(holder);

    if (existing !== undefined && existing.parentElement === mount) {
      return existing;
    }

    const strip = document.createElement('div');

    strip.setAttribute(GUTTER_ATTR, '');
    // Out of the block's text flow even while presence.css is still loading.
    strip.style.position = 'absolute';
    // Inert on purpose: out of caret traversal, out of a copied selection, and
    // out of the accessibility tree. Blok ships `participants` data, not
    // presence UI, so nothing here announces who else is in the document — a
    // host rendering its own stack from that data owns the accessible surface.
    strip.setAttribute('contenteditable', 'false');
    strip.setAttribute('aria-hidden', 'true');
    mount.appendChild(strip);

    return strip;
  };

  const fill = (strip: HTMLElement, group: AvatarPeer[]): void => {
    const signature = stripSignature(group, maxFaces);

    if (shown.get(strip) === signature) {
      return;
    }

    const faces = group.slice(0, maxFaces).map(buildFace);

    if (group.length > maxFaces) {
      faces.push(buildOverflow(group.length - maxFaces));
    }

    // Replaced wholesale rather than diffed: a strip holds at most a
    // handful of spans, and the identity that must survive a pass is the
    // STRIP's (so the sweep below can tell it apart), not each face's.
    strip.replaceChildren(...faces);
    shown.set(strip, signature);
  };

  /** Heights as last written: the browser may spell the same height another way. */
  const heights = new WeakMap<HTMLElement, number>();

  const measure = (peers: AvatarPeer[] = state.peers): (() => void) => {
    state.peers = peers;

    /** Peers grouped by the block they are in, in the order they arrived. */
    const byBlock = new Map<string, { holder: HTMLElement; group: AvatarPeer[] }>();

    peers.forEach((peer) => {
      const blockId = peer.blockId;
      const known = blockId === null ? undefined : byBlock.get(blockId);

      if (known !== undefined) {
        known.group.push(peer);

        return;
      }

      const holder = blockId === null ? null : resolveHolder(blockId);

      if (blockId !== null && holder !== null) {
        byBlock.set(blockId, { holder, group: [peer] });
      }
    });

    const blocks = Array.from(byBlock, ([blockId, block]) => ({ blockId, ...block }));
    const near = blocks.filter(({ holder }) => isInReach(holder));
    const drawable = near.map((block) => ({ ...block, height: 2 * lineCentreIn(block.blockId, mountFor(block.holder)) }));
    const nearIds = new Set(near.map(({ blockId }) => blockId));

    return () => {
      const next = new Map<string, HTMLElement>();

      drawable.forEach(({ blockId, holder, group, height }) => {
        const strip = stripFor(blockId, holder);

        fill(strip, group);

        // Twice the line centre, with the faces centred inside: that lands them
        // ON the line without a transform, which the hover slide already owns.
        if (heights.get(strip) !== height) {
          strip.style.height = `${height}px`;
          heights.set(strip, height);
        }

        next.set(blockId, strip);
      });

      strips.forEach((strip, blockId) => {
        if (next.get(blockId) !== strip) {
          strip.remove();
        }
      });

      strips.clear();
      next.forEach((strip, blockId) => strips.set(blockId, strip));
      farHolders.waitFor(new Set(blocks.flatMap(({ blockId, holder }) => (nearIds.has(blockId) ? [] : [holder]))));
    };
  };

  const drawNear = oncePerFrame(() => measure()());
  const farHolders = createFarHolders(options.onNear ?? drawNear);

  return {
    render(peers: AvatarPeer[]): void {
      measure(peers)();
    },

    measure,

    clear(): void {
      drawNear.cancel();
      farHolders.waitFor(new Set());
      state.peers = [];
      strips.forEach((strip) => strip.remove());
      strips.clear();
    },
  };
};
