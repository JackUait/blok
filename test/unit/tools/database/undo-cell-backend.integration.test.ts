import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { Core } from '../../../../src/components/core';
import { DatabaseRow, Paragraph } from '../../../../src/tools';
import { DatabaseTool } from '../../../../src/tools/database';
import type { DatabaseAdapter, DatabaseViewConfig, PropertyDefinition, PropertyValue } from '../../../../src/tools/database/types';
import type { OutputData } from '../../../../types';
import { loadCellEditors } from './cells/helpers';

const schema: PropertyDefinition[] = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'due', name: 'Due', type: 'date', position: 'a1' },
];
const view: DatabaseViewConfig = { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] };

/** What the backend holds for the row. */
let stored: Record<string, PropertyValue> = {};

const backend = (): DatabaseAdapter => ({
  loadDatabase: () => Promise.resolve(structuredClone({ schema, views: [view] })),
  createRow: (params) => Promise.resolve({ ...params }),
  updateRow: ({ rowId, properties }) => {
    stored = { ...stored, ...properties };

    return Promise.resolve({ id: rowId, properties: stored, position: 'a0' });
  },
  moveRow: ({ rowId, position }) => Promise.resolve({ id: rowId, properties: stored, position }),
  deleteRow: () => Promise.resolve(),
  createProperty: (params) => Promise.resolve({ ...params }),
  updateProperty: ({ propertyId }) => Promise.resolve({ id: propertyId, name: '', type: 'text', position: 'a0' }),
  deleteProperty: () => Promise.resolve(),
  createView: (params) => Promise.resolve({ sorts: [], filters: [], visibleProperties: [], ...params }),
  updateView: () => Promise.resolve(view),
  deleteView: () => Promise.resolve(),
});

class BackedDatabase extends DatabaseTool {
  constructor(options: ConstructorParameters<typeof DatabaseTool>[0]) {
    super({ ...options, config: { ...options.config, adapter: backend() } });
  }
}

const seed = (reminders: Record<string, unknown> | undefined): OutputData => ({
  blocks: [
    { id: 'db', type: 'database', data: { schema, views: [view], activeViewId: 'v' }, content: ['r1'] },
    { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { t: 'Task', due: '2026-12-15' }, ...(reminders === undefined ? {} : { reminders }) } },
  ],
});

/** The adapter gets a cell's value 500 ms after the last write. */
const sent = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 700);
});

let core: Core | undefined;
let holder: HTMLDivElement | undefined;

const destroyQuietly = (module: unknown): void => {
  const destroy = typeof module === 'object' && module !== null && 'destroy' in module ? module.destroy : undefined;

  try {
    if (typeof destroy === 'function') destroy.call(module);
  } catch {
    // A module torn down before its neighbor may throw.
  }
};

const boot = async (reminders?: Record<string, unknown>): Promise<Core> => {
  holder = document.createElement('div');
  document.body.appendChild(holder);
  core = new Core({
    holder,
    dataModel: 'hierarchical',
    tools: { paragraph: { class: Paragraph }, database: { class: BackedDatabase }, 'database-row': { class: DatabaseRow } },
    data: seed(reminders),
  });
  await core.isReady;
  await new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
  stored = { t: 'Task', due: '2026-12-15' };

  return core;
};

const clearCell = (propertyId: string): void => {
  const cell = holder?.querySelector<HTMLElement>(`[data-row-id="r1"] [role="gridcell"][data-property-id="${propertyId}"]`);

  cell?.click();
  const editor = document.querySelector('[data-blok-database-cell-editor]');

  if (editor !== null) (document.activeElement ?? editor).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  holder?.querySelector('[role="grid"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
};

describe('undo of a cleared cell reaches the backend', () => {
  // Escape closes the date editor at once only when its code is here.
  beforeAll(loadCellEditors);

  afterEach(() => {
    if (core !== undefined) Object.values(core.moduleInstances).forEach(destroyQuietly);
    core = undefined;
    holder?.remove();
  });

  it.each([
    ['a date', 'due', '2026-12-15', undefined],
    ['a date with a reminder', 'due', '2026-12-15', { due: { remind: 'on_day_of_event', timeZone: 'UTC' } }],
    ['a title', 't', 'Task', undefined],
  ])('%s', async (_name, propertyId, value, reminders) => {
    const { moduleInstances } = await boot(reminders);

    clearCell(propertyId);
    await sent();
    expect(stored[propertyId] ?? '').toBe('');

    moduleInstances.YjsManager.undo();
    await sent();
    expect(stored[propertyId]).toBe(value);

    moduleInstances.YjsManager.redo();
    await sent();
    expect(stored[propertyId] ?? '').toBe('');
  });
});
