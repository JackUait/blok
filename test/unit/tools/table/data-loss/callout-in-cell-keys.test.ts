import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, type Booted } from './roundtrip-harness';

type B = OutputBlockData;

const p = (id: string, text: string, parent?: string): B =>
  ({ id, type: 'paragraph', data: { text }, ...(parent !== undefined ? { parent } : {}) });

const callout = (id: string, content: string[]): B =>
  ({ id, type: 'callout', parent: 't', data: { emoji: '', textColor: null, backgroundColor: null }, content });

const doc = (cellIds: string[], rest: B[]): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: cellIds }, { blocks: ['b'] }]] }, content: [...cellIds, 'b'] },
    ...rest,
    p('b', 'B', 't'),
    p('after', 'After'),
  ],
});

interface Internal { caret: { setToBlock: (id: string, position: string) => boolean } }

const isInternal = (value: unknown): value is Internal =>
  typeof value === 'object' && value !== null && 'caret' in value;

/** Sets the caret like a click does, then presses the key. */
const press = async (booted: Booted, id: string, key: 'Enter' | 'Backspace'): Promise<void> => {
  const holder = booted.holder.querySelector(`[data-blok-id="${id}"]`);
  const editable = [...(holder?.querySelectorAll('[contenteditable="true"]') ?? [])]
    .find(el => el.closest('[data-blok-id]') === holder);

  if (!(editable instanceof HTMLElement) || !isInternal(booted.editor)) {
    throw new Error(`no editable in ${id}`);
  }
  booted.editor.caret.setToBlock(id, 'start');
  editable.focus();
  const range = document.createRange();

  range.setStart(editable, 0);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', {
    key,
    code: key,
    keyCode: key === 'Enter' ? 13 : 8,
    bubbles: true,
    cancelable: true,
  }));
  await settle();
};

describe('a callout inside a table cell follows the same keys as at the root', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it('Backspace on the callout\'s only empty line turns the callout into a paragraph that keeps its cell slot', async () => {
    booted = await boot(doc(['co', 'z'], [callout('co', ['k1']), p('k1', '', 'co'), p('z', 'Z', 't')]), { dataModel: 'hierarchical' });

    await press(booted, 'k1', 'Backspace');

    const co = booted.editor.blocks.getById('co');
    const holder = booted.holder.querySelector('[data-blok-id="co"]');

    expect(co?.name).toBe('paragraph');
    expect(holder?.querySelectorAll('[contenteditable="true"]').length).toBeGreaterThan(0);
    expect(holder?.closest('[data-blok-table-cell-blocks]')).not.toBeNull();

    const saved = await booted.editor.save();
    const table = saved?.blocks.find(block => block.id === 't');

    expect(table?.data.content[0][0].blocks).toEqual(['co', 'z']);
  });

  it('Enter on the callout\'s empty last line leaves the callout into the same cell', async () => {
    booted = await boot(doc(['co', 'z'], [callout('co', ['k1', 'k2']), p('k1', 'K1', 'co'), p('k2', '', 'co'), p('z', 'Z', 't')]), { dataModel: 'hierarchical' });

    await press(booted, 'k2', 'Enter');

    const saved = await booted.editor.save();

    expect(saved?.blocks.find(block => block.id === 'co')?.content).toEqual(['k1']);
    expect(saved?.blocks.find(block => block.id === 'k2')?.parent).toBe('t');
    expect(saved?.blocks.find(block => block.id === 't')?.data.content[0][0].blocks).toEqual(['co', 'k2', 'z']);

    const k2 = booted.holder.querySelector('[data-blok-id="k2"]');
    const cell = booted.holder.querySelector('[data-blok-id="co"]')?.parentElement;

    expect(k2?.parentElement).toBe(cell);

    if (saved === undefined) {
      throw new Error('no saved data');
    }
    await booted.editor.render(saved);
    await settle();
    const again = await booted.editor.save();

    expect(again?.blocks.find(block => block.id === 't')?.data.content[0][0].blocks).toEqual(['co', 'k2', 'z']);
    expect(again?.blocks.find(block => block.id === 'co')?.content).toEqual(['k1']);
  });

  it('Backspace at the start of a toggle\'s first line in a cell moves the line out of the toggle into the same cell', async () => {
    booted = await boot(doc(['tg', 'z'], [
      { id: 'tg', type: 'toggle', parent: 't', data: { text: 'Tg', isOpen: true }, content: ['k1', 'k2'] },
      p('k1', 'K1', 'tg'),
      p('k2', 'K2', 'tg'),
      p('z', 'Z', 't'),
    ]), { dataModel: 'hierarchical' });

    await press(booted, 'k1', 'Backspace');

    const saved = await booted.editor.save();

    expect(saved?.blocks.find(block => block.id === 'k1')?.parent).toBe('t');
    expect(JSON.stringify(saved?.blocks.find(block => block.id === 'k1')?.data)).toContain('K1');
    expect(saved?.blocks.find(block => block.id === 't')?.data.content[0][0].blocks).toEqual(['tg', 'k1', 'z']);
    expect(booted.holder.querySelector('[data-blok-id="k1"]')?.parentElement)
      .toBe(booted.holder.querySelector('[data-blok-id="tg"]')?.parentElement);
  });

  it('Enter on the empty last line of a callout in the second cell keeps the exited line in that cell', async () => {
    booted = await boot({
      blocks: [
        { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['co'] }]] }, content: ['a', 'co'] },
        p('a', 'A', 't'),
        callout('co', ['k1', 'k2']),
        p('k1', 'K1', 'co'),
        p('k2', '', 'co'),
        p('after', 'After'),
      ],
    }, { dataModel: 'hierarchical' });

    await press(booted, 'k2', 'Enter');

    const saved = await booted.editor.save();
    const cells = saved?.blocks.find(block => block.id === 't')?.data.content[0];

    expect(cells?.[0].blocks).toEqual(['a']);
    expect(cells?.[1].blocks).toEqual(['co', 'k2']);
    expect(booted.holder.querySelector('[data-blok-id="k2"]')?.parentElement)
      .toBe(booted.holder.querySelector('[data-blok-id="co"]')?.parentElement);
  });
});
