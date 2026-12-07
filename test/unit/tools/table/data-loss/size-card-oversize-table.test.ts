import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, settle, viewTable, reflectContentEditable, type Booted } from './roundtrip-harness';

reflectContentEditable();

beforeAll(() => {
  // jsdom has no Web Animations API; full screen calls getAnimations on close.
  if (typeof (Element.prototype as { getAnimations?: unknown }).getAnimations !== 'function') {
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
  }
});

const COLOR = '#fbecdd';

/** Only cell (0,0) has text, so every other row and column is free to remove. */
const gridDoc = (rows: number, cols: number, colored: (r: number, c: number) => boolean): OutputData => {
  const ids = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => `c${r}_${c}`));

  return {
    blocks: [
      {
        id: 't',
        type: 'table',
        data: {
          withHeadings: false,
          withHeadingColumn: false,
          content: ids.map((row, r) => row.map((id, c) => (colored(r, c) ? { blocks: [id], color: COLOR } : { blocks: [id] }))),
        },
        content: ids.flat(),
      },
      ...ids.flatMap((row, r) => row.map((id, c) => ({ id, type: 'paragraph', parent: 't', data: { text: r === 0 && c === 0 ? 'x' : '' } }))),
    ] as OutputBlockData[],
  };
};

const get = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);

  if (el === null) {
    throw new Error(`no ${selector}`);
  }

  return el;
};

const shapeOf = (out: OutputData | undefined): { rows: number; cols: number } => {
  const grid = viewTable(out)?.grid ?? [];

  return { rows: grid.length, cols: grid[0]?.length ?? 0 };
};

const openSizeCard = (): void => {
  get('[data-blok-table-fullscreen-toggle]').click();
  get('[data-blok-table-fullscreen-size]').click();
};

const pressOnGrid = (key: string): void => {
  get('[data-blok-table-fullscreen-size-mode]').click();
  const grid = get('[data-blok-table-fullscreen-size-grid]');

  grid.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

describe('table full screen size card on a table bigger than its caps', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    document.body.innerHTML = '';
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('grid mode: ArrowRight on a 12-column table keeps every column and its color', async () => {
    booted = await boot(gridDoc(2, 12, (_r, c) => c === 11));
    openSizeCard();
    pressOnGrid('ArrowRight');
    await settle();

    const out = await booted.editor.save();

    expect(shapeOf(out).cols).toBeGreaterThanOrEqual(12);
    expect(viewTable(out)?.grid[0][11]?.color).toBe(COLOR);
  });

  it('grid mode: ArrowLeft on a 12-column table removes one column', async () => {
    booted = await boot(gridDoc(2, 12, () => false));
    openSizeCard();
    pressOnGrid('ArrowLeft');
    await settle();

    expect(shapeOf(await booted.editor.save()).cols).toBe(11);
  });

  it('grid mode: ArrowDown on a 12-row table keeps every row', async () => {
    booted = await boot(gridDoc(12, 2, r => r === 11));
    openSizeCard();
    pressOnGrid('ArrowDown');
    await settle();

    const out = await booted.editor.save();

    expect(shapeOf(out).rows).toBeGreaterThanOrEqual(12);
    expect(viewTable(out)?.grid[11]?.[0]?.color).toBe(COLOR);
  });

  it('opening the size card on a 120-row table and clicking away keeps all 120 rows', async () => {
    booted = await boot(gridDoc(120, 2, r => r === 119));
    openSizeCard();
    const [cols] = Array.from(document.querySelectorAll<HTMLInputElement>('[data-blok-table-fullscreen-size-editor] input'));

    cols.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    await settle();

    const out = await booted.editor.save();

    expect(viewTable(out)?.grid.length).toBe(120);
    expect(viewTable(out)?.grid[119]?.[0]?.color).toBe(COLOR);
  });

  it('applying the size card unchanged on a 2 × 120 table keeps all 120 rows', async () => {
    booted = await boot(gridDoc(120, 2, () => false));
    openSizeCard();
    get('[data-blok-table-fullscreen-size]').click();
    await settle();

    expect(shapeOf(await booted.editor.save()).rows).toBe(120);
  });

  it('a typed value above the cap still clamps to 100 on a small table', async () => {
    booted = await boot(gridDoc(2, 2, () => false));
    openSizeCard();
    const [, rows] = Array.from(document.querySelectorAll<HTMLInputElement>('[data-blok-table-fullscreen-size-editor] input'));

    rows.value = '150';
    rows.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();

    expect(shapeOf(await booted.editor.save()).rows).toBe(100);
  });
});
