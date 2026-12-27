/**
 * Opening the block menu only asks whether some page can take the block.
 * The full page list is built when "Move to" is picked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import * as placement from '../../../../../src/components/modules/api/block-placement';
import { destroy as destroyTooltip } from '../../../../../src/components/utils/tooltip';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../../src/tools/database-row';
import type { PropertyDefinition } from '../../../../../src/tools/database/types';
import type { OutputBlockData } from '../../../../../types';

vi.mock('../../../../../src/components/modules/api/block-placement', async (importOriginal) => {
  const actual = await importOriginal<typeof placement>();

  return {
    ...actual,
    moveAllChecker: vi.fn((...args: Parameters<typeof placement.moveAllChecker>) => vi.fn(actual.moveAllChecker(...args))),
  };
});

let holder: HTMLDivElement | undefined;
let core: Core | undefined;

const schema: PropertyDefinition[] = [{ id: 't', name: 'Name', type: 'title', position: 'a0' }];
const ROWS = ['r1', 'r2', 'r3', 'r4', 'r5'];
const blocks: OutputBlockData[] = [
  { id: 'p', type: 'paragraph', data: { text: 'move me' } },
  {
    id: 'db', type: 'database', content: ROWS,
    data: { title: 'Tasks', schema, views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }], activeViewId: 'v' },
  },
  ...ROWS.map((row, index) => ({ id: row, type: 'database-row', parent: 'db', data: { title: `Page ${row}`, properties: { t: `Page ${row}` }, position: `a${index}` } })),
];

const quiet = async (): Promise<void> => {
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  for (let frame = 0; frame < 3; frame++) {
    await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
  }
};

const hasMarkDestroyed = (value: unknown): value is { markDestroyed(): void } =>
  typeof value === 'object' && value !== null && 'markDestroyed' in value && typeof value.markDestroyed === 'function';
const hasDestroy = (value: unknown): value is { destroy(): void | Promise<void> } =>
  typeof value === 'object' && value !== null && 'destroy' in value && typeof value.destroy === 'function';

describe('block menu "Move to"', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    core?.moduleInstances.BlockSettings.close();
    if (core !== undefined) {
      const modules: unknown[] = Object.values(core.moduleInstances);

      modules.filter(hasMarkDestroyed).forEach((module) => module.markDestroyed());
      await Promise.all(modules.filter(hasDestroy).map((module) => module.destroy()));
    }
    core = undefined;
    holder?.remove();
    holder = undefined;
    destroyTooltip();
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  const createCore = async (): Promise<Core> => {
    holder = document.createElement('div');
    document.body.appendChild(holder);
    core = new Core({
      holder, tabSync: false, dataModel: 'hierarchical', i18n: { locale: 'en' },
      tools: { paragraph: Paragraph, database: DatabaseTool, 'database-row': DatabaseRowTool },
      data: { blocks },
    });
    await core.isReady;
    await quiet();
    vi.mocked(placement.moveAllChecker).mockClear();

    return core;
  };

  it('opened by its shortcut, reads the moved blocks once', async () => {
    const { BlockManager, BlockSettings } = (await createCore()).moduleInstances;

    BlockManager.currentBlock = BlockManager.getBlockById('p');

    expect(BlockSettings.openMoveTo()).toBe(true);
    expect(placement.moveAllChecker).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('[data-blok-testid="page-picker-option"]')).toHaveLength(ROWS.length);
  });

  it('checks one page on open, and lists every page when picked', async () => {
    const { BlockManager, BlockSettings } = (await createCore()).moduleInstances;

    const paragraph = BlockManager.getBlockById('p');

    if (paragraph === undefined) throw new Error('missing paragraph');
    await BlockSettings.open(paragraph);
    const moveTo = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-blok-testid="block-tunes-popover"] [data-blok-item-name="move-to"]');

      if (found === null) throw new Error('no Move to');

      return found;
    });

    expect(placement.moveAllChecker).toHaveBeenCalledTimes(1);
    expect(vi.mocked(placement.moveAllChecker).mock.results[0].value).toHaveBeenCalledTimes(1);

    moveTo.click();
    const options = await vi.waitFor(() => {
      const found = [...document.querySelectorAll<HTMLElement>('[data-blok-testid="page-picker-option"]')];

      if (found.length < ROWS.length) throw new Error('picker not filled');

      return found;
    });

    expect(options.map((option) => option.textContent?.match(/Page r\d/)?.[0])).toEqual(ROWS.map((row) => `Page ${row}`));
  });
});
