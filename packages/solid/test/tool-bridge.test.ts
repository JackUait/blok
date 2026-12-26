import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBlockRegistry } from '../src/block-registry';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, SOLID_BLOCK_MARK, SOLID_INLINE_TOOL_MARK } from '../src/keys';
import { createPortalToolboxes, injectRegistry, isSolidTool } from '../src/tool-bridge';

const markedTool = (mark: string, statics: Record<string, unknown> = {}): unknown => Object.assign(vi.fn(), { [mark]: true, ...statics });

beforeEach(() => vi.clearAllMocks());

describe('the tools of an editor', () => {
  it('knows a Solid tool by its mark, alone or in an entry', () => {
    const [Block, Inline] = [markedTool(SOLID_BLOCK_MARK), markedTool(SOLID_INLINE_TOOL_MARK)];

    expect([Block, Inline, { class: Block }, { class: Inline }].map(isSolidTool)).toEqual([true, true, true, true]);
    expect([vi.fn(), { class: vi.fn() }, {}, null, undefined, 'x'].map(isSolidTool)).toEqual([false, false, false, false, false, false]);
  });

  it('gives a Solid tool the registry and its name, and leaves other tools alone', () => {
    const registry = createBlockRegistry();
    const [Plain, Card] = [vi.fn(), markedTool(SOLID_BLOCK_MARK)];
    const entry = { class: Card, x: 1, config: { y: 2 } };
    const injected = injectRegistry({ plain: Plain, card: Card, set: entry }, registry, createPortalToolboxes(registry));

    expect(injected).toEqual({
      plain: Plain,
      card: { class: Card, config: { [BLOK_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: 'card' } },
      set: { class: Card, x: 1, config: { y: 2, [BLOK_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: 'set' } },
    });
    expect(entry.config).toEqual({ y: 2 });
  });

  it('builds the component toolbox once per tool, and puts an icon of the host over it', () => {
    const registry = createBlockRegistry();
    const titleEl = document.createElement('span');
    const build = vi.fn(() => ({ icon: 'own', titleEl }));
    const Card = markedTool(SOLID_BLOCK_MARK, { __buildPortalToolbox: build });
    const resolve = createPortalToolboxes(registry);

    expect(resolve('card', Card, undefined)).toEqual({ icon: 'own', titleEl });
    expect(resolve('card', Card, { icon: 'host' })).toEqual({ icon: 'host', titleEl });
    expect(resolve('card', Card, false)).toBe(false);
    expect(resolve('card', Card, { title: 'host' })).toEqual({ title: 'host' });
    expect(build.mock.calls).toEqual([[registry, 'card']]);
  });
});
