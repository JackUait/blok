import { loadSheet } from '../../utils/lazy-styles';
import { oncePerFrame } from '../../utils/once-per-frame';
import { describeTextEdit } from '../blockManager/remote-edit-caret';

import { measureLine, measureSelection, type CaretPosition, type LineBox, type SelectionRect } from './caret-position';
import { createFarHolders, isInReach } from './far-holders';
import { MAX_PEERS, PRESENCE_COLOR_PROPERTY } from './presence';

/** What the caret layer needs to know about a peer, after sanitization. */
export interface CaretPeer {
  clientId: number;
  /** Already trimmed and length-capped. The empty string means anonymous. */
  name: string;
  /** Already through the hex gate. */
  color: string;
  /** Already through `readCaret`, or null when they published none. */
  caret: CaretPosition | null;
}

export interface CaretLayerOptions {
  /** The holder of a block, or null when the id names nothing here. */
  resolveHolder: (blockId: string) => HTMLElement | null;
  /** That block's editable elements, in the order its own `inputs` reports. */
  resolveInputs: (blockId: string) => HTMLElement[];
  /** How long a caret counts as moving before it rests (default 2500ms). */
  restAfterMs?: number;
  /** How long an arriving peer's name stays up (default 3000ms). */
  greetForMs?: number;
  /** A block with an undrawn caret came near the screen. Draws it when omitted. */
  onNear?: () => void;
}

export interface CaretLayer {
  /**
   * Draw these peers' carets and remove everyone else's.
   * @param peers - sanitized peers, this client's own already filtered out
   */
  render(peers: CaretPeer[]): void;
  /**
   * Re-measure the carets already drawn, without rebuilding them. Local typing
   * moves a peer's caret with no awareness traffic to ride on.
   */
  reposition(): void;
  /**
   * The reading half of `render` and `reposition`: measures, and returns the
   * writing half. Lets a caller with several layers read everything before it
   * writes anything.
   * @param peers - as in `render`; the last ones when omitted
   */
  measure(peers?: CaretPeer[]): () => void;
  /**
   * A peer published this position, and it will be drawn in a later `render`.
   * Its offsets count into the text as it is now, so an edit made here before
   * that draw still carries them.
   * @param clientId - the peer
   * @param caret - what they published
   */
  hear(clientId: number, caret: CaretPosition | null): void;
  /**
   * These people left. Drops what is held for them at once; their marks go
   * with the next `render`.
   * @param clientIds - who left
   */
  forget(clientIds: number[]): void;
  /**
   * Somebody else's edit to this block is on its way into the DOM. Carets in
   * it stop being carried until it lands — see `carry`.
   * @param blockId - the block whose text a peer is rewriting
   */
  remoteEdit(blockId: string): void;
  /** Undo everything this layer wrote. */
  clear(): void;
}

/** The caret line. Styled by src/styles/presence.css. */
const CARET_ATTR = 'data-blok-presence-caret';
/** Set once the peer stops moving; the stylesheet starts the resting pulse. */
const IDLE_ATTR = 'data-blok-presence-caret-idle';

/**
 * The name flag above a caret. Its value is the name, which presence.css
 * paints through `content: attr()` — never a text node, because the flag hangs
 * off the block HOLDER and a copied block carries every text node its holder
 * had. A SIBLING of the caret and not a pseudo-element of it, so the resting
 * pulse that animates the line's opacity leaves the name alone.
 */
const LABEL_ATTR = 'data-blok-presence-caret-label';
/** Present while the flag is up. */
const SHOWN_ATTR = 'data-blok-presence-caret-shown';

/**
 * One wrapped line of the text a peer has selected. Overlay divs on the holder
 * and never `<span>`s around the text: the child-holder decoration law forbids
 * writing at or below a child's tool root, which is how the LOCAL fake
 * background works and why that approach cannot be reused here.
 */
const SELECTION_ATTR = 'data-blok-presence-selection';

/** How long after its last move a caret counts as still moving. */
const DEFAULT_REST_AFTER_MS = 2500;

/** How long an arriving peer's name stays up before it fades. */
const DEFAULT_GREET_FOR_MS = 3000;

/**
 * How close the pointer comes before a caret says its name again.
 *
 * A caret is two pixels wide, which is not a hover target — and it must not
 * become one: `pointer-events` on a line lying in the middle of a paragraph
 * would swallow the click that puts your own caret there. So the layer watches
 * the holder's pointer moves instead and measures the distance itself.
 */
const HOVER_REACH = 12;

/**
 * A peer's position after it has been carried across the local user's edits,
 * plus the text it now counts into.
 */
interface CarriedCaret {
  anchor: number;
  head: number;
  /** The input's text as of this pass — the baseline the next pass diffs from. */
  text: string;
}

/** What one peer has on the page. */
interface Marks {
  element: HTMLElement;
  /** One div per wrapped line of the peer's selection. Pooled across passes. */
  selection: HTMLElement[];
  /** The name flag, or null for a peer with no name to say. */
  label: HTMLElement | null;
  /** Takes the holder's pointer watch back down. */
  unwatch: (() => void) | null;
}

/** What the layer keeps for one peer, so the next pass can undo it exactly. */
interface Drawn {
  /** Null while the block is far from the screen: the timers below still run. */
  marks: Marks | null;
  holder: HTMLElement;
  /** The position this caret was last drawn at, as its comparison key. */
  key: string;
  /** Their published position, carried along by every local edit since. */
  carried: CarriedCaret | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  /** The peer stopped moving. */
  idle: boolean;
  /** Runs while the arrival greeting is still up. */
  greetTimer: ReturnType<typeof setTimeout> | null;
  /** True while the pointer is within reach of the line. */
  hovered: boolean;
}

/** One input's text at the moment something was said about it. */
interface TextThen {
  blockId: string;
  inputIndex: number;
  text: string;
}

/** Everything one pass measured for one peer. */
interface Plan {
  peer: CaretPeer;
  holder: HTMLElement;
  key: string;
  carried: CarriedCaret;
  /** Null when the block is far from the screen. */
  spot: { line: LineBox; shades: SelectionRect[] } | null;
}

const positionKey = (caret: CaretPosition | null): string => {
  // The ANCHOR counts too: dragging a selection back onto the caret moves only
  // the anchor, and a key without it reads that as a peer who never moved.
  return caret === null
    ? 'none'
    : `${caret.blockId}|${caret.inputIndex}|${caret.anchor}|${caret.head}`;
};

/**
 * Draws remote carets: a coloured line at each peer's position, pulsing while
 * they rest so it reads as a person rather than a rendering artefact.
 *
 * It carries NO name. Identity lives on the face parked in the gutter beside
 * the block (`presence-avatars.ts`), which is how Notion splits the job: the
 * line says where in the sentence somebody is, the face says who. Labelling
 * both would name one person twice.
 *
 * Every caret is appended to a block's HOLDER, which the child-holder
 * decoration law blesses and which is already `position: relative`. Writing at
 * or below the tool root instead would put presence chrome inside saves, inside
 * copied selections, and inside the tool's own markup.
 * @param options - how to find a block's holder and inputs, and the flag timing
 */
export const createCaretLayer = (options: CaretLayerOptions): CaretLayer => {
  // Drawing waits for nothing: until the sheet lands, the elements are empty absolute boxes.
  void loadSheet('presence');
  const { resolveHolder, resolveInputs } = options;
  const lingerMs = options.restAfterMs ?? DEFAULT_REST_AFTER_MS;
  const greetMs = options.greetForMs ?? DEFAULT_GREET_FOR_MS;

  /** The ledger, keyed by client id — two peers can share one block. */
  const drawn = new Map<number, Drawn>();

  /**
   * Who has already been greeted, so a peer is named on arrival and not again
   * every time they walk into another block. Kept OUTSIDE the drawn ledger,
   * which loses its entry whenever a peer moves to a new holder and gets a
   * fresh caret built for them. A client id leaves this set when the peer
   * leaves the room, which is what makes coming back a fresh arrival.
   */
  const greeted = new Set<number>();
  const state = { peers: [] as CaretPeer[] };

  /**
   * Positions published since the last `render`, with the text they count into.
   * A hidden tab gets no frames, so nothing may rely on a draw to empty it.
   */
  const heard = new Map<number, { caret: CaretPosition; text: string }>();

  /**
   * The text a peer's block held when somebody else's edit to it was announced,
   * while that edit has still not reached the DOM.
   */
  const awaiting = new Map<number, TextThen>();

  /** Never more rows than people a pass can draw: peers choose their own ids. */
  const keep = <T>(rows: Map<number, T>, clientId: number, row: T): void => {
    if (rows.has(clientId) || rows.size < MAX_PEERS) {
      rows.set(clientId, row);
    }
  };

  const textAt = (caret: CaretPosition | null): string =>
    (caret === null ? undefined : resolveInputs(caret.blockId)[caret.inputIndex])?.textContent ?? '';

  /** Takes the peer off the page; the ledger row and its timers stay. */
  const erase = (target: Drawn): void => {
    const entry = target;

    entry.marks?.unwatch?.();
    entry.marks?.element.remove();
    entry.marks?.label?.remove();
    entry.marks?.selection.forEach((shade) => shade.remove());
    entry.marks = null;
    entry.hovered = false;
  };

  const remove = (entry: Drawn): void => {
    if (entry.idleTimer !== null) {
      clearTimeout(entry.idleTimer);
    }

    if (entry.greetTimer !== null) {
      clearTimeout(entry.greetTimer);
    }

    erase(entry);
  };

  /** Inert the same way the caret is, and for the same reasons. */
  const inert = (element: HTMLElement): HTMLElement => {
    element.setAttribute('contenteditable', 'false');
    element.setAttribute('aria-hidden', 'true');
    // Out of the block's text flow even while presence.css is still loading.
    element.style.setProperty('position', 'absolute');

    return element;
  };

  /** Up when the peer has just arrived, or when the pointer is near the line. */
  const applyFlag = (entry: Drawn): void => {
    const shown = entry.greetTimer !== null || entry.hovered;

    if (entry.marks?.label?.hasAttribute(SHOWN_ATTR) === !shown) {
      entry.marks.label.toggleAttribute(SHOWN_ATTR, shown);
    }
  };

  /**
   * Is the pointer close enough to this caret to be pointing at it?
   *
   * Measured rather than hovered: a caret is two pixels wide, which is not a
   * hover target, and it must never become one — `pointer-events` on a line
   * lying in a paragraph would swallow the click that puts your own caret
   * there.
   * @param element - the caret being measured against
   * @param holder - the holder it hangs on
   * @param pointer - where the pointer is, in viewport coordinates
   */
  const isNear = (element: HTMLElement, holder: HTMLElement, pointer: MouseEvent): boolean => {
    const box = holder.getBoundingClientRect();
    const left = pointer.clientX - box.left;
    const top = pointer.clientY - box.top;
    const caretLeft = parseFloat(element.style.left);
    const caretTop = parseFloat(element.style.top);
    const caretHeight = parseFloat(element.style.height);

    return Math.abs(left - caretLeft) <= HOVER_REACH &&
      top >= caretTop - HOVER_REACH &&
      top <= caretTop + caretHeight + HOVER_REACH;
  };

  const create = (holder: HTMLElement): Drawn => ({
    marks: null,
    holder,
    key: '',
    carried: null,
    idleTimer: null,
    idle: false,
    greetTimer: null,
    hovered: false,
  });

  /** The peer's marks, put on the page if they are not there yet. */
  const marksOf = (target: Drawn, name: string): Marks => {
    const entry = target;

    if (entry.marks !== null) {
      return entry.marks;
    }

    const { holder } = entry;
    const element = inert(document.createElement('div'));
    const marks: Marks = { element, selection: [], label: null, unwatch: null };

    element.setAttribute(CARET_ATTR, '');
    element.toggleAttribute(IDLE_ATTR, entry.idle);

    // Inert on purpose: out of caret traversal, out of a copied selection, and
    // out of the accessibility tree — a screen reader announcing every remote
    // keystroke would be unusable.
    holder.appendChild(element);
    entry.marks = marks;

    if (name !== '') {
      marks.label = inert(document.createElement('div'));
      marks.label.setAttribute(LABEL_ATTR, name);
      holder.appendChild(marks.label);

      // On the HOLDER rather than the document: a document listener would be
      // one per editor on the page, and this one already has the element it
      // measures against.
      const onMove = (event: Event): void => {
        const near = isNear(element, holder, event as MouseEvent);

        if (near !== entry.hovered) {
          entry.hovered = near;
          applyFlag(entry);
        }
      };

      holder.addEventListener('pointermove', onMove, { passive: true });
      marks.unwatch = () => holder.removeEventListener('pointermove', onMove);
    }

    return marks;
  };

  const rest = (target: Drawn, idle: boolean): void => {
    const entry = target;

    entry.idle = idle;
    entry.marks?.element.toggleAttribute(IDLE_ATTR, idle);
  };

  /**
   * Mark the caret as moving and restart its rest timer. Called only when the
   * caret actually MOVED: a repaint caused by somebody else joining must not
   * wake every resting caret in the document.
   * @param target - the peer who moved
   */
  const wake = (target: Drawn): void => {
    const entry = target;

    if (entry.idleTimer !== null) {
      clearTimeout(entry.idleTimer);
    }

    rest(entry, false);
    entry.idleTimer = setTimeout(() => rest(entry, true), lingerMs);
  };

  /** Where each mark was last put: an equal write still costs a style check. */
  const placed = new WeakMap<HTMLElement, string>();

  const place = (
    element: HTMLElement,
    box: { left: number; top: number; width?: number; height?: number },
    color: string
  ): void => {
    const { style } = element;
    const position = `${box.left}|${box.top}|${box.width}|${box.height}|${color}`;

    if (placed.get(element) === position) {
      return;
    }

    placed.set(element, position);
    style.left = `${box.left}px`;
    style.top = `${box.top}px`;

    if (box.width !== undefined) {
      style.width = `${box.width}px`;
    }

    if (box.height !== undefined) {
      style.height = `${box.height}px`;
    }

    style.setProperty(PRESENCE_COLOR_PROPERTY, color);
  };

  /**
   * Where a caret belongs on its holder, or null when it cannot be placed.
   *
   * Holder-relative, because the holder is the offset parent. Viewport
   * coordinates written straight through would drift with every scroll.
   * @param box - the holder's own box, measured once for the whole pass
   * @param input - the editable element the peer's offsets count into
   * @param offset - the peer's published character offset
   */
  const locate = (box: DOMRect, input: HTMLElement, offset: number): LineBox | null => {
    const spot = measureLine(input, offset);

    if (spot === null) {
      return null;
    }

    return {
      left: spot.left - box.left,
      top: spot.top - box.top,
      height: spot.height,
    };
  };

  /**
   * Lay the shade over the text the peer has selected, one div per wrapped
   * line.
   *
   * Pooled rather than rebuilt: a selection grows a line at a time while the
   * peer drags, and tearing the divs down on every pass flickers the shade.
   * @param pool - the peer's shade divs
   * @param holder - the holder the shade is parented on
   * @param rects - the lines, relative to the holder
   * @param color - their already hex-gated colour
   */
  const shade = (pool: HTMLElement[], holder: HTMLElement, rects: SelectionRect[], color: string): void => {
    while (pool.length > rects.length) {
      pool.pop()?.remove();
    }

    rects.forEach((rect, index) => {
      const element = pool[index] ?? inert(document.createElement('div'));

      if (pool[index] === undefined) {
        element.setAttribute(SELECTION_ATTR, '');
        holder.appendChild(element);
        pool.push(element);
      }

      place(element, rect, color);
    });
  };

  /**
   * Where a peer really is, once the local user has typed under them.
   *
   * A published offset counts into the text the PEER had. Local typing rewrites
   * that text and puts nothing on the wire — the peer did not move, the
   * characters under them did — so re-measuring the published number draws them
   * as many columns off as the local user typed, until the peer's next publish
   * arrives a round trip later.
   *
   * So the offset is carried forward one edit at a time, by the same
   * prefix/suffix diff that keeps the LOCAL caret alive across a remote edit.
   * Carried incrementally from the last pass, never re-derived from the
   * original publish: a pass sees one edit and the diff names one changed
   * region, while a diff spanning a whole typing burst at two different places
   * would straddle the offset.
   *
   * Straddling is REFUSED rather than guessed. `adjustCaretOffset` parks a
   * straddled offset at the start of the changed region, which is the least
   * surprising answer for the local user's own caret — but for a remote one it
   * is absorbing: an idle peer's caret jumps to column 0, every later insert
   * before it takes the unchanged branch and keeps it there, and no publish
   * comes to correct somebody who is not typing. The published number is stale
   * by a few characters; column 0 is wrong by a paragraph.
   *
   * A null baseline means the peer's own number is the only thing to go on: a
   * fresh publish, or an edit this editor did not author (see `remoteEdit`).
   * @param baseline - the last pass's position and the text it counted into, or null
   * @param caret - what the peer published
   * @param text - the text in their input right now
   */
  const carry = (baseline: CarriedCaret | null, caret: CaretPosition, text: string): CarriedCaret => {
    const published = { anchor: caret.anchor,
      head: caret.head,
      text };

    if (baseline === null) {
      return published;
    }

    // The common case by a wide margin — every peer in every block nobody is
    // editing — and the diff below walks both strings end to end, on a pass
    // that runs up to ten times a second.
    if (baseline.text === text) {
      return baseline;
    }

    const { prefix, end, delta } = describeTextEdit(baseline.text, text);
    const shift = (offset: number): number | null => {
      if (offset <= prefix) {
        return offset;
      }

      return offset >= end ? offset + delta : null;
    };
    const anchor = shift(baseline.anchor);
    const head = shift(baseline.head);

    return anchor === null || head === null
      ? published
      : { anchor,
        head,
        text };
  };

  /**
   * What the peer's published offsets are carried from, or null to take them as
   * they are.
   * @param clientId - the peer
   * @param caret - what they published
   * @param known - their ledger row on this same holder, if any
   * @param text - the text in their input right now
   */
  const baselineOf = (
    clientId: number,
    caret: CaretPosition,
    known: Drawn | undefined,
    text: string
  ): CarriedCaret | null => {
    const wait = awaiting.get(clientId);
    const isWaiting = wait !== undefined && wait.blockId === caret.blockId && wait.inputIndex === caret.inputIndex;

    // Over once the text differs from what it was when the peer's edit was
    // announced — that difference IS the rewrite arriving. The pass that sees
    // it arrive still refuses to carry, because that pass is precisely the
    // one whose diff would be the peer's own typing.
    if (!isWaiting || wait.text !== text) {
      awaiting.delete(clientId);
    }

    if (isWaiting) {
      return null;
    }

    // The key carries `inputIndex`, so a peer who moved to another field of
    // the same block is a fresh publish here and never inherits a baseline
    // whose text came from the field they left.
    const key = positionKey(caret);

    if (key === known?.key) {
      return known.carried;
    }

    const news = heard.get(clientId);

    return news !== undefined && positionKey(news.caret) === key
      ? { anchor: caret.anchor, head: caret.head, text: news.text }
      : null;
  };

  /** Measures one peer. Null when there is nowhere to draw them. */
  const planFor = (peer: CaretPeer): Plan | null => {
    const caret = peer.caret;
    const holder = caret === null ? null : resolveHolder(caret.blockId);

    // An id naming a block this client does not have is ordinary: the peer is
    // ahead of us, or is in a block we just deleted.
    if (caret === null || holder === null) {
      return null;
    }

    // Resolved once and shared: the line and its shade must measure the
    // SAME input, or a table cell gets a caret in one cell and a shade in
    // another.
    const input = resolveInputs(caret.blockId)[caret.inputIndex];

    if (input === undefined) {
      return null;
    }

    const existing = drawn.get(peer.clientId);
    const known = existing?.holder === holder ? existing : undefined;
    const text = input.textContent ?? '';
    const carried = carry(baselineOf(peer.clientId, caret, known, text), caret, text);
    const plan = { peer, holder, key: positionKey(caret), carried };
    const box = holder.getBoundingClientRect();

    // Before any measuring inside the block: a far block may be one the browser
    // has not laid out yet, and a Range in it would force that.
    if (!isInReach(holder, box)) {
      return { ...plan, spot: null };
    }

    const line = locate(box, input, carried.head);

    return line === null
      ? null
      : {
        ...plan,
        spot: {
          line,
          shades: measureSelection(input, carried.anchor, carried.head).map((rect) => ({
            ...rect,
            left: rect.left - box.left,
            top: rect.top - box.top,
          })),
        },
      };
  };

  const greet = (target: Drawn, clientId: number): void => {
    const entry = target;

    if (greeted.has(clientId)) {
      return;
    }

    greeted.add(clientId);

    // Somebody who left and came back may still have the first one running.
    if (entry.greetTimer !== null) {
      clearTimeout(entry.greetTimer);
    }

    entry.greetTimer = setTimeout(() => {
      entry.greetTimer = null;
      applyFlag(entry);
    }, greetMs);
  };

  const apply = ({ peer, holder, key, carried, spot }: Plan): Drawn => {
    const existing = drawn.get(peer.clientId);
    const entry = existing?.holder === holder ? existing : create(holder);

    entry.carried = carried;

    if (spot === null) {
      erase(entry);
    } else {
      const { element, label, selection } = marksOf(entry, peer.name);
      const { left, top } = spot.line;

      place(element, spot.line, peer.color);
      shade(selection, holder, spot.shades, peer.color);

      if (label !== null) {
        place(label, { left, top }, peer.color);
      }
    }

    // Also for a far block: a name that is new now must not be new again when
    // the reader scrolls there.
    greet(entry, peer.clientId);
    applyFlag(entry);

    if (key !== entry.key) {
      entry.key = key;
      wake(entry);
    }

    return entry;
  };

  const measure = (peers?: CaretPeer[]): (() => void) => {
    if (peers !== undefined) {
      state.peers = peers;

      // Anybody no longer in the room is forgotten, so the next time they show
      // up they are greeted by name again. Peers who are here but published no
      // caret stay remembered: they never left, they just stopped typing.
      const present = new Set(peers.map((peer) => peer.clientId));

      [...greeted, ...awaiting.keys()].filter((clientId) => !present.has(clientId)).forEach((clientId) => {
        greeted.delete(clientId);
        awaiting.delete(clientId);
      });
    }

    const plans = state.peers.map(planFor).filter((plan): plan is Plan => plan !== null);

    if (peers !== undefined) {
      heard.clear();
    }

    return () => {
      const next = new Map(plans.map((plan) => [plan.peer.clientId, apply(plan)]));

      // Compared by identity: a caret reused for an unchanged peer is the same
      // object in both maps, so only genuinely stale ones come down.
      drawn.forEach((entry, clientId) => {
        if (next.get(clientId) !== entry) {
          remove(entry);
        }
      });

      drawn.clear();
      next.forEach((entry, clientId) => drawn.set(clientId, entry));
      farHolders.waitFor(new Set(plans.flatMap(({ spot, holder }) => (spot === null ? [holder] : []))));
    };
  };

  const drawNear = oncePerFrame(() => measure()());
  const farHolders = createFarHolders(options.onNear ?? drawNear);

  return {
    render(peers: CaretPeer[]): void {
      measure(peers)();
    },

    reposition(): void {
      measure()();
    },

    measure,

    hear(clientId: number, caret: CaretPosition | null): void {
      if (caret === null) {
        heard.delete(clientId);

        return;
      }

      const news = heard.get(clientId);

      // A state also changes without the caret moving. The first text stays.
      if (news === undefined || positionKey(news.caret) !== positionKey(caret)) {
        keep(heard, clientId, { caret, text: textAt(caret) });
      }
    },

    forget(clientIds: number[]): void {
      clientIds.forEach((clientId) => {
        const entry = drawn.get(clientId);

        heard.delete(clientId);
        awaiting.delete(clientId);
        greeted.delete(clientId);

        // Their marks go with the next draw. Back before that, they count as moved.
        if (entry !== undefined) {
          entry.key = '';
        }
      });
    },

    remoteEdit(blockId: string): void {
      const carets = new Map([
        ...state.peers.map(({ clientId, caret }) => [clientId, caret] as const),
        ...Array.from(heard, ([clientId, { caret }]) => [clientId, caret] as const),
      ]);

      carets.forEach((caret, clientId) => {
        if (caret === null || caret.blockId !== blockId) {
          return;
        }

        // The text as it is NOW, before the rewrite lands. A pass that finds it
        // unchanged knows the edit is still in flight; the first pass that
        // finds it different knows it has arrived, and starts a fresh baseline
        // from the peer's published number.
        keep(awaiting, clientId, { blockId, inputIndex: caret.inputIndex, text: textAt(caret) });
      });
    },

    clear(): void {
      drawNear.cancel();
      farHolders.waitFor(new Set());
      drawn.forEach(remove);
      drawn.clear();
      greeted.clear();
      heard.clear();
      awaiting.clear();
      state.peers = [];
    },
  };
};
