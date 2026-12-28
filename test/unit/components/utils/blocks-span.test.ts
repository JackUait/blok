import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { Block } from '../../../../src/components/block';
import { noteStructureChange, registerBlockArray } from '../../../../src/components/utils/block-structure';
import { BlocksSpan } from '../../../../src/components/utils/blocks-span';

/** A line from x 200 to 1000, and a table whose first row reaches to `end.x`. A cell holds a second, wider table. */
const page = (): { blocks: Block[]; line: Mock; inCell: Mock; end: { x: number }; inner: { x: number }; scroller: HTMLElement } => {
  const end = { x: 1400 };
  const inner = { x: 1100 };
  const block = (id: string, parentId: string | null, inside: Element): { block: Block; measure: Mock } => {
    const holder = document.createElement('div');
    const measure = vi.fn(() => new DOMRect(200, 0, 800, 40));

    holder.setAttribute('data-blok-element', '');
    holder.getBoundingClientRect = measure;
    inside.appendChild(holder);

    return { block: { id, parentId, holder, tool: { ownsChildren: id === 't' } } as unknown as Block, measure };
  };
  const table = (inside: Element, reach: { x: number }): Element => {
    const root = inside.appendChild(document.createElement('div'));
    const row = root.appendChild(document.createElement('div'));
    const cell = row.appendChild(document.createElement('div'));

    root.setAttribute('data-blok-table-root', '');
    row.setAttribute('data-blok-table-row', '');
    row.getBoundingClientRect = (): DOMRect => new DOMRect(200, 40, reach.x - 200, 40);
    cell.setAttribute('data-blok-table-cell-blocks', '');

    return cell;
  };
  const line = block('p', null, document.body);
  const outer = block('t', null, document.body);
  const cell = table(outer.block.holder, end);
  const inCell = block('c', 't', cell);

  table(inCell.block.holder, inner);
  const blocks = [line.block, outer.block, inCell.block];

  registerBlockArray(blocks);
  noteStructureChange();

  return { blocks, line: line.measure, inCell: inCell.measure, end, inner, scroller: outer.block.holder };
};

const EDITOR = new DOMRect(200, 0, 800, 400);

describe('BlocksSpan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('counts the row of a wide table, and measures no block in a cell', () => {
    const { blocks, inCell } = page();
    const span = new BlocksSpan();

    expect(span.of(blocks, EDITOR)).toEqual({ left: 200, right: 1400 });
    expect(inCell).not.toHaveBeenCalled();
    span.forget();
  });

  it('counts the row of a table inside a cell', () => {
    const { blocks, inner } = page();
    const span = new BlocksSpan();

    inner.x = 1700;
    expect(span.of(blocks, EDITOR).right).toBe(1700);
    span.forget();
  });

  it('measures once, and moves with the editor', () => {
    const { blocks, line } = page();
    const span = new BlocksSpan();

    span.of(blocks, EDITOR);
    expect(span.of(blocks, new DOMRect(150, -90, 800, 400))).toEqual({ left: 150, right: 1350 });
    expect(line).toHaveBeenCalledTimes(1);
    span.forget();
  });

  it('measures again after a scroll inside a block, a change of the block list or another width', () => {
    const { blocks, line, end, scroller } = page();
    const span = new BlocksSpan();

    span.of(blocks, EDITOR);
    end.x = 1500;
    scroller.dispatchEvent(new Event('scroll'));
    expect(span.of(blocks, EDITOR).right).toBe(1500);
    noteStructureChange();
    span.of(blocks, EDITOR);
    span.of(blocks, new DOMRect(200, 0, 700, 400));
    expect(line).toHaveBeenCalledTimes(4);
    document.dispatchEvent(new Event('scroll'));
    span.of(blocks, new DOMRect(200, 0, 700, 400));
    expect(line).toHaveBeenCalledTimes(4);
    span.forget();
  });
});
