import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, watchEffect, type MaybeRefOrGetter } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { BlokContent, useBlocks, useBlok } from '../../../packages/vue/src';
import type { UseBlocksApi } from '../../../packages/vue/src';
import { Paragraph } from '../../../src/tools/paragraph';

const TIMEOUT = 60_000;
/** Stops the effect from writing, so a runaway one fails the test instead of hanging it. */
const RUN_LIMIT = 20;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 600));

/** An editor with effects that only write: each adds one block when it runs. */
const mountWriter = async (within?: MaybeRefOrGetter<string | null>, effects = 1): Promise<{ writes: () => number; blocks: UseBlocksApi }> => {
  const onReady = vi.fn();
  const state: { writes: number; blocks: UseBlocksApi | null } = { writes: 0, blocks: null };

  mount(defineComponent({
    setup() {
      const editor = useBlok({
        tools: { paragraph: { class: Paragraph } },
        data: { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'first' } }] },
        onReady,
      });
      const blocks = useBlocks(editor, { within });

      state.blocks = blocks;
      for (const text of Array.from({ length: effects }, (_, index) => `added ${index}`)) {
        watchEffect(() => {
          if (editor.value === null || state.writes >= RUN_LIMIT) {
            return;
          }
          state.writes += 1;
          blocks.insert({ type: 'paragraph', data: { text } });
        });
      }

      return () => h(BlokContent, { editor: editor.value });
    },
  }), { attachTo: document.body });

  await vi.waitFor(() => expect(state.writes).toBeGreaterThan(0), { timeout: 15_000 });
  await settle();

  if (state.blocks === null) {
    throw new Error('setup did not run');
  }

  return { writes: () => state.writes, blocks: state.blocks };
};

describe('useBlocks inside an effect that writes, with the real core', () => {
  enableAutoUnmount(afterEach);
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('does not run the effect again for its own insert or a later change', async () => {
    const { writes, blocks } = await mountWriter();

    expect(writes()).toBe(1);
    blocks.update('p', { text: 'changed' });
    await settle();

    expect(writes()).toBe(1);
  }, TIMEOUT);

  it('does not let two writing effects wake each other forever', async () => {
    const { writes } = await mountWriter(undefined, 2);

    expect(writes()).toBe(2);
  }, TIMEOUT);

  it('does not run the effect again when the within ref changes', async () => {
    const within = ref<string | null>('p');
    const { writes } = await mountWriter(within);

    expect(writes()).toBe(1);
    within.value = 'other';
    await settle();

    expect(writes()).toBe(1);
  }, TIMEOUT);
});
