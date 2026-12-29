import { afterEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../src/components/core';
import { DocumentStore } from '../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../src/components/modules/yjs/serializer';
import { Database, DatabaseRow, Paragraph } from '../../../../src/tools';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { OutputData } from '../../../../types';

const DRAWN = 50;
const EDITED = 3;
const booted: Array<{ core: Core; holder: HTMLDivElement }> = [];

/** More rows than one load of the table draws. */
const seed = (): OutputData => ({
  blocks: [
    {
      id: 'db',
      type: 'database',
      data: {
        schema: [
          { id: 't', name: 'Title', type: 'title', position: 'a0' },
          { id: 'n', name: 'Note', type: 'text', position: 'a1' },
        ],
        views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], loadLimit: DRAWN }],
        activeViewId: 'v',
      },
      content: Array.from({ length: DRAWN + 10 }, (_value, i) => `r${i}`),
    },
    ...Array.from({ length: DRAWN + 10 }, (_value, i) => ({
      id: `r${i}`,
      type: 'database-row',
      parent: 'db',
      data: { position: `a${String(i).padStart(3, '0')}`, title: `Row ${i}`, properties: { t: `Row ${i}`, n: `Note ${i}` } },
    })),
  ],
});

const settled = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 60);
});

const boot = async (): Promise<{ Blok: BlokModules; holder: HTMLElement }> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const core = new Core({
    holder,
    dataModel: 'hierarchical',
    tools: { paragraph: { class: Paragraph }, database: { class: Database }, 'database-row': { class: DatabaseRow } },
    data: seed(),
  });

  booted.push({ core, holder });
  await core.isReady;
  await settled();

  return { Blok: core.moduleInstances, holder };
};

const rows = (holder: HTMLElement): HTMLElement[] => [...holder.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')];

const need = <Found>(found: Found | null | undefined, what: string): Found => {
  if (found === null || found === undefined) throw new Error(`no ${what}`);

  return found;
};

const cellOf = (holder: HTMLElement, row: number, property: string): HTMLElement =>
  need(rows(holder)[row]?.querySelector<HTMLElement>(`[role="gridcell"][data-property-id="${property}"]`), `cell ${property} in row ${row}`);

const press = (target: Element, key: string): boolean => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

const fieldOf = (holder: HTMLElement): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-blok-database-cell-editor] input, [data-blok-database-cell-editor] textarea, [data-blok-database-cell-editor] [contenteditable="true"]')
  ?? holder.querySelector<HTMLElement>('[role="gridcell"] input, [role="gridcell"] textarea, [role="gridcell"] [contenteditable="true"]');

const openField = async (holder: HTMLElement, row: number): Promise<HTMLElement> => {
  cellOf(holder, row, 'n').click();
  await settled();

  return need(fieldOf(holder), 'open field');
};

const fill = (field: HTMLElement, text: string): void => {
  const input = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null;

  if (input !== null) input.value = text;
  else field.replaceChildren(text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

/** The numbers of the drawn rows that are other elements than before. */
const replaced = (before: HTMLElement[], after: HTMLElement[]): number[] =>
  before.flatMap((el, i) => (after[i] === el ? [] : [i]));

/** Another person's copy of the document writes one note. */
const writeElsewhere = (Blok: BlokModules, rowId: string, note: string): void => {
  const peer = new DocumentStore(new YBlockSerializer());

  peer.applyRemoteUpdate(Blok.YjsManager.encodeStateAsUpdate(peer.getStateVector()));
  expect(peer.updateBlockData(rowId, 'properties', { t: `Row ${rowId.slice(1)}`, n: note })).toBe(true);
  Blok.YjsManager.applyRemoteUpdate(peer.encodeStateAsUpdate(Blok.YjsManager.getStateVector()), peer);
};

const destroyQuietly = (module: unknown): void => {
  const destroy = typeof module === 'object' && module !== null && 'destroy' in module ? module.destroy : undefined;

  try {
    if (typeof destroy === 'function') destroy.call(module);
  } catch {
    // A module torn down before its neighbour may throw.
  }
};

describe('one changed value in a table that draws 50 rows', () => {
  afterEach(() => {
    for (const { core, holder } of booted.splice(0)) {
      Object.values(core.moduleInstances).forEach(destroyQuietly);
      holder.remove();
    }
    vi.restoreAllMocks();
  });

  it('builds no row but the edited one, and leaves the table and its place', async () => {
    const { holder } = await boot();
    const field = await openField(holder, EDITED);
    const before = rows(holder);
    const grid = need(holder.querySelector('[data-blok-database-table-grid]'), 'grid');

    expect(before).toHaveLength(DRAWN);
    fill(field, 'Changed');
    press(field, 'Enter');
    await settled();

    const after = rows(holder);

    expect(cellOf(holder, EDITED, 'n').textContent).toContain('Changed');
    expect(after).toHaveLength(DRAWN);
    expect(replaced(before, after).filter((row) => row !== EDITED)).toEqual([]);
    expect(holder.querySelector('[data-blok-database-table-grid]')).toBe(grid);
  }, 30_000);

  it('keeps the focus and the selection on the same cell of a row that did not change', async () => {
    const { Blok, holder } = await boot();
    const field = await openField(holder, EDITED);

    press(field, 'Escape');
    await settled();
    const focused = document.activeElement;
    const cell = cellOf(holder, EDITED, 'n');
    const selected = cell.getAttribute('aria-selected');

    expect(holder.contains(focused)).toBe(true);
    writeElsewhere(Blok, 'r20', 'From somebody else');
    await settled();

    expect(cellOf(holder, 20, 'n').textContent).toContain('From somebody else');
    expect(focused).toHaveFocus();
    expect(cellOf(holder, EDITED, 'n')).toBe(cell);
    expect(cell.getAttribute('aria-selected')).toBe(selected);
  }, 30_000);

  it('builds only the row that another person changed', async () => {
    const { Blok, holder } = await boot();
    const before = rows(holder);

    writeElsewhere(Blok, 'r20', 'From somebody else');
    await settled();

    expect(cellOf(holder, 20, 'n').textContent).toContain('From somebody else');
    expect(replaced(before, rows(holder)).filter((row) => row !== 20)).toEqual([]);
  }, 30_000);

  it('keeps an open field, with what is typed in it, while another person changes another row', async () => {
    const { Blok, holder } = await boot();
    const field = await openField(holder, EDITED);

    fill(field, 'Not finished');
    writeElsewhere(Blok, 'r20', 'From somebody else');
    await settled();
    expect(fieldOf(holder)).toBe(field);

    const before = rows(holder);

    press(field, 'Enter');
    await settled();
    expect(cellOf(holder, EDITED, 'n').textContent).toContain('Not finished');
    expect(cellOf(holder, 20, 'n').textContent).toContain('From somebody else');
    expect(replaced(before, rows(holder)).filter((row) => row !== EDITED && row !== 20)).toEqual([]);
  }, 30_000);
});
