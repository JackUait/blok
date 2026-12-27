import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Table as TableTool } from '../../../../src/tools/table';
import type { API, BlockToolConstructorOptions } from '../../../../types';
import type { TableConfig, TableData } from '../../../../src/tools/table/types';

const PROPERTIES = [
  { name: '--_blok-table-reach-start', syntax: '<length>', inherits: false, initialValue: '0px' },
  { name: '--_blok-table-reach-end', syntax: '<length>', inherits: false, initialValue: '0px' },
  { name: '--_blok-table-hang', syntax: '<length>', inherits: false, initialValue: '0px' },
  { name: '--_blok-table-end-room', syntax: '<length>', inherits: false, initialValue: '0px' },
  { name: '--_blok-selection-top', syntax: '<length>', inherits: false, initialValue: '0px' },
  { name: '--_blok-selection-right', syntax: '<length>', inherits: false, initialValue: '0px' },
  { name: '--_blok-selection-bottom', syntax: '<length>', inherits: false, initialValue: '0px' },
  { name: '--_blok-selection-left', syntax: '<length>', inherits: false, initialValue: '0px' },
];

const registerProperty = vi.fn<(definition: PropertyDefinition) => void>();

/** A fresh copy of the tool: what is registered is kept once per copy. */
const freshTable = async (): Promise<typeof TableTool> => {
  vi.resetModules();

  return (await import('../../../../src/tools/table')).Table;
};

const prepare = async (tool: typeof TableTool): Promise<void> => {
  const hook: unknown = Reflect.get(tool, 'prepare');

  if (typeof hook === 'function') {
    await Reflect.apply(hook, tool, [{ toolName: 'table', config: {} }]);
  }
};

const options = (): BlockToolConstructorOptions<TableData, TableConfig> => ({
  data: { withHeadings: false, withHeadingColumn: false, content: [['A']] },
  config: {},
  api: {
    styles: { block: 'blok-block' },
    i18n: { t: (key: string): string => key },
    blocks: { getChildren: () => [], getBlocksCount: () => 0 },
    events: { on: vi.fn(), off: vi.fn() },
  } as unknown as API,
  readOnly: true,
  block: { id: 'table' } as never,
});

describe('custom properties of the table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerProperty.mockReset();
    vi.stubGlobal('CSS', { registerProperty });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Registering makes the browser restyle the whole page, so it must come before the blocks.
  it('registers them all when the editor prepares its tools, and none with the first table', async () => {
    const Table = await freshTable();

    await prepare(Table);
    expect(registerProperty.mock.calls.map(([definition]) => definition)).toEqual(PROPERTIES);

    new Table(options()).render();
    expect(registerProperty).toHaveBeenCalledTimes(PROPERTIES.length);
  });

  it('registers them once for several editors', async () => {
    const Table = await freshTable();

    await prepare(Table);
    await prepare(Table);
    expect(registerProperty).toHaveBeenCalledTimes(PROPERTIES.length);
  });

  it('tries each one when another copy of Blok registered them', async () => {
    const Table = await freshTable();

    registerProperty.mockImplementation(() => {
      throw new DOMException('already registered', 'InvalidModificationError');
    });
    await expect(prepare(Table)).resolves.toBeUndefined();
    expect(registerProperty).toHaveBeenCalledTimes(PROPERTIES.length);
  });

  it('still registers them with the first table when a subclass replaces prepare', async () => {
    const Table = await freshTable();

    class HostTable extends Table {
      public static prepare(): void {}
    }

    await prepare(HostTable);
    expect(registerProperty).not.toHaveBeenCalled();

    new HostTable(options()).render();
    expect(registerProperty.mock.calls.map(([definition]) => definition)).toEqual(PROPERTIES);
  });
});
