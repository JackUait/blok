import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

type B = OutputBlockData;

const p = (id: string, text: string, parent?: string): B => ({ id, type: 'paragraph', data: { text }, ...(parent !== undefined ? { parent } : {}) });

const table = (cellIds: string[]): B => ({
  id: 't',
  type: 'table',
  data: { withHeadings: false, content: [[{ blocks: cellIds }, { blocks: ['b'] }]] },
  content: [...cellIds, 'b'],
});

const toggleDoc = (): OutputData => ({ blocks: [
  table(['tg', 'z']),
  { id: 'tg', type: 'toggle', parent: 't', data: { text: 'Tog' }, content: ['k1', 'k2'] },
  p('k1', 'K1', 'tg'), p('k2', 'K2', 'tg'), p('z', 'Z', 't'), p('b', 'B', 't'), p('after', 'After'),
] });

const calloutDoc = (): OutputData => ({ blocks: [
  table(['co', 'z']),
  { id: 'co', type: 'callout', parent: 't', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['k1', 'k2'] },
  p('k1', 'K1', 'co'), p('k2', 'K2', 'co'), p('z', 'Z', 't'), p('b', 'B', 't'), p('after', 'After'),
] });

const lastToggleDoc = (): OutputData => ({ blocks: [
  table(['a', 'tg']),
  p('a', 'A', 't'),
  { id: 'tg', type: 'toggle', parent: 't', data: { text: 'T' }, content: ['kid'] },
  p('kid', 'kid', 'tg'), p('b', 'B', 't'), p('after', 'After'),
] });

const firstCellDom = (booted: Booted): string[] =>
  [...(booted.holder.querySelector('[data-blok-table-cell-blocks]')?.querySelectorAll('[data-blok-id]') ?? [])]
    .map(el => el.getAttribute('data-blok-id') ?? '');

describe('deleting a toggle or callout that sits in a table cell', () => {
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

  it.each([
    { name: 'toggle', make: toggleDoc, container: 'tg' },
    { name: 'callout', make: calloutDoc, container: 'co' },
  ])('keeps the lines of a deleted $name in its cell through read-only and back', async ({ make, container }) => {
    booted = await boot(make(), { dataModel: 'hierarchical' });

    await booted.editor.blocks.delete(booted.editor.blocks.getBlockIndex(container));
    await settle();
    expect(firstCellDom(booted)).toEqual(['k1', 'k2', 'z']);

    await booted.editor.readOnly.toggle(true);
    await settle();
    expect(firstCellDom(booted)).toEqual(['k1', 'k2', 'z']);

    await booted.editor.readOnly.toggle(false);
    await settle();
    const view = viewTable(await booted.editor.save());

    expect(view?.grid[0][0].texts).toEqual(['paragraph:K1', 'paragraph:K2', 'paragraph:Z']);
    expect(view?.rootTexts).toEqual(['paragraph:After']);
  });

  it('keeps the child of a deleted last-line toggle in its cell through read-only and back', async () => {
    booted = await boot(lastToggleDoc(), { dataModel: 'hierarchical' });

    await booted.editor.blocks.delete(booted.editor.blocks.getBlockIndex('tg'), false);
    await settle();
    expect(viewTable(await booted.editor.save())?.grid[0][0].texts).toEqual(['paragraph:A', 'paragraph:kid']);

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();
    const view = viewTable(await booted.editor.save());

    expect(view?.grid[0][0].texts).toEqual(['paragraph:A', 'paragraph:kid']);
    expect(view?.rootTexts).toEqual(['paragraph:After']);
  });
});
