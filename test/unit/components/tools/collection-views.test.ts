import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToolsCollection, type ToolClass } from '../../../../src/components/tools/collection';

const tool = (type: 'block' | 'inline' | 'tune'): ToolClass => ({
  isBlock: () => type === 'block',
  isInline: () => type === 'inline',
  isTune: () => type === 'tune',
}) as unknown as ToolClass;

describe('ToolsCollection by-type collections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hands out the same collection until the tools change', () => {
    const tools = new ToolsCollection([['a', tool('block')], ['b', tool('inline')], ['c', tool('tune')]]);
    const { blockTools } = tools;

    expect([...blockTools.keys()]).toEqual(['a']);
    expect([...tools.inlineTools.keys()]).toEqual(['b']);
    expect([...tools.blockTunes.keys()]).toEqual(['c']);
    expect(tools.blockTools).toBe(blockTools);

    tools.set('d', tool('block'));
    expect([...tools.blockTools.keys()]).toEqual(['a', 'd']);

    tools.delete('a');
    expect([...tools.blockTools.keys()]).toEqual(['d']);

    tools.clear();
    expect(tools.blockTools.size).toBe(0);
  });
});
