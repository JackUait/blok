import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { Paragraph } from '../../../../../src/tools/paragraph';

const IMAGE = '<img src="https://example.com/a.png" alt="A">';

describe('splitting a text with pictures', () => {
  const booted: Core[] = [];
  const holder = document.createElement('div');

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.appendChild(holder);
  });

  afterEach(() => {
    booted.splice(0).forEach(({ moduleInstances }) => {
      const modules = Object.values(moduleInstances) as Array<{ markDestroyed?: () => void; destroy?: () => void }>;

      modules.forEach((module) => module.markDestroyed?.());
      modules.forEach((module) => module.destroy?.());
    });
    holder.remove();
    holder.replaceChildren();
    vi.restoreAllMocks();
  });

  // The mark in the document would differ from the block's own save, which adds a second undo step.
  it('keeps the loading mark of the pictures out of the document', async () => {
    const core = new Core({
      holder,
      tools: { paragraph: Paragraph },
      data: { blocks: [{ id: 'p', type: 'paragraph', data: { text: `One ${IMAGE}two${IMAGE}` } }] },
    });

    booted.push(core);
    await core.isReady;
    const { BlockManager, YjsManager } = core.moduleInstances;
    const element = BlockManager.blocks[0].pluginsContent;
    const text = element.childNodes[2];

    // jsdom does not turn the contentEditable property into the attribute the block looks for.
    element.setAttribute('contenteditable', 'true');
    expect(text.textContent).toBe('two');
    window.getSelection()?.collapse(text, 1);
    BlockManager.currentBlock = BlockManager.blocks[0];
    BlockManager.split();

    expect(YjsManager.toJSON().map(({ data }) => data)).toEqual([{ text: `One ${IMAGE}t` }, { text: `wo${IMAGE}` }]);
  });
});
