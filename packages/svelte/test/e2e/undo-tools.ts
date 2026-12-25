import { createSvelteBlock } from '@bloklabs/svelte';
import UndoBox from './UndoBox.svelte';
import UndoCount from './UndoCount.svelte';

/** A number and a button. `config.button` is the test id of the button. */
export const CountTool = createSvelteBlock<{ count: number }, { button: string }>({
  type: 'count',
  propSchema: { count: { default: 0 } },
  component: UndoCount,
});

/** A container that writes each child's index on it. */
export const BoxTool = createSvelteBlock<Record<string, never>>({
  type: 'box',
  propSchema: {},
  component: UndoBox,
});
