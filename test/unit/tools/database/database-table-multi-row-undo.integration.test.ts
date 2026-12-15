import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import type { API, OutputBlockData, OutputData } from '../../../../types';

/**
 * A drag of several checked table rows is one step: one undo puts every row
 * back (research/live-db-views-1.md, db-table-multi-row-drag).
 */
interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  history: { undo: () => void; redo: () => void };
}

const settle = (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 0);
});

const quiet = async (): Promise<void> => {
  await settle();
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => {
      requestAnimationFrame(() => resolve(undefined));
    });
  }
  await settle();
};

const ROWS = ['r1', 'r2', 'r3', 'r4', 'r5'];
const ROW_HEIGHT = 37;

const doc = (): OutputBlockData[] => [
  { id: 'p0', type: 'paragraph', data: { text: 'Above' } },
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: ROWS,
  },
  ...ROWS.map((id, i) => ({ id, type: 'database-row', parent: 'db', data: { properties: { t: id }, position: `a${i}` } })),
];

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const make = async (): Promise<TestEditor> => {
  editor = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: { paragraph: Paragraph, database: DatabaseTool, 'database-row': DatabaseRowTool },
    data: { blocks: doc() },
  } as never) as unknown as TestEditor;
  await editor.isReady;
  await quiet();

  return editor;
};

/** Row ids in saved manual order. */
const order = (saved: OutputData): string[] => saved.blocks
  .filter((block) => block.type === 'database-row')
  .sort((a, b) => (String(a.data.position) < String(b.data.position) ? -1 : 1))
  .map((block) => block.id ?? '');

/** Rows stack 37px apart in table order; jsdom measures nothing on its own. */
const layOutRows = (): void => {
  const original = Element.prototype.getBoundingClientRect;

  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const row = this.closest('[data-blok-database-table-row]');
    const id = row?.getAttribute('data-row-id');
    const index = id === null || id === undefined ? -1 : ROWS.indexOf(id);

    if (row === this && index >= 0) {
      const top = index * ROW_HEIGHT;

      return { top, bottom: top + ROW_HEIGHT, left: 0, right: 600, width: 600, height: ROW_HEIGHT, x: 0, y: top, toJSON: () => ({}) };
    }

    return original.call(this);
  });
};

const rowEl = (id: string): HTMLElement => {
  const el = holder?.querySelector<HTMLElement>(`[data-blok-database-table-row][data-row-id="${id}"]`);

  if (el === null || el === undefined) throw new Error(`no row ${id}`);

  return el;
};

const pointer = (type: string, y: number, target: EventTarget = document): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: 5, clientY: y, button: 0, buttons: 1, bubbles: true }));
};

describe('dragging several checked table rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    holder?.remove();
    vi.restoreAllMocks();
  });

  it('moves them together, and one undo puts them all back', async () => {
    const blok = await make();

    rowEl('r1').querySelector<HTMLElement>('[data-blok-database-table-row-checkbox]')?.click();
    rowEl('r2').querySelector<HTMLElement>('[data-blok-database-table-row-checkbox]')?.click();
    await quiet();
    layOutRows();

    const handle = rowEl('r1').querySelector('[data-blok-database-table-row-handle]');

    if (handle === null) throw new Error('no handle');
    pointer('pointerdown', 10, handle);
    pointer('pointermove', 60);
    // r5's top half: the slot between r4 and r5.
    pointer('pointermove', 4 * ROW_HEIGHT + 5);
    pointer('pointerup', 4 * ROW_HEIGHT + 5);
    await quiet();

    expect(order(await blok.save())).toEqual(['r3', 'r4', 'r1', 'r2', 'r5']);

    blok.history.undo();
    await quiet();

    const undone = await blok.save();

    expect(order(undone)).toEqual(ROWS);
    expect(undone.blocks.some((block) => block.id === 'p0')).toBe(true);
  }, 60_000);
});
