/**
 * Remote carets — half of the Notion shape: a thin coloured line where the
 * peer's caret sits, pulsing once they stop moving. It carries NO name; the
 * face in the gutter beside the block does that (presence-avatars.test.ts).
 * No block outline either.
 *
 * Two things are pinned here. The child-holder decoration law: a caret is
 * appended to the block's HOLDER, never at or below the tool root, so it can
 * never dirty a save or a tool's own markup. And R5: every field of a peer's
 * state was written by another browser, so a colour only reaches CSS through
 * the hex gate, and an offset only after being clamped against the text that
 * is actually here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toDOMRectList } from '../../../helpers/dom-rect-list';
import type { CaretPosition } from '../../../../../src/components/modules/collaboration/caret-position';
import {
  createCaretLayer,
  type CaretLayer,
  type CaretPeer,
} from '../../../../../src/components/modules/collaboration/presence-carets';
import { MAX_PEERS } from '../../../../../src/components/modules/collaboration/presence';

const CARET_ATTR = 'data-blok-presence-caret';
const IDLE_ATTR = 'data-blok-presence-caret-idle';
const LABEL_ATTR = 'data-blok-presence-caret-label';
const SHOWN_ATTR = 'data-blok-presence-caret-shown';
const SELECTION_ATTR = 'data-blok-presence-selection';
const COLOR_PROPERTY = '--_blok-presence-color';

interface Harness {
  layer: CaretLayer;
  holderOf: (blockId: string) => HTMLElement;
  inputOf: (blockId: string, index?: number) => HTMLElement;
  toolRootOf: (blockId: string) => HTMLElement;
  caretsIn: (blockId: string) => HTMLElement[];
  labelsIn: (blockId: string) => HTMLElement[];
  shadesIn: (blockId: string) => HTMLElement[];
  /** Give an element a rect, so the holder-relative arithmetic can be asserted. */
  stubRect: (element: Element, rect: { left: number; top: number; height: number }) => void;
}

const layers: CaretLayer[] = [];
const mounted: HTMLElement[] = [];

/**
 * A block's real DOM nesting: holder → content wrapper → tool root, where the
 * tool root is the contenteditable input. `inputCount` builds a block with
 * several fields, the way a table cell or a captioned figure has.
 * @param blockId - the block this DOM belongs to
 * @param inputCount - how many editable fields the block owns
 */
const makeHolder = (blockId: string, inputCount: number): HTMLElement => {
  const holder = document.createElement('div');
  const content = document.createElement('div');
  const toolRoot = document.createElement('div');

  holder.setAttribute('data-blok-element', '');
  holder.setAttribute('data-blok-id', blockId);
  content.setAttribute('data-blok-element-content', '');
  toolRoot.setAttribute('data-blok-tool', 'paragraph');

  for (let index = 0; index < inputCount; index += 1) {
    const input = document.createElement('div');

    // The ATTRIBUTE, not the property: jsdom does not reflect `contentEditable`.
    input.setAttribute('contenteditable', 'true');
    input.textContent = 'hello world';
    toolRoot.appendChild(input);
  }

  content.appendChild(toolRoot);
  holder.appendChild(content);
  document.body.appendChild(holder);
  mounted.push(holder);

  return holder;
};

const setup = (options: { blockIds?: string[]; inputCount?: number; restAfterMs?: number; onRead?: () => void } = {}): Harness => {
  const holders = new Map<string, HTMLElement>();

  (options.blockIds ?? ['block-1', 'block-2']).forEach((blockId) => {
    holders.set(blockId, makeHolder(blockId, options.inputCount ?? 1));
  });

  const inputsOf = (blockId: string): HTMLElement[] =>
    Array.from(holders.get(blockId)?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? []);

  const layer = createCaretLayer({
    resolveHolder: (blockId) => holders.get(blockId) ?? null,
    resolveInputs: (blockId) => {
      options.onRead?.();

      return inputsOf(blockId);
    },
    restAfterMs: options.restAfterMs,
  });

  layers.push(layer);

  const holderOf = (blockId: string): HTMLElement => {
    const holder = holders.get(blockId);

    if (holder === undefined) {
      throw new Error(`no holder for ${blockId}`);
    }

    return holder;
  };

  return {
    layer,
    holderOf,
    inputOf: (blockId, index = 0) => {
      const input = inputsOf(blockId)[index];

      if (input === undefined) {
        throw new Error(`no input ${index} for ${blockId}`);
      }

      return input;
    },
    toolRootOf: (blockId) => {
      const toolRoot = holderOf(blockId).querySelector<HTMLElement>('[data-blok-tool]');

      if (toolRoot === null) {
        throw new Error(`no tool root for ${blockId}`);
      }

      return toolRoot;
    },
    caretsIn: (blockId) => Array.from(holderOf(blockId).querySelectorAll<HTMLElement>(`[${CARET_ATTR}]`)),
    labelsIn: (blockId) => Array.from(holderOf(blockId).querySelectorAll<HTMLElement>(`[${LABEL_ATTR}]`)),
    shadesIn: (blockId) => Array.from(holderOf(blockId).querySelectorAll<HTMLElement>(`[${SELECTION_ATTR}]`)),
    stubRect: (element, rect) => {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
        left: rect.left,
        top: rect.top,
        height: rect.height,
        right: rect.left,
        bottom: rect.top + rect.height,
        width: 0,
        x: rect.left,
        y: rect.top,
        toJSON: () => ({}),
      });
    },
  };
};

const at = (blockId: string, head: number, inputIndex = 0): CaretPosition => ({
  blockId,
  inputIndex,
  anchor: head,
  head,
});

/** A non-collapsed selection: the peer started at `anchor` and is at `head`. */
const spanning = (blockId: string, anchor: number, head: number, inputIndex = 0): CaretPosition => ({
  blockId,
  inputIndex,
  anchor,
  head,
});

const peer = (clientId: number, overrides: Partial<CaretPeer> = {}): CaretPeer => ({
  clientId,
  name: 'Ada Lovelace',
  color: '#0b6e99',
  caret: at('block-1', 3),
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});

afterEach(() => {
  layers.splice(0).forEach((layer) => layer.clear());
  mounted.splice(0).forEach((holder) => holder.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('caret layer — what it draws', () => {
  it('draws one caret on the holder of the block the peer is in', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);

    expect(harness.caretsIn('block-1')).toHaveLength(1);
    expect(harness.caretsIn('block-2')).toHaveLength(0);
  });

  it('appends the caret to the holder, never inside the tool root', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);

    const [caret] = harness.caretsIn('block-1');

    // The child-holder decoration law: a container may write on a child's
    // holder, never at or below its tool root. Anything inside the tool root
    // would land in a save and in a copied selection.
    expect(caret?.parentElement).toBe(harness.holderOf('block-1'));
    expect(harness.toolRootOf('block-1').contains(caret ?? null)).toBe(false);
  });

  it('gives every peer in one block their own caret', () => {
    const harness = setup();

    harness.layer.render([
      peer(1, { color: '#0b6e99' }),
      peer(2, { color: '#c1461f' }),
    ]);

    // Keyed by client id, not block id: two people in one paragraph is the
    // ordinary case a caret exists to show.
    expect(harness.caretsIn('block-1')).toHaveLength(2);
  });

  it('carries the peer colour as a custom property', () => {
    const harness = setup();

    harness.layer.render([peer(1, { color: '#c1461f' })]);

    const [caret] = harness.caretsIn('block-1');

    expect(caret?.style.getPropertyValue(COLOR_PROPERTY)).toBe('#c1461f');
  });

  it('carries no name of its own', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);

    const [caret] = harness.caretsIn('block-1');

    // Identity is the gutter face's job. A caret that labelled the peer too
    // would name one person twice, which is the wall of name tags Notion
    // avoids by splitting the two.
    expect(caret?.children).toHaveLength(0);
    expect(caret?.textContent).toBe('');
  });

  it('keeps the caret element across renders, so it does not flicker', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);

    const [first] = harness.caretsIn('block-1');

    harness.layer.render([peer(1, { caret: at('block-1', 5) })]);

    expect(harness.caretsIn('block-1')[0]).toBe(first);
  });
});

describe('caret layer — where it draws', () => {
  it('positions the caret relative to the holder, not the viewport', () => {
    const harness = setup();
    const input = harness.inputOf('block-1');

    harness.stubRect(harness.holderOf('block-1'), { left: 100, top: 200, height: 40 });
    // A collapsed Range measures at the character; jsdom gives zeroes, so the
    // rect the layer reads is stubbed on the Range prototype instead.
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 140, top: 210, height: 18, right: 140, bottom: 228, width: 0, x: 140, y: 210,
      toJSON: () => ({}),
    });
    harness.stubRect(input, { left: 100, top: 200, height: 40 });

    harness.layer.render([peer(1)]);

    const [caret] = harness.caretsIn('block-1');

    // The holder is the offset parent, so the viewport coordinates have to be
    // subtracted out or every caret drifts with the page scroll.
    expect(caret?.style.left).toBe('40px');
    expect(caret?.style.top).toBe('10px');
    expect(caret?.style.height).toBe('18px');
  });

  it('falls back to the input box when the range measures nothing', () => {
    const harness = setup();

    harness.stubRect(harness.holderOf('block-1'), { left: 100, top: 200, height: 40 });
    harness.stubRect(harness.inputOf('block-1'), { left: 120, top: 205, height: 22 });
    // A collapsed range inside an empty element measures zero in every engine.
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, height: 0, right: 0, bottom: 0, width: 0, x: 0, y: 0,
      toJSON: () => ({}),
    });

    harness.layer.render([peer(1, { caret: at('block-1', 0) })]);

    const [caret] = harness.caretsIn('block-1');

    expect(caret?.style.left).toBe('20px');
    expect(caret?.style.top).toBe('5px');
    expect(caret?.style.height).toBe('22px');
  });

  it('re-measures on reposition without rebuilding the caret', () => {
    const harness = setup();

    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 40 });
    const rect = vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 10, top: 0, height: 18, right: 10, bottom: 18, width: 0, x: 10, y: 0,
      toJSON: () => ({}),
    });

    harness.layer.render([peer(1)]);

    const [caret] = harness.caretsIn('block-1');

    rect.mockReturnValue({
      left: 55, top: 0, height: 18, right: 55, bottom: 18, width: 0, x: 55, y: 0,
      toJSON: () => ({}),
    });
    harness.layer.reposition();

    // Local typing in the same block shifts a peer's caret without any
    // awareness traffic, so the layer has to be able to re-measure alone.
    expect(harness.caretsIn('block-1')[0]).toBe(caret);
    expect(caret?.style.left).toBe('55px');
  });
});

describe('caret layer — what it refuses to draw', () => {
  it('draws nothing for a peer with no caret published', () => {
    const harness = setup();

    harness.layer.render([peer(1, { caret: null })]);

    expect(harness.caretsIn('block-1')).toHaveLength(0);
  });

  it('draws nothing for a block this client does not have', () => {
    const harness = setup();

    // Ordinary, not hostile: the peer is ahead of us, or is in a block we just
    // deleted.
    harness.layer.render([peer(1, { caret: at('block-missing', 2) })]);

    expect(document.querySelectorAll(`[${CARET_ATTR}]`)).toHaveLength(0);
  });

  it('draws nothing for an input index the block does not have', () => {
    const harness = setup({ inputCount: 1 });

    harness.layer.render([peer(1, { caret: at('block-1', 2, 7) })]);

    expect(harness.caretsIn('block-1')).toHaveLength(0);
  });

  it('leaves nothing behind when a named peer cannot be placed', () => {
    const harness = setup({ inputCount: 1 });

    harness.layer.render([peer(1, { name: 'Ada Lovelace', caret: at('block-1', 2, 7) })]);
    harness.layer.render([peer(1, { name: 'Ada Lovelace', caret: at('block-1', 2, 7) })]);

    // The caret built for the pass carries a name flag and a pointer watch on
    // the holder. An entry that never reaches the ledger is never swept, so
    // anything it left up stays up — one more dead listener per pass.
    expect(harness.labelsIn('block-1')).toHaveLength(0);
    expect(harness.caretsIn('block-1')).toHaveLength(0);
  });

  it('draws in the input the peer named, not the first one', () => {
    const harness = setup({ inputCount: 3 });

    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 60 });
    const second = harness.inputOf('block-1', 1);

    harness.layer.render([peer(1, { caret: at('block-1', 2, 1) })]);

    const [caret] = harness.caretsIn('block-1');
    const range = document.createRange();

    range.selectNodeContents(second);

    expect(caret).toBeDefined();
    // The measured position has to sit inside the input the peer named — a
    // table with a caret in the wrong cell is worse than no caret.
    expect(second.contains(range.startContainer)).toBe(true);
  });
});

describe('caret layer — moving versus resting', () => {
  it('counts as moving the moment it is drawn', () => {
    const harness = setup({ restAfterMs: 2000 });

    harness.layer.render([peer(1)]);

    expect(harness.caretsIn('block-1')[0]?.hasAttribute(IDLE_ATTR)).toBe(false);
  });

  it('marks the caret idle once the peer stops moving', () => {
    const harness = setup({ restAfterMs: 2000 });

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(2001);

    // Resting is the state the stylesheet pulses: parked is when a peer needs
    // announcing, because while they type the text itself is the signal.
    expect(harness.caretsIn('block-1')[0]?.hasAttribute(IDLE_ATTR)).toBe(true);
  });

  it('counts as moving again when the caret moves', () => {
    const harness = setup({ restAfterMs: 2000 });

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(2001);
    harness.layer.render([peer(1, { caret: at('block-1', 9) })]);

    expect(harness.caretsIn('block-1')[0]?.hasAttribute(IDLE_ATTR)).toBe(false);
  });

  it('stays idle through a repaint that did not move the caret', () => {
    const harness = setup({ restAfterMs: 2000 });

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(2001);
    // Somebody else joined; this peer has not moved.
    harness.layer.render([peer(1), peer(2, { caret: at('block-2', 1) })]);

    expect(harness.caretsIn('block-1')[0]?.hasAttribute(IDLE_ATTR)).toBe(true);
  });
});

describe('caret layer — teardown', () => {
  it('removes the caret of a peer who left', () => {
    const harness = setup();

    harness.layer.render([peer(1), peer(2, { caret: at('block-2', 1) })]);
    harness.layer.render([peer(1)]);

    expect(harness.caretsIn('block-2')).toHaveLength(0);
    expect(harness.caretsIn('block-1')).toHaveLength(1);
  });

  it('moves a caret with the peer, leaving nothing behind', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    harness.layer.render([peer(1, { caret: at('block-2', 1) })]);

    expect(harness.caretsIn('block-1')).toHaveLength(0);
    expect(harness.caretsIn('block-2')).toHaveLength(1);
  });

  it('clear removes every caret it drew', () => {
    const harness = setup();

    harness.layer.render([peer(1), peer(2, { caret: at('block-2', 1) })]);
    harness.layer.clear();

    expect(document.querySelectorAll(`[${CARET_ATTR}]`)).toHaveLength(0);
  });

  it('drops the idle timers on clear, so a torn-down caret never reappears', () => {
    const harness = setup({ restAfterMs: 2000 });

    harness.layer.render([peer(1)]);
    harness.layer.clear();
    vi.advanceTimersByTime(5000);

    // A timer firing against a removed element is how a stopped session
    // resurrects a ghost.
    expect(document.querySelectorAll(`[${CARET_ATTR}]`)).toHaveLength(0);
  });
});

/**
 * The name flag: who this caret belongs to, shown when they arrive and again
 * whenever the pointer comes near the line.
 *
 * The gutter face still carries identity for the block as a whole. This
 * answers the other question a bare coloured line cannot: whose line is it,
 * for the peer who just walked in.
 *
 * The name is an ATTRIBUTE the stylesheet paints, never a text node, for the
 * same reason the monogram is: the flag hangs off the block HOLDER, and a
 * copied block carries every text node its holder had.
 */
describe('caret layer — the name flag', () => {
  const nearPointer = (caret: HTMLElement, holder: HTMLElement): PointerEvent => {
    const box = holder.getBoundingClientRect();

    return new MouseEvent('pointermove', {
      clientX: box.left + parseFloat(caret.style.left),
      clientY: box.top + parseFloat(caret.style.top) + 2,
      bubbles: true,
    }) as PointerEvent;
  };

  it('keeps caret, flag and shade out of the block\'s text flow even before presence.css loads', () => {
    const harness = setup();

    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue(toDOMRectList([new DOMRect(140, 210, 60, 18)]));
    harness.layer.render([peer(1, { name: 'Ada Lovelace', caret: spanning('block-1', 2, 7) })]);

    const drawn = [...harness.caretsIn('block-1'), ...harness.labelsIn('block-1'), ...harness.shadesIn('block-1')];

    expect(drawn).toHaveLength(3);
    expect(drawn.map((element) => element.style.position)).toEqual(['absolute', 'absolute', 'absolute']);
  });

  it('flags the peer by name when they arrive', () => {
    const harness = setup();

    harness.layer.render([peer(1, { name: 'Ada Lovelace' })]);

    const [label] = harness.labelsIn('block-1');

    expect(label?.getAttribute(LABEL_ATTR)).toBe('Ada Lovelace');
    expect(label?.hasAttribute(SHOWN_ATTR)).toBe(true);
  });

  it('takes the flag down three seconds after they arrive', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(3000);

    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(false);
  });

  it('brings the flag back while the pointer rests near the line', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(3000);

    const holder = harness.holderOf('block-1');
    const [caret] = harness.caretsIn('block-1');

    holder.dispatchEvent(nearPointer(caret, holder));

    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(true);
  });

  it('drops the flag again once the pointer moves away', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(3000);

    const holder = harness.holderOf('block-1');
    const [caret] = harness.caretsIn('block-1');

    holder.dispatchEvent(nearPointer(caret, holder));
    holder.dispatchEvent(new MouseEvent('pointermove', {
      clientX: 4000,
      clientY: 4000,
      bubbles: true,
    }));

    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(false);
  });

  it('does not greet the same peer again when they only move to another block', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(3000);
    harness.layer.render([peer(1, { caret: at('block-2', 2) })]);

    expect(harness.labelsIn('block-2')[0]?.hasAttribute(SHOWN_ATTR)).toBe(false);
  });

  it('greets a peer again once they have left the room and come back', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(3000);
    harness.layer.render([]);
    harness.layer.render([peer(1)]);

    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(true);
  });

  it('leaves a peer who published no name unflagged', () => {
    const harness = setup();

    harness.layer.render([peer(1, { name: '' })]);

    expect(harness.labelsIn('block-1')).toHaveLength(0);
  });

  it('paints the name from an attribute, so a copied block carries no flag text', () => {
    const harness = setup();
    const holder = harness.holderOf('block-1');
    const before = holder.textContent;

    harness.layer.render([peer(1, { name: 'Ada Lovelace' })]);

    expect(holder.textContent).toBe(before);
    expect(holder.innerHTML).not.toContain('Ada Lovelace<');
  });

  it('takes the flag down with the caret it belongs to', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    harness.layer.render([]);

    expect(harness.labelsIn('block-1')).toHaveLength(0);
  });
});

/**
 * The shade over the text a peer has selected.
 *
 * Absolutely-positioned divs on the block HOLDER, one per wrapped line — never
 * `<span>`s wrapped around the text the way the local fake background works.
 * The child-holder decoration law forbids writing at or below a child's tool
 * root, and a wrapper there would land in saves, in copied selections and in
 * the tool's own markup.
 */
describe('caret layer — the selection shade', () => {
  const HOLDER_BOX = { left: 100, top: 200, height: 40 };

  const stubRects = (harness: Harness, rects: DOMRect[]): void => {
    harness.stubRect(harness.holderOf('block-1'), HOLDER_BOX);
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue(toDOMRectList(rects));
  };

  it('shades the region a peer has selected, relative to the holder', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);

    const [shade] = harness.shadesIn('block-1');

    expect(shade?.style.left).toBe('40px');
    expect(shade?.style.top).toBe('10px');
    expect(shade?.style.width).toBe('60px');
    expect(shade?.style.height).toBe('18px');
  });

  it('shades nothing for a peer whose caret is collapsed', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: at('block-1', 3) })]);

    // A parked peer gets the caret line and nothing else. Shading every
    // collapsed caret would tint the document for everybody merely present.
    expect(harness.shadesIn('block-1')).toHaveLength(0);
    expect(harness.caretsIn('block-1')).toHaveLength(1);
  });

  it('draws one shade per wrapped line of the selection', () => {
    const harness = setup();

    stubRects(harness, [
      new DOMRect(140, 210, 70, 18),
      new DOMRect(100, 228, 25, 18),
    ]);

    harness.layer.render([peer(1, { caret: spanning('block-1', 1, 9) })]);

    const shades = harness.shadesIn('block-1');

    expect(shades).toHaveLength(2);
    expect(shades[1]?.style.top).toBe('28px');
    expect(shades[1]?.style.left).toBe('0px');
  });

  it('shades the same region when the selection runs backwards', () => {
    const harness = setup();
    const covered: string[] = [];

    harness.stubRect(harness.holderOf('block-1'), HOLDER_BOX);
    // A caret that measures on its own. Left at jsdom's zero height, the caret
    // pass falls through to probing the character after the offset, and those
    // one-character ranges land in `covered` beside the selection's.
    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(140, 210, 0, 18));
    vi.spyOn(Range.prototype, 'getClientRects')
      .mockImplementation(function measured(this: Range): DOMRectList {
        covered.push(this.toString());

        return toDOMRectList([new DOMRect(140, 210, 60, 18)]);
      });

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);
    harness.layer.render([peer(1, { caret: spanning('block-1', 7, 2) })]);

    // `head` is the end the peer is moving, so dragging leftwards puts it
    // BEFORE the anchor. Both directions cover the same characters.
    expect(new Set(covered)).toEqual(new Set(['llo w']));
  });

  it('appends the shade to the holder, never inside the tool root', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);

    const [shade] = harness.shadesIn('block-1');

    expect(harness.toolRootOf('block-1').contains(shade ?? null)).toBe(false);
    expect(shade?.parentElement).toBe(harness.holderOf('block-1'));
  });

  it('carries the peer colour, so two peers shade in their own colours', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([
      peer(1, { color: '#0b6e99', caret: spanning('block-1', 2, 7) }),
      peer(2, { color: '#c1461f', caret: spanning('block-1', 1, 4) }),
    ]);

    const colours = harness.shadesIn('block-1').map((shade) => shade.style.getPropertyValue(COLOR_PROPERTY));

    expect(colours).toEqual(['#0b6e99', '#c1461f']);
  });

  it('reuses the shade elements as the selection grows and shrinks', () => {
    const harness = setup();
    const rects = vi.spyOn(Range.prototype, 'getClientRects')
      .mockReturnValue(toDOMRectList([new DOMRect(140, 210, 60, 18)]));

    harness.stubRect(harness.holderOf('block-1'), HOLDER_BOX);
    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);

    const [first] = harness.shadesIn('block-1');

    rects.mockReturnValue(toDOMRectList([
      new DOMRect(140, 210, 60, 18),
      new DOMRect(100, 228, 90, 18),
      new DOMRect(100, 246, 30, 18),
    ]));
    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 11) })]);

    // Pooled rather than rebuilt: a selection grows a line at a time while the
    // peer drags, and tearing the shade down each pass flickers it.
    expect(harness.shadesIn('block-1')[0]).toBe(first);
    expect(harness.shadesIn('block-1')).toHaveLength(3);

    rects.mockReturnValue(toDOMRectList([new DOMRect(140, 210, 20, 18)]));
    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 4) })]);

    expect(harness.shadesIn('block-1')).toHaveLength(1);
  });

  it('counts the peer as moving while they extend a selection onto their caret', () => {
    const harness = setup({ restAfterMs: 2000 });

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: at('block-1', 3) })]);
    vi.advanceTimersByTime(2001);
    // Dragging leftwards from character 8 back onto the caret moves the ANCHOR
    // while `head` stays put. A position key that omits the anchor reads this
    // as a peer who has not moved, and leaves them pulsing mid-drag.
    harness.layer.render([peer(1, { caret: spanning('block-1', 8, 3) })]);

    expect(harness.caretsIn('block-1')[0]?.hasAttribute(IDLE_ATTR)).toBe(false);
  });

  it('takes the shade down when the peer collapses their selection', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);
    harness.layer.render([peer(1, { caret: at('block-1', 7) })]);

    expect(harness.shadesIn('block-1')).toHaveLength(0);
  });

  it('takes the shade down with the peer who left', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);
    harness.layer.render([]);

    expect(harness.shadesIn('block-1')).toHaveLength(0);
  });

  it('takes the shade down with the peer who moved to another block', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);
    harness.layer.render([peer(1, { caret: spanning('block-2', 1, 4) })]);

    expect(harness.shadesIn('block-1')).toHaveLength(0);
    expect(harness.shadesIn('block-2')).toHaveLength(1);
  });

  it('takes every shade down on clear', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);
    harness.layer.clear();

    expect(document.querySelectorAll(`[${SELECTION_ATTR}]`)).toHaveLength(0);
  });

  it('still says the peer name when the pointer nears a caret that has a shade', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 140, top: 210, height: 18, right: 140, bottom: 228, width: 0, x: 140, y: 210,
      toJSON: () => ({}),
    });

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);
    vi.advanceTimersByTime(3000);

    const holder = harness.holderOf('block-1');

    // The hover reach measures the CARET line, which is still one element even
    // when the peer owns several shades beside it.
    holder.dispatchEvent(new MouseEvent('pointermove', {
      clientX: HOLDER_BOX.left + 40,
      clientY: HOLDER_BOX.top + 12,
      bubbles: true,
    }));

    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(true);
  });

  it('leaves the tool root byte-identical, writing only overlay divs beside it', () => {
    const harness = setup();

    stubRects(harness, [new DOMRect(140, 210, 60, 18)]);

    const before = harness.toolRootOf('block-1').innerHTML;

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);

    // The local fake background wraps selected text in spans. Presence must
    // not: a wrapper inside the tool root rides into saves and into copies.
    expect(harness.toolRootOf('block-1').innerHTML).toBe(before);
  });
});

/**
 * A peer publishes a plain character offset into a plain string. When the LOCAL
 * user types in the same block, that number silently stops meaning what the
 * peer meant: the text under it grew, and re-measuring the same offset draws
 * the caret that many characters too far left. Nothing on the wire announces a
 * local edit, so the correction otherwise waits for the peer's next publish —
 * a round trip, which is the lag a user sees as the caret sliding away and
 * snapping back.
 *
 * The local typing is the text in the input changing with no `remoteEdit` to
 * announce it — which is exactly what a local keystroke looks like to this
 * layer, and all it ever sees of one.
 */
describe('caret layer — local typing under a remote caret', () => {
  const PER_CHARACTER = 10;

  /**
   * A caret that measures where a monospaced character would be: `left` is the
   * range's own start offset times a fixed width, so a test can name a column
   * and read one back.
   * @param harness - the block whose holder is the measuring origin
   */
  const stubPerCharacterLayout = (harness: Harness): void => {
    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 40 });
    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockImplementation(function measured(this: Range): DOMRect {
        return new DOMRect(this.startOffset * PER_CHARACTER, 0, 0, 18);
      });
  };

  it('holds a peer caret over the same characters when text is inserted in front of it', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.layer.render([peer(1, { caret: at('block-1', 6) })]);

    // The local user types three characters at the very start of the block.
    harness.inputOf('block-1').textContent = 'abchello world';
    harness.layer.reposition();

    // The peer never moved and never republished: they are still on the same
    // word, which is now three characters further along.
    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('90px');
  });

  it('moves a peer caret back when text is deleted in front of it', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.layer.render([peer(1, { caret: at('block-1', 6) })]);

    harness.inputOf('block-1').textContent = 'llo world';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('40px');
  });

  it('leaves a peer caret alone when the local user types behind it', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.layer.render([peer(1, { caret: at('block-1', 6) })]);

    harness.inputOf('block-1').textContent = 'hello world!!!';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('60px');
  });

  it('drags the selection shade along with the caret it belongs to', () => {
    const harness = setup();
    const covered: string[] = [];

    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 40 });
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 18));
    vi.spyOn(Range.prototype, 'getClientRects')
      .mockImplementation(function measured(this: Range): DOMRectList {
        covered.push(this.toString());

        return toDOMRectList([new DOMRect(0, 0, 60, 18)]);
      });

    harness.layer.render([peer(1, { caret: spanning('block-1', 2, 7) })]);
    covered.splice(0);

    harness.inputOf('block-1').textContent = 'abchello world';
    harness.layer.reposition();

    // The shade and the line have to predict together, or a peer's highlight
    // is left covering different characters than their own caret sits on.
    expect(covered).toContain('llo w');
  });

  it('takes the peer at their word the moment they publish a new position', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.layer.render([peer(1, { caret: at('block-1', 6) })]);

    harness.inputOf('block-1').textContent = 'abchello world';
    harness.layer.reposition();

    // The peer has now seen the local edit and MOVED. Their number counts into
    // the text that is here, so it is used raw: a carried offset that outlived
    // the publish it was built from would draw them where they used to be.
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('20px');
  });

  it('re-baselines on that publish, so the next local edit shifts from it', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.layer.render([peer(1, { caret: at('block-1', 6) })]);

    harness.inputOf('block-1').textContent = 'abchello world';
    harness.layer.reposition();
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);

    // The baseline is the peer's LATEST publish and the text it was read
    // against. A later local edit shifts that number, never the one this pass
    // had already carried and thrown away.
    harness.inputOf('block-1').textContent = 'XYabchello world';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('40px');
  });
});

/**
 * The two channels run at different speeds, so a peer's published offset and
 * the text it counts into do not arrive together.
 *
 * Carets publish on a 100ms throttle (`presence.ts`); block data is coalesced
 * on the 400ms mutation window, leading + trailing (`yjs/write-buffer.ts`). For
 * up to ~300ms of every window a peer's offset describes text this editor has
 * not received. When that update finally lands it is a text change this editor
 * did NOT author — and carrying a caret across it shifts the peer by their own
 * typing, on top of the shift their own publish already included.
 *
 * The throttles are the reason the situation exists, not something these tests
 * run: the arrival is driven the way the collaboration module drives it, by
 * `remoteEdit(blockId)` (see `collaboration/index.ts`) plus the rewritten text
 * in the input. Nothing here waits on a timer.
 */
describe('caret layer — a text change the local user did not make', () => {
  const PER_CHARACTER = 10;

  const stubPerCharacterLayout = (harness: Harness): void => {
    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 40 });
    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockImplementation(function measured(this: Range): DOMRect {
        return new DOMRect(this.startOffset * PER_CHARACTER, 0, 0, 18);
      });
  };

  it('does not carry a peer across their own buffered edit', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.inputOf('block-1').textContent = 'hello';
    // The peer typed `XY` at the start of their copy. Their caret rides the
    // 100ms channel and is already past it; the text rides the 400ms one.
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);

    harness.layer.remoteEdit('block-1');
    harness.inputOf('block-1').textContent = 'XYhello';
    harness.layer.reposition();

    // Their published number already counts past their own `XY`. Shifting it
    // again by the same two characters counts their typing twice.
    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('20px');
  });

  it('still refuses to carry when a pass runs before the rewrite lands', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.inputOf('block-1').textContent = 'hello';
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);

    // The doc update is announced before `setData` rewrites the DOM, and a
    // pass rides an awareness change in between. Clearing the baseline at the
    // announcement alone would let that pass build a new one from the OLD
    // text, and the rewrite would then be carried after all.
    harness.layer.remoteEdit('block-1');
    harness.layer.reposition();
    harness.inputOf('block-1').textContent = 'XYhello';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('20px');
  });

  it('carries again once the remote rewrite has landed', () => {
    const harness = setup();

    stubPerCharacterLayout(harness);
    harness.inputOf('block-1').textContent = 'hello';
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);
    harness.layer.remoteEdit('block-1');
    harness.inputOf('block-1').textContent = 'XYhello';
    harness.layer.reposition();

    // The local user now types in front of them. A suspension that never
    // lifted would leave this peer stranded on their published number for the
    // rest of the session.
    harness.inputOf('block-1').textContent = 'ZZXYhello';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('40px');
  });

  it('leaves the carets in other blocks alone', () => {
    const harness = setup();

    harness.stubRect(harness.holderOf('block-2'), { left: 0, top: 0, height: 40 });
    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockImplementation(function measured(this: Range): DOMRect {
        return new DOMRect(this.startOffset * PER_CHARACTER, 0, 0, 18);
      });
    harness.layer.render([peer(1, { caret: at('block-2', 6) })]);

    harness.layer.remoteEdit('block-1');
    harness.inputOf('block-2').textContent = 'abchello world';
    harness.layer.reposition();

    expect(harness.caretsIn('block-2')[0]?.style.left).toBe('90px');
  });
});

/**
 * A prefix/suffix diff names ONE changed region. Two regions between two passes
 * needs nothing exotic — a third peer typing at one end of a paragraph while
 * the local user types at the other — and the offset then sits between them,
 * where no honest answer exists.
 *
 * A pass boundary is not an edit boundary: passes ride awareness renders and a
 * throttled reposition (selectionchange, ResizeObserver, `loadingdone`), none
 * of them synchronized to text changes.
 */
describe('caret layer — an edit it cannot read', () => {
  const PER_CHARACTER = 10;

  it('falls back to the published offset rather than parking a caret at the start', () => {
    const harness = setup();

    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 40 });
    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockImplementation(function measured(this: Range): DOMRect {
        return new DOMRect(this.startOffset * PER_CHARACTER, 0, 0, 18);
      });
    harness.inputOf('block-1').textContent = '0123456789';
    harness.layer.render([peer(1, { caret: at('block-1', 3) })]);

    // Two regions in one pass: `XX` at the start and `YY` before the last
    // three characters. The peer's offset straddles them, and the straddle
    // branch would park it at the start of the changed region — column 0, from
    // which no later insert can move it and no publish will correct an idle
    // peer.
    harness.inputOf('block-1').textContent = 'XX0123456YY789';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('30px');
  });

  it('keeps predicting after an edit it could not read', () => {
    const harness = setup();

    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 40 });
    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockImplementation(function measured(this: Range): DOMRect {
        return new DOMRect(this.startOffset * PER_CHARACTER, 0, 0, 18);
      });
    harness.inputOf('block-1').textContent = '0123456789';
    harness.layer.render([peer(1, { caret: at('block-1', 3) })]);
    harness.inputOf('block-1').textContent = 'XX0123456YY789';
    harness.layer.reposition();

    // Refusing once must not be absorbing: the next single-region edit is
    // readable again, and it counts from the text the refusal left behind.
    harness.inputOf('block-1').textContent = 'ZXX0123456YY789';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('40px');
  });
});

describe('caret layer — what a pass costs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    layers.splice(0).forEach((layer) => layer.clear());
    mounted.splice(0).forEach((element) => element.remove());
  });

  it('reads every caret before it writes any', () => {
    const harness = setup();
    const holders = [harness.holderOf('block-1'), harness.holderOf('block-2')];
    const drawnAtRead: number[] = [];

    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(() => {
      drawnAtRead.push(holders.reduce((sum, holder) => sum + holder.querySelectorAll(`[${CARET_ATTR}]`).length, 0));

      return new DOMRect(10, 0, 0, 18);
    });
    harness.layer.render([
      peer(1, { caret: at('block-1', 2) }),
      peer(2, { caret: at('block-2', 3) }),
      peer(3, { caret: at('block-1', 4) }),
    ]);

    // A read after a write lays the page out again, once per person.
    expect(drawnAtRead).toEqual([0, 0, 0]);
    expect(harness.caretsIn('block-1')).toHaveLength(2);
  });

  it('writes nothing when nothing moved', () => {
    const harness = setup();
    const peers = [peer(1, { caret: at('block-1', 2, 5) }), peer(2, { caret: at('block-2', 3) })];

    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10.123456789, 0, 0, 18));
    harness.layer.render(peers);

    const observer = new MutationObserver(() => undefined);

    [harness.holderOf('block-1'), harness.holderOf('block-2')].forEach((holder) => {
      observer.observe(holder, { attributes: true, childList: true, subtree: true });
    });
    harness.layer.render(peers);
    harness.layer.reposition();

    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
  });
});

describe('caret layer — a block far from the screen', () => {
  const observed = new Map<Element, () => void>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    observed.clear();
    vi.stubGlobal('IntersectionObserver', class {
      public constructor(private readonly callback: (entries: Array<{ isIntersecting: boolean; target: Element }>) => void) {}

      public observe(target: Element): void {
        observed.set(target, () => this.callback([{ isIntersecting: true, target }]));
      }

      public unobserve(target: Element): void {
        observed.delete(target);
      }

      public disconnect(): void {
        observed.clear();
      }
    });
  });

  afterEach(() => {
    layers.splice(0).forEach((layer) => layer.clear());
    mounted.splice(0).forEach((element) => element.remove());
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const farThenNear = (harness: Harness): (() => void) => {
    const holder = harness.holderOf('block-1');

    harness.stubRect(holder, { left: 0, top: 50_000, height: 40 });

    return () => {
      harness.stubRect(holder, { left: 0, top: 900, height: 40 });
      observed.get(holder)?.();
      vi.advanceTimersByTime(20);
    };
  };

  it('is neither measured inside nor written to', () => {
    const harness = setup();
    const range = vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 0, 18));

    farThenNear(harness);
    const before = harness.holderOf('block-1').outerHTML;

    harness.layer.render([peer(1, { name: 'Grace', caret: at('block-1', 2, 6) })]);

    expect(range).not.toHaveBeenCalled();
    expect(harness.holderOf('block-1').outerHTML).toBe(before);
  });

  it('gets its caret when it comes near', () => {
    const harness = setup();
    const comeNear = farThenNear(harness);

    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 900, 0, 18));
    harness.layer.render([peer(1, { name: 'Grace', caret: at('block-1', 2) })]);
    comeNear();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('10px');
  });

  it('gets it in the frame of the scroll, with no word from the observer', () => {
    const harness = setup();

    farThenNear(harness);
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 900, 0, 18));
    harness.layer.render([peer(1, { name: 'Grace', caret: at('block-1', 2) })]);
    document.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(20);
    expect(harness.caretsIn('block-1')).toHaveLength(0);

    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 300, height: 40 });
    document.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(20);
    expect(harness.caretsIn('block-1')).toHaveLength(1);
  });

  it('greets and rests on time, not when the reader gets there', () => {
    const harness = setup();
    const comeNear = farThenNear(harness);

    harness.layer.render([peer(1, { name: 'Grace', caret: at('block-1', 2) })]);
    vi.advanceTimersByTime(4000);
    comeNear();

    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(false);
    expect(harness.caretsIn('block-1')[0]?.hasAttribute(IDLE_ATTR)).toBe(true);
  });

  it('keeps the caret on its characters through an edit made while it was far', () => {
    const harness = setup();
    const comeNear = farThenNear(harness);

    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockImplementation(function measured(this: Range): DOMRect {
        return new DOMRect(this.startOffset * 10, 900, 0, 18);
      });
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);
    harness.inputOf('block-1').textContent = 'abchello world';
    harness.layer.reposition();
    comeNear();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('50px');
  });

  it('takes the caret off the block the peer left for a far one', () => {
    const harness = setup();

    farThenNear(harness);
    harness.layer.render([peer(1, { name: 'Grace', caret: at('block-2', 2) })]);
    harness.layer.render([peer(1, { name: 'Grace', caret: at('block-1', 2) })]);

    expect(harness.caretsIn('block-2')).toHaveLength(0);
    expect(harness.labelsIn('block-2')).toHaveLength(0);
  });

  it('waits for nobody once the peer left', () => {
    const harness = setup();

    farThenNear(harness);
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);
    expect(observed.size).toBe(1);
    harness.layer.render([]);

    expect(observed.size).toBe(0);
  });
});

/** Passes run once per frame, so text can change between a message and its draw. */
describe('caret layer — an edit between a message and its draw', () => {
  const measureByCharacter = (harness: Harness): void => {
    harness.stubRect(harness.holderOf('block-1'), { left: 0, top: 0, height: 40 });
    vi.spyOn(Range.prototype, 'getBoundingClientRect')
      .mockImplementation(function measured(this: Range): DOMRect {
        return new DOMRect(this.startOffset * 10, 0, 0, 18);
      });
  };

  afterEach(() => {
    vi.restoreAllMocks();
    layers.splice(0).forEach((layer) => layer.clear());
    mounted.splice(0).forEach((element) => element.remove());
  });

  it('carries the new position across what the local user typed', () => {
    const harness = setup();

    measureByCharacter(harness);
    harness.layer.render([peer(1, { caret: at('block-1', 2) })]);
    harness.layer.hear(1, at('block-1', 4));
    harness.inputOf('block-1').textContent = 'abchello world';
    // Another field of the same state changed; the caret did not move.
    harness.layer.hear(1, at('block-1', 4));
    harness.layer.render([peer(1, { caret: at('block-1', 4) })]);

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('70px');
  });

  it('does not carry it across the peer\'s own edit', () => {
    const harness = setup();

    measureByCharacter(harness);
    harness.layer.hear(1, at('block-1', 4));
    harness.layer.remoteEdit('block-1');
    harness.layer.render([peer(1, { caret: at('block-1', 4) })]);
    harness.inputOf('block-1').textContent = 'abchello world';
    harness.layer.reposition();

    expect(harness.caretsIn('block-1')[0]?.style.left).toBe('40px');
  });
});

describe('caret layer — messages while nothing is drawn', () => {
  /** A remote edit reads the text once for every position the layer holds. */
  const countHeld = (options: { leave: boolean }): number => {
    const reads = { count: 0 };
    const { layer } = setup({ onRead: () => {
      reads.count += 1;
    } });

    for (let clientId = 1; clientId <= 5000; clientId += 1) {
      layer.hear(clientId, at('block-1', 2));
      layer.remoteEdit('block-1');
      if (options.leave) {
        layer.forget([clientId]);
      }
    }
    reads.count = 0;
    layer.remoteEdit('block-1');

    return reads.count;
  };

  it('holds no more positions than people it can draw', () => {
    expect(countHeld({ leave: false })).toBe(MAX_PEERS);
  });

  it('holds nothing for people who left', () => {
    expect(countHeld({ leave: true })).toBe(0);
  });

  it('greets a person who left and came back before the draw', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(3500);
    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(false);

    harness.layer.forget([1]);
    harness.layer.hear(1, at('block-1', 3));
    harness.layer.render([peer(1)]);
    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(true);
  });

  it('gives a second greeting its full time', () => {
    const harness = setup();

    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(2000);
    harness.layer.forget([1]);
    harness.layer.render([peer(1)]);
    vi.advanceTimersByTime(2000);
    expect(harness.labelsIn('block-1')[0]?.hasAttribute(SHOWN_ATTR)).toBe(true);
  });
});
