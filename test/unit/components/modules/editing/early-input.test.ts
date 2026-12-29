import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EarlyInput, type EarlyStep } from '../../../../../src/components/modules/editing/early-input';
import type * as EditingKit from '../../../../../src/components/modules/editing/kit';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';

describe('EarlyInput', () => {
  const done: string[] = [];
  const waiting: Array<() => void> = [];
  const kit = {
    replayStep: (_blok: BlokModules, step: EarlyStep): Promise<void> => {
      done.push(step.kind === 'key' ? step.event.key : step.kind);

      return new Promise((resolve) => waiting.push(resolve));
    },
  } as unknown as typeof EditingKit;
  const press = (key: string): void => {
    document.querySelector('p')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  };
  const finishStep = async (): Promise<void> => {
    waiting.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const open = (): EarlyInput => {
    const redactor = document.body.appendChild(document.createElement('div'));
    const text = redactor.appendChild(document.createElement('p'));

    text.textContent = 'Beta';
    const early = new EarlyInput({
      UI: { nodes: { redactor, holder: redactor } },
      BlockManager: { getBlockByChildNode: () => ({ id: 'b', holder: text }) },
    } as unknown as BlokModules);

    window.getSelection()?.collapse(text.firstChild, 2);

    return early;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    done.length = 0;
    waiting.length = 0;
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('held while its steps run, does the rest once after it goes on', async () => {
    const early = open();

    ['1', '2', '3'].forEach(press);
    const first = early.replay(kit);

    await finishStep();
    expect(done).toEqual(['select', '1']);

    early.hold();
    press('x');
    await finishStep();
    await first;
    expect(done).toEqual(['select', '1']);

    early.resume();
    const second = early.replay(kit);

    await finishStep();
    await finishStep();
    await second;
    expect(done).toEqual(['select', '1', '2', '3']);
    early.drop();
  });

  it('goes on at once when it was held for less than one step', async () => {
    const early = open();

    ['1', '2'].forEach(press);
    const replay = early.replay(kit);

    early.hold();
    early.resume();
    void early.replay(kit);
    await finishStep();
    await finishStep();
    await finishStep();
    await replay;
    expect(done).toEqual(['select', '1', '2']);
    early.drop();
  });
});
