import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, BlockToolConstructable } from '@/types';
import { BlockToolAdapter } from '../../../../../../src/components/tools/block';
import { canTurnInto } from '../../../../../../src/components/modules/blockEvents/composers/selection-format';
import * as builtInExports from '../../../../../../src/tools';

const adapter = (name: string, constructable: BlockToolConstructable): BlockToolAdapter => new BlockToolAdapter({
  name,
  constructable,
  config: {},
  api: {} as API,
  isDefault: false,
  isInternal: false,
});

const isBlockToolClass = (value: unknown): value is BlockToolConstructable =>
  typeof value === 'function'
  && typeof Reflect.get(value, 'prototype')?.render === 'function'
  && Reflect.get(value, 'isInline') !== true;

const builtIns = Object.entries(builtInExports)
  .filter((entry): entry is [string, BlockToolConstructable] => isBlockToolClass(entry[1]))
  .map(([name, constructable]) => adapter(name.toLowerCase(), constructable));

const header = builtIns.find((tool) => tool.name === 'header');

/**
 * Law: a turn-into key never acts on a block kind that cannot export its text.
 * Mixed in with a paragraph, such a block stops the key for the whole set.
 */
describe('turn-into law: every selected block must be able to turn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('finds the built-in block tools', () => {
    expect(builtIns.length).toBeGreaterThanOrEqual(25);
    expect(header).toBeDefined();
  });

  it.each(builtIns.filter((tool) => tool.conversionConfig?.export === undefined).map((tool) => [tool.name, tool] as const))(
    '%s has no export, so a set holding it never turns',
    (name, tool) => {
      const paragraph = builtIns.find((candidate) => candidate.name === 'paragraph');

      expect(canTurnInto([{ name, tool, inTableCell: false }], 'header', header)).toBe(false);
      expect(canTurnInto([{ name: 'paragraph', tool: paragraph, inTableCell: false }, { name, tool, inTableCell: false }], 'header', header)).toBe(false);
    }
  );

  it('turns text kinds, code included, as in Notion', () => {
    for (const name of ['paragraph', 'header', 'list', 'toggle', 'quote', 'code']) {
      const tool = builtIns.find((candidate) => candidate.name === name);

      expect(canTurnInto([{ name, tool, inTableCell: false }], 'header', header), name).toBe(true);
    }
  });

  it('refuses a callout until Blok can unwrap it', () => {
    const callout = builtIns.find((candidate) => candidate.name === 'callout');

    expect(canTurnInto([{ name: 'callout', tool: callout, inTableCell: false }], 'header', header)).toBe(false);
  });

  it('refuses a target that cannot import text', () => {
    const paragraph = builtIns.find((candidate) => candidate.name === 'paragraph');
    const page = builtIns.find((candidate) => candidate.name === 'page');

    expect(canTurnInto([{ name: 'paragraph', tool: paragraph, inTableCell: false }], 'page', page)).toBe(false);
    expect(canTurnInto([{ name: 'paragraph', tool: paragraph, inTableCell: false }], 'missing', undefined)).toBe(false);
  });
});
