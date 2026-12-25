import { describe, expect, it } from 'vitest';
import { BlockToolAdapter } from '../../../src/components/tools/block';
import { createSvelteBlock } from '../src/createSvelteBlock.js';
import { ContainerBlock, type ContainerData } from './fixtures/components.js';

/** The Svelte half of test/unit/tools/adapter-enter-policy.test.ts, which cannot compile components. */
const asCoreTool = (statics?: { keepsChildrenOnEnter?: boolean; ownsChildren?: boolean }): BlockToolAdapter =>
  new BlockToolAdapter({
    name: 'steps',
    constructable: createSvelteBlock<ContainerData>({
      type: 'steps',
      propSchema: {},
      component: ContainerBlock,
      ...(statics === undefined ? {} : { statics }),
    }),
    config: {},
    api: {},
    isDefault: false,
    isInternal: false,
    defaultPlaceholder: false,
  } as unknown as ConstructorParameters<typeof BlockToolAdapter>[0]);

describe('the Enter policy of a Svelte container', () => {
  it('reaches core when the block declares keepsChildrenOnEnter', () => {
    expect(asCoreTool({ keepsChildrenOnEnter: true }).keepsChildrenOnEnter).toBe(true);
  });

  it('lets Enter leave the container when the block declares nothing', () => {
    expect(asCoreTool().keepsChildrenOnEnter).toBe(false);
  });

  it('honors an explicit false', () => {
    expect(asCoreTool({ keepsChildrenOnEnter: false }).keepsChildrenOnEnter).toBe(false);
  });

  it('travels next to ownsChildren and leaves the statics of the factory alone', () => {
    const tool = asCoreTool({ ownsChildren: true, keepsChildrenOnEnter: true });

    expect(tool.ownsChildren).toBe(true);
    expect(tool.keepsChildrenOnEnter).toBe(true);
    expect(tool.isReadOnlySupported).toBe(true);
  });
});
