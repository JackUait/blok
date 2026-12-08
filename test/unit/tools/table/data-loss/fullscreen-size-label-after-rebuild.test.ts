import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, settle, viewTable, reflectContentEditable, type Booted } from './roundtrip-harness';

reflectContentEditable();

beforeAll(() => {
  if (typeof (Element.prototype as { getAnimations?: unknown }).getAnimations !== 'function') {
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
  }
});

const doc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: {
        withHeadings: false,
        withHeadingColumn: false,
        content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]],
      },
      content: ['a', 'b', 'c', 'd'],
    },
    ...['a', 'b', 'c', 'd'].map(id => ({ id, type: 'paragraph', parent: 't', data: { text: 'x' } })),
  ] as OutputBlockData[],
});

const get = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);

  if (el === null) {
    throw new Error(`no ${sel}`);
  }

  return el;
};

const shapeOf = (out: OutputData | undefined): { rows: number; cols: number } => {
  const grid = viewTable(out)?.grid ?? [];

  return { rows: grid.length, cols: grid[0]?.length ?? 0 };
};

const insertRowBelowWithGrip = (holder: HTMLElement): void => {
  const grip = holder.querySelector<HTMLElement>('[data-blok-table-grip-row="0"]');

  grip?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
  Array.from(document.querySelectorAll<HTMLElement>('[data-blok-popover-item]'))
    .find(item => item.querySelector('[data-blok-popover-item-title]')?.textContent === 'Insert below')
    ?.click();
};

describe('table full screen size label after a rebuild', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('follows later grid changes after blocks.update rebuilt the table while open', async () => {
    booted = await boot(doc());
    get('[data-blok-table-fullscreen-toggle]').click();

    const saved = await booted.editor.save();
    const content = (saved?.blocks.find(b => b.id === 't')?.data as { content: unknown[][] }).content;

    await booted.editor.blocks.update('t', { content: [...content, [{ blocks: [] }, { blocks: [] }]] });
    await settle();

    insertRowBelowWithGrip(booted.holder);
    await settle();

    const shape = shapeOf(await booted.editor.save());

    expect(shape).toEqual({ rows: 4, cols: 2 });
    expect(get('[data-blok-table-fullscreen-size]').textContent).toBe(`${shape.cols} × ${shape.rows}`);
  });
});
