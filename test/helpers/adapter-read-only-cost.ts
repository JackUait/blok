import { expect, vi } from 'vitest';

import { Blok } from '../../src/blok';
import { Block } from '../../src/components/block';
import { carriesReadOnly } from '../../src/components/utils/read-only-blocks';
import { Toggle } from '../../src/tools';
import { Paragraph } from '../../src/tools/paragraph';
import type { BlokModules } from '../../src/types-internal/blok-modules';
import type { BlockToolConstructable } from '../../types/tools';

type ToolClass = new (...args: never[]) => { isReadOnly(): boolean };

/** How many blocks core asks about, and what it answers, for a toggle with `lines` blocks of this tool. */
const askToggle = async (tool: ToolClass, lines: number): Promise<{ asks: number; carries: boolean }> => {
  const holder = document.body.appendChild(document.createElement('div'));
  const ids = Array.from({ length: lines }, (_, at) => `c${at}`);
  const editor = new Blok({
    holder,
    tabSync: false,
    tools: { paragraph: Paragraph, toggle: Toggle, custom: tool as unknown as BlockToolConstructable },
    data: { blocks: [
      { id: 'toggle', type: 'toggle', data: { text: 'Lines' }, content: ids },
      ...ids.map((id) => ({ id, type: 'custom', data: {}, parent: 'toggle' })),
    ] },
  });

  await editor.isReady;
  const manager = (editor as unknown as { module: { blockManager: BlokModules['BlockManager'] } }).module.blockManager;
  const own = Object.getOwnPropertyDescriptor(Block.prototype, 'toolReadOnly')?.get;
  const asked = vi.spyOn(Block.prototype, 'toolReadOnly', 'get').mockImplementation(function (this: Block) {
    return own?.call(this) === true;
  });
  const carries = carriesReadOnly(manager.getBlockById('toggle'), (id) => manager.getBlockById(id));
  const asks = asked.mock.calls.length;

  asked.mockRestore();
  editor.destroy();
  holder.remove();

  return { asks, carries };
};

/**
 * A framework block without a read-only answer costs nothing in a long toggle,
 * and one with an answer is still asked.
 * @param make - makes the tool; `isReadOnly` goes into its spec when given
 */
export const expectOnlyRealAnswersAsked = async (make: (answer: { isReadOnly?: () => boolean }) => ToolClass): Promise<void> => {
  const plain = make({});

  // Its own block, whatever is under it.
  expect(await askToggle(plain, 4)).toEqual({ asks: 1, carries: false });
  expect(await askToggle(plain, 60)).toEqual({ asks: 1, carries: false });
  expect((await askToggle(make({ isReadOnly: () => true }), 4)).carries).toBe(true);
  expect((await askToggle(class extends plain {
    public override isReadOnly(): boolean {
      return true;
    }
  }, 4)).carries).toBe(true);
};
