import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TOOL_NAME } from '../../../../src/tools/list/constants';
import { ListMarkerCalculator, type BlocksAPI } from '../../../../src/tools/list/marker-calculator';
import { OrderedMarkerManager } from '../../../../src/tools/list/ordered-marker-manager';

interface Row {
  depth: number;
  style: string | null;
  start?: number;
}

const editorOf = (rows: Array<Row | null>): { api: BlocksAPI; markers: () => Array<string | null>; reads: () => number } => {
  const state = { reads: 0 };
  const blocks = rows.map((row, index) => {
    const holder = document.createElement('div');

    if (row !== null) {
      const style = row.style === null ? '' : `data-list-style="${row.style}"`;
      const start = row.start === undefined ? '' : `data-list-start="${row.start}"`;

      holder.innerHTML = `<div ${style} data-list-depth="${row.depth}" ${start}><span data-list-marker></span></div>`;
    }

    return { id: `b${index}`, name: row === null ? 'paragraph' : TOOL_NAME, holder };
  });

  return {
    api: {
      getBlockByIndex: (index) => {
        state.reads++;

        return blocks[index];
      },
      getBlockIndex: (id) => blocks.findIndex((block) => block.id === id),
      getBlocksCount: () => blocks.length,
      getCurrentBlockIndex: () => 0,
    },
    markers: () => blocks.map((block) => block.holder.querySelector('[data-list-marker]')?.textContent ?? null),
    reads: () => state.reads,
  };
};

/** The number each item gets when it counts back through its list on its own. */
const countedAlone = (api: BlocksAPI, rows: Array<Row | null>): Array<string | null> => {
  const calculator = new ListMarkerCalculator(api);

  return rows.map((row, index) => {
    if (row === null) {
      return null;
    }

    return row.style !== 'ordered' ? '' : (() => {
      const sibling = calculator.getSiblingIndex(index, row.depth, 'ordered');
      const start = calculator.getGroupStartValue(index, row.depth, sibling, 'ordered');

      return calculator.formatNumber(start + sibling, calculator.getVisualDepth(index, row.depth));
    })();
  });
};

const randomRows = (seed: number): Array<Row | null> => {
  const state = { value: seed * 7919 };
  const random = (): number => {
    state.value = (state.value * 16807) % 2147483647;

    return state.value / 2147483647;
  };

  return Array.from({ length: 80 }, () => (random() < 0.08 ? null : {
    depth: Math.floor(random() * 4),
    style: random() < 0.75 ? 'ordered' : ['unordered', 'checklist', null][Math.floor(random() * 3)],
    ...(random() < 0.15 ? { start: Math.floor(random() * 9) } : {}),
  }));
};

describe('OrderedMarkerManager numbering in one pass', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(Array.from({ length: 30 }, (_, index) => index + 1))('gives each item the number it would count alone (seed %i)', (seed) => {
    const rows = randomRows(seed);
    const editor = editorOf(rows);

    new OrderedMarkerManager(editor.api).updateAllMarkers();

    expect(editor.markers()).toEqual(countedAlone(editor.api, rows));
  });

  it('reads a long list a fixed number of times per item', () => {
    const rows = Array.from({ length: 400 }, () => ({ depth: 0, style: 'ordered' }));
    const editor = editorOf(rows);

    new OrderedMarkerManager(editor.api).updateAllMarkers();

    expect(editor.reads()).toBeLessThanOrEqual(rows.length * 2);
  });

  it('does not touch a marker that already shows the right number', () => {
    const editor = editorOf([{ depth: 0, style: 'ordered' }, { depth: 0, style: 'ordered' }]);
    const manager = new OrderedMarkerManager(editor.api);

    manager.updateAllMarkers();
    const write = vi.spyOn(Node.prototype, 'textContent', 'set');

    manager.updateAllMarkers();
    const writes = write.mock.calls.length;

    write.mockRestore();
    expect(writes).toBe(0);
  });
});
