import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../src/components/block';
import {
  blocksBetween,
  collectCrossBlockSubRanges,
  focusEdgeForPointer,
  getEditingHost,
  hasCrossHostSelectionWithin,
  nearestRowIndex,
  resolveCrossBlockTextSelection,
  snapDragPoints,
  splitRangeByEditingHost,
  textRangeDeletePlan
} from '../../../../src/components/selection/cross-block-range';

type Fixture = {
  root: HTMLElement;
  hosts: HTMLElement[];
};

/**
 * Three sibling editing hosts inside one non-editable root — the shape of a
 * Blok document, where every block renders its own contenteditable.
 * @param texts - text content for each host
 */
const buildHosts = (texts: string[]): Fixture => {
  const root = document.createElement('div');

  const hosts = texts.map((text) => {
    const wrapper = document.createElement('div');
    const host = document.createElement('div');

    host.setAttribute('contenteditable', 'true');
    host.textContent = text;
    wrapper.appendChild(host);
    root.appendChild(wrapper);

    return host;
  });

  document.body.appendChild(root);

  return { root,
    hosts };
};

const textNodeOf = (host: HTMLElement): Text => {
  const node = host.firstChild;

  if (!(node instanceof Text)) {
    throw new Error('Host has no text node');
  }

  return node;
};

const rangeAcross = (from: HTMLElement, fromOffset: number, to: HTMLElement, toOffset: number): Range => {
  const range = document.createRange();

  range.setStart(textNodeOf(from), fromOffset);
  range.setEnd(textNodeOf(to), toOffset);

  return range;
};

const selectRange = (range: Range): void => {
  const selection = window.getSelection();

  selection?.removeAllRanges();
  selection?.addRange(range);
};

const createBlockStub = (id: string, parentId: string | null): Block => {
  return {
    id,
    parentId,
    name: 'paragraph',
  } as unknown as Block;
};

describe('cross-block-range', () => {
  let fixture: Fixture;

  beforeEach(() => {
    fixture = buildHosts([ 'First block text', 'Second block text', 'Third block text' ]);
  });

  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    fixture.root.remove();
  });

  describe('getEditingHost', () => {
    it('resolves a text node to its contenteditable ancestor', () => {
      expect(getEditingHost(textNodeOf(fixture.hosts[0]))).toBe(fixture.hosts[0]);
    });

    it('returns null outside any editing host', () => {
      expect(getEditingHost(fixture.root)).toBeNull();
    });

    it('returns null for a missing node', () => {
      expect(getEditingHost(null)).toBeNull();
    });
  });

  describe('splitRangeByEditingHost', () => {
    it('clamps each host to its share of a spanning range', () => {
      const slices = splitRangeByEditingHost(rangeAcross(fixture.hosts[0], 6, fixture.hosts[2], 6));

      expect(slices.map((slice) => slice.range.toString())).toStrictEqual([
        'block text',
        'Second block text',
        'Third ',
      ]);
    });

    it('marks only the fully covered hosts as whole', () => {
      const slices = splitRangeByEditingHost(rangeAcross(fixture.hosts[0], 6, fixture.hosts[2], 6));

      expect(slices.map((slice) => slice.coversWholeInput)).toStrictEqual([ false, true, false ]);
    });

    it('returns the single host for a range inside one block', () => {
      const slices = splitRangeByEditingHost(rangeAcross(fixture.hosts[1], 0, fixture.hosts[1], 6));

      expect(slices).toHaveLength(1);
      expect(slices[0].input).toBe(fixture.hosts[1]);
    });

    /**
     * A drag ending at offset 0 of the next block selects the block break but
     * none of that block's characters. The host is kept with a zero-length
     * share: dropping it would make the selection resolve as single-block and
     * the break the delete has to consume would be lost.
     */
    it('keeps a host the range only touches, with a zero-length share', () => {
      const slices = splitRangeByEditingHost(rangeAcross(fixture.hosts[0], 6, fixture.hosts[2], 0));

      expect(slices.map((slice) => slice.input)).toStrictEqual(fixture.hosts);
      expect(slices[2].range.toString()).toBe('');
    });

    /**
     * A mouse drag or Shift+arrow in Chromium puts the ends inside the text
     * nodes, not on the host itself. Every character is still selected.
     */
    it('marks a host as whole when the range covers all of its text from inside its text nodes', () => {
      const slices = splitRangeByEditingHost(rangeAcross(fixture.hosts[0], 0, fixture.hosts[2], 'Third block text'.length));

      expect(slices.map((slice) => slice.coversWholeInput)).toStrictEqual([ true, true, true ]);
    });
  });

  describe('resolveCrossBlockTextSelection', () => {
    const blockOf = (node: Node): Block | undefined => {
      const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
      const host = element?.closest('[contenteditable="true"]');
      const index = host === null || host === undefined ? -1 : fixture.hosts.indexOf(host as HTMLElement);

      return index === -1 ? undefined : createBlockStub(`block-${index}`, null);
    };

    it('returns null when the selection is collapsed', () => {
      selectRange(rangeAcross(fixture.hosts[0], 3, fixture.hosts[0], 3));

      expect(resolveCrossBlockTextSelection(fixture.root, blockOf)).toBeNull();
    });

    it('returns null when the selection stays inside one block', () => {
      selectRange(rangeAcross(fixture.hosts[0], 0, fixture.hosts[0], 5));

      expect(resolveCrossBlockTextSelection(fixture.root, blockOf)).toBeNull();
    });

    it('reports the per-block slices of a spanning selection', () => {
      selectRange(rangeAcross(fixture.hosts[0], 6, fixture.hosts[2], 6));

      const resolved = resolveCrossBlockTextSelection(fixture.root, blockOf);

      expect(resolved?.subRanges.map((sub) => sub.range.toString())).toStrictEqual([
        'block text',
        'Second block text',
        'Third ',
      ]);
      expect(resolved?.startBlock.id).toBe('block-0');
      expect(resolved?.endBlock.id).toBe('block-2');
    });

    it('returns null when the selection lies outside the given root', () => {
      const other = buildHosts([ 'Outside one', 'Outside two' ]);

      selectRange(rangeAcross(other.hosts[0], 1, other.hosts[1], 2));

      expect(resolveCrossBlockTextSelection(fixture.root, blockOf)).toBeNull();

      other.root.remove();
    });
  });

  describe('collectCrossBlockSubRanges', () => {
    it('skips hosts whose block cannot be resolved', () => {
      const onlyFirst = (node: Node): Block | undefined => {
        const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;

        return element === fixture.hosts[0] ? createBlockStub('block-0', null) : undefined;
      };

      const subRanges = collectCrossBlockSubRanges(
        rangeAcross(fixture.hosts[0], 6, fixture.hosts[2], 6),
        fixture.root,
        onlyFirst
      );

      expect(subRanges).toHaveLength(1);
      expect(subRanges[0].block.id).toBe('block-0');
    });
  });

  describe('hasCrossHostSelectionWithin', () => {
    it('is true for a selection spanning two hosts of the root', () => {
      selectRange(rangeAcross(fixture.hosts[0], 6, fixture.hosts[1], 2));

      expect(hasCrossHostSelectionWithin(fixture.root)).toBe(true);
    });

    it('is false for a selection confined to one host', () => {
      selectRange(rangeAcross(fixture.hosts[0], 0, fixture.hosts[0], 5));

      expect(hasCrossHostSelectionWithin(fixture.root)).toBe(false);
    });

    it('is false for a collapsed selection', () => {
      selectRange(rangeAcross(fixture.hosts[0], 2, fixture.hosts[0], 2));

      expect(hasCrossHostSelectionWithin(fixture.root)).toBe(false);
    });
  });

  describe('nearestRowIndex', () => {
    const rows = [
      { top: 100, bottom: 130 },
      { top: 140, bottom: 170 },
      { top: 170, bottom: 200 },
    ];

    it('picks the row holding the pointer', () => {
      expect(nearestRowIndex(rows, 100)).toBe(0);
      expect(nearestRowIndex(rows, 169)).toBe(1);
      expect(nearestRowIndex(rows, 170)).toBe(2);
    });

    it('clamps a pointer above the first row to the first row', () => {
      expect(nearestRowIndex(rows, 10)).toBe(0);
    });

    it('clamps a pointer below the last row to the last row', () => {
      expect(nearestRowIndex(rows, 200)).toBe(2);
      expect(nearestRowIndex(rows, 900)).toBe(2);
    });

    it('picks the closer row for a pointer in the gap between two rows', () => {
      expect(nearestRowIndex(rows, 133)).toBe(0);
      expect(nearestRowIndex(rows, 137)).toBe(1);
    });

    it('skips rows with no height, like the children of a collapsed toggle', () => {
      const withHidden = [
        { top: 0, bottom: 0 },
        { top: 100, bottom: 130 },
        { top: 0, bottom: 0 },
      ];

      expect(nearestRowIndex(withHidden, 5)).toBe(1);
      expect(nearestRowIndex(withHidden, 500)).toBe(1);
    });

    it('is -1 when no row has a height', () => {
      expect(nearestRowIndex([{ top: 0, bottom: 0 }], 5)).toBe(-1);
    });
  });

  describe('focusEdgeForPointer', () => {
    /**
     * jsdom lays nothing out, so every box is stated outright.
     * @param top - the box's top edge
     * @param bottom - the box's bottom edge
     */
    const inputSpanning = (top: number, bottom: number): HTMLElement => {
      const input = document.createElement('div');

      input.getBoundingClientRect = (): DOMRect => new DOMRect(0, top, 200, bottom - top);

      return input;
    };

    it('snaps to the start when the pointer is above the block', () => {
      const first = inputSpanning(100, 130);
      const last = inputSpanning(140, 170);

      expect(focusEdgeForPointer(first, last, 99, true)).toStrictEqual({ input: first,
        atEnd: false });
    });

    it('snaps to the end when the pointer is below the block', () => {
      const first = inputSpanning(100, 130);
      const last = inputSpanning(140, 170);

      expect(focusEdgeForPointer(first, last, 171, false)).toStrictEqual({ input: last,
        atEnd: true });
    });

    it('ignores the drag direction whenever the pointer is outside the block', () => {
      const first = inputSpanning(100, 130);
      const last = inputSpanning(140, 170);

      expect(focusEdgeForPointer(first, last, 99, false).atEnd).toBe(false);
      expect(focusEdgeForPointer(first, last, 171, true).atEnd).toBe(true);
    });

    it('falls back to the drag direction beside the block, where no edge is nearer', () => {
      const first = inputSpanning(100, 130);
      const last = inputSpanning(140, 170);

      expect(focusEdgeForPointer(first, last, 150, true)).toStrictEqual({ input: last,
        atEnd: true });
      expect(focusEdgeForPointer(first, last, 150, false)).toStrictEqual({ input: first,
        atEnd: false });
    });
  });

  describe('blocksBetween', () => {
    /**
     * Mirrors a table cell: two lines nested under a container, with the
     * container itself sitting in the same flat list. Walking flat indices, or
     * lifting to a common ancestor, would return the CONTAINER here — and a
     * caller deleting "everything between" would delete the cell's own block.
     */
    const container = createBlockStub('table', null);
    const lineOne = createBlockStub('line-1', 'table');
    const lineTwo = createBlockStub('line-2', 'table');
    const lineThree = createBlockStub('line-3', 'table');
    const after = createBlockStub('after', null);
    const blocks = [ container, lineOne, lineTwo, lineThree, after ];

    it('returns the siblings strictly between two same-parent blocks', () => {
      expect(blocksBetween(blocks, lineOne, lineThree)).toStrictEqual([ lineTwo ]);
    });

    it('never returns the container the endpoints are nested in', () => {
      expect(blocksBetween(blocks, lineOne, lineThree)).not.toContain(container);
    });

    it('is empty for adjacent siblings', () => {
      expect(blocksBetween(blocks, lineOne, lineTwo)).toStrictEqual([]);
    });

    it('is direction-agnostic', () => {
      expect(blocksBetween(blocks, lineThree, lineOne)).toStrictEqual([ lineTwo ]);
    });

    it('is empty when the endpoints have different parents', () => {
      expect(blocksBetween(blocks, lineOne, after)).toStrictEqual([]);
    });
  });

  describe('textRangeDeletePlan: a range between a line and a table cell (lab 3, card 3)', () => {
    const planBlock = (id: string, parentId: string | null, name = 'paragraph'): Block => ({
      id,
      parentId,
      name,
      holder: document.createElement('div'),
      isAnnotation: false,
      tool: { ownsChildren: name === 'table' || name === 'database', isLayout: false },
    }) as unknown as Block;
    const ids = (blocks: Block[] | undefined): string[] | undefined => blocks?.map((block) => block.id);

    const above = planBlock('a', null);
    const middle = planBlock('b', null);
    const table = planBlock('tbl', null, 'table');
    const cells = ['x1', 'x2', 'x3'].map((id) => planBlock(id, 'tbl'));
    const below = planBlock('z', null);
    const blocks = [above, middle, table, ...cells, below];

    it('line above into a cell: the ends keep what is left, the table and its other cells stay', () => {
      const plan = textRangeDeletePlan(blocks, above, cells[2]);

      expect(plan?.mode).toBe('split');
      expect(ids(plan?.inside)).toEqual(['b']);
    });

    it('a cell to the line below, either direction: split, nothing between is removed', () => {
      expect(textRangeDeletePlan(blocks, cells[0], below)).toEqual({ mode: 'split', inside: [] });
      expect(textRangeDeletePlan(blocks, below, cells[0])).toEqual({ mode: 'split', inside: [] });
    });

    it('the lines of an end\'s own cell that the range covers go; the cell\'s end line and other cells stay', () => {
      const cellOf = (...lines: Block[]): void => {
        const cell = document.createElement('div');

        cell.setAttribute('data-blok-table-cell', '');
        lines.forEach((line) => cell.appendChild(line.holder));
      };
      const top = planBlock('a', null);
      const grid = planBlock('tbl', null, 'table');
      const [x1, x1b, x1c, x2, x2b] = ['x1', 'x1b', 'x1c', 'x2', 'x2b'].map((id) => planBlock(id, 'tbl'));
      const bottom = planBlock('z', null);
      const all = [top, grid, x1, x1b, x1c, x2, x2b, bottom];

      cellOf(x1, x1b, x1c);
      cellOf(x2, x2b);

      // Line above -> the third line of the first cell, and -> the second line of the second cell.
      expect(ids(textRangeDeletePlan(all, top, x1c)?.inside)).toEqual(['x1', 'x1b']);
      expect(ids(textRangeDeletePlan(all, top, x2b)?.inside)).toEqual(['x2']);
      // A cell's first line -> the line below, either direction.
      expect(ids(textRangeDeletePlan(all, x1, bottom)?.inside)).toEqual(['x1b', 'x1c']);
      expect(ids(textRangeDeletePlan(all, bottom, x2)?.inside)).toEqual(['x2b']);
      expect(textRangeDeletePlan(all, top, x1c)?.mode).toBe('split');
    });

    it('cells of two tables, or an end under a database: the keys do nothing', () => {
      const other = planBlock('tb2', null, 'table');
      const otherCell = planBlock('y1', 'tb2');
      const database = planBlock('db', null, 'database');
      const row = planBlock('r1', 'db');
      const all = [...blocks, other, otherCell, database, row];

      expect(textRangeDeletePlan(all, cells[0], otherCell)?.mode).toBe('none');
      expect(textRangeDeletePlan(all, below, row)?.mode).toBe('none');
    });
  });
});

describe('snapDragPoints', () => {
  const host = (text: string): { el: HTMLElement; node: Text } => {
    const el = document.createElement('div');

    el.setAttribute('contenteditable', 'true');
    el.textContent = text;
    document.body.appendChild(el);

    return { el, node: el.firstChild as Text };
  };

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('leaves a plain drag on the characters', () => {
    const a = host('some words');
    const b = host('Second paragraph');
    const snapped = snapDragPoints({ node: a.node, offset: 1 }, { node: b.node, offset: 10 }, 'character');

    expect(snapped.anchor.offset).toBe(1);
    expect(snapped.focus.offset).toBe(10);
  });

  it('a word drag ends on whole words: forward from the word start to the end of the word under the pointer', () => {
    const a = host('First paragraph with some words to drag.');
    const b = host('Second paragraph here.');
    const snapped = snapDragPoints({ node: a.node, offset: 22 }, { node: b.node, offset: 10 }, 'word');

    expect(snapped.anchor).toEqual({ node: a.node, offset: 21 });
    expect(snapped.focus).toEqual({ node: b.node, offset: 16 });
  });

  it('a backward word drag keeps the whole pressed word and starts at the word under the pointer', () => {
    const a = host('Second paragraph here.');
    const b = host('First paragraph with some words to drag.');
    const snapped = snapDragPoints({ node: b.node, offset: 21 }, { node: a.node, offset: 10 }, 'word');

    expect(snapped.anchor).toEqual({ node: b.node, offset: 25 });
    expect(snapped.focus).toEqual({ node: a.node, offset: 7 });
  });

  it('a block drag takes whole blocks', () => {
    const a = host('First paragraph.');
    const b = host('Second paragraph here.');
    const text = (from: { node: Node; offset: number }, to: { node: Node; offset: number }): string => {
      const range = document.createRange();

      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);

      return range.toString();
    };
    const forward = snapDragPoints({ node: a.node, offset: 5 }, { node: b.node, offset: 3 }, 'block');

    expect(text(forward.anchor, forward.focus)).toBe('First paragraph.Second paragraph here.');

    const backward = snapDragPoints({ node: b.node, offset: 3 }, { node: a.node, offset: 5 }, 'block');

    expect(text(backward.focus, backward.anchor)).toBe('First paragraph.Second paragraph here.');
  });
});

describe('splitRangeByEditingHost in a long document', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('looks only at the hosts between the two ends', () => {
    const { root, hosts } = buildHosts(Array.from({ length: 80 }, (_, index) => `line ${index}`));
    const range = rangeAcross(hosts[30], 2, hosts[33], 3);
    const asked = vi.spyOn(range, 'intersectsNode');

    expect(splitRangeByEditingHost(range, root).map(({ input }) => input)).toEqual(hosts.slice(30, 34));
    expect(asked.mock.calls.length).toBeLessThan(8);
  });

  it('tells that a selection covers several blocks without going through them', () => {
    const { root, hosts } = buildHosts(Array.from({ length: 80 }, (_, index) => `line ${index}`));
    const blockOf = vi.fn((node: Node): Block => createBlockStub(String(hosts.findIndex((host) => host.contains(node))), null));

    selectRange(rangeAcross(hosts[2], 1, hosts[77], 3));

    const asked = vi.spyOn(Range.prototype, 'intersectsNode');
    const resolved = resolveCrossBlockTextSelection(root, blockOf);

    expect(resolved?.startBlock.id).toBe('2');
    expect(resolved?.endBlock.id).toBe('77');
    expect(asked).not.toHaveBeenCalled();
    expect(blockOf.mock.calls.length).toBeLessThan(5);
    expect(resolved?.subRanges.map(({ input }) => input)).toEqual(hosts.slice(2, 78));
  });

  it('keeps the blocks it read first, for an edit that changes the page', () => {
    const { root, hosts } = buildHosts(['one', 'two', 'three']);
    const blocks = hosts.map((_, index) => createBlockStub(String(index), null));

    selectRange(rangeAcross(hosts[0], 1, hosts[2], 3));

    const resolved = resolveCrossBlockTextSelection(root, (node) => blocks[hosts.findIndex((host) => host.contains(node))]);
    const read = resolved?.subRanges;

    hosts[1].remove();

    expect(resolved?.subRanges).toBe(read);
    expect(read).toHaveLength(3);
  });

  it('covers both blocks when one end only touches its text', () => {
    const { root, hosts } = buildHosts(['one', 'two']);

    selectRange(rangeAcross(hosts[0], 3, hosts[1], 2));

    const resolved = resolveCrossBlockTextSelection(root, (node) => createBlockStub(hosts[0].contains(node) ? '0' : '1', null));

    expect(resolved?.subRanges.map(({ input }) => input)).toEqual(hosts);
  });

  it('keeps hosts that hold another host, on either end', () => {
    const { root, hosts } = buildHosts(['before', 'outer ', 'middle', 'last ', 'after']);
    const nest = (host: HTMLElement): HTMLElement => {
      const inner = document.createElement('div');

      inner.setAttribute('contenteditable', 'true');
      inner.textContent = 'inner';
      host.appendChild(inner);

      return inner;
    };
    const [startInner, endInner] = [nest(hosts[1]), nest(hosts[3])];
    const range = document.createRange();

    range.setStart(textNodeOf(startInner), 1);
    range.setEnd(hosts[3], hosts[3].childNodes.length);

    expect(splitRangeByEditingHost(range, root).map(({ input }) => input))
      .toEqual([hosts[1], startInner, hosts[2], hosts[3], endInner]);
  });
});
