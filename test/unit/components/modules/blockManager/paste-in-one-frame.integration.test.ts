import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { Header } from '../../../../../src/tools/header';
import { ListItem } from '../../../../../src/tools/list';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { BlockAPI, OutputData } from '../../../../../types';

/** Draws itself later, as a tool that loads its code does. */
class LateTool {
  private readonly element = document.createElement('div');

  public render(): Promise<HTMLElement> {
    return new Promise(resolve => {
      setTimeout(() => resolve(this.element), 20);
    });
  }

  public onPaste(): void {
    this.element.textContent = this.element.isConnected ? 'drawn' : 'not drawn';
  }

  public save(): { text: string } {
    return { text: this.element.textContent ?? '' };
  }
}

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  module: { blockManager: { paste: (tool: string, event: CustomEvent) => Promise<BlockAPI> } };
}

const pasted = (tag: string, text: string): CustomEvent => {
  const data = document.createElement(tag);

  data.textContent = text;

  return new CustomEvent('tag', { detail: { data } });
};

let editor: TestEditor | undefined;

const boot = async (): Promise<TestEditor> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  editor = new Blok({
    holder,
    tools: { paragraph: Paragraph, header: Header, list: ListItem, late: LateTool },
    data: { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'start' } }] },
  }) as unknown as TestEditor;
  await editor.isReady;
  await new Promise(resolve => {
    setTimeout(resolve, 50);
  });

  return editor;
};

describe('pasting many blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    editor?.destroy();
    editor = undefined;
    document.body.innerHTML = '';
  });

  it.each([['list', 'LI'], ['header', 'H2']])('waits for no frame between %s blocks', async (tool, tag) => {
    const { module, save } = await boot();
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    const texts = ['one', 'two', 'three'];
    const work = (async (): Promise<string> => {
      for (const text of texts) {
        await module.blockManager.paste(tool, pasted(tag, text));
      }

      return 'done';
    })();
    const late = new Promise<string>(resolve => {
      setTimeout(() => resolve('still waiting for a frame'), 200);
    });

    expect(await Promise.race([work, late])).toBe('done');
    frame.mockRestore();
    expect((await save()).blocks.filter(block => block.type === tool).map(block => block.data.text)).toEqual(texts.map(text => [{ text }]));
  });

  it('still waits for a tool that draws itself later', async () => {
    const { module, save } = await boot();

    await module.blockManager.paste('late', pasted('DIV', ''));

    expect((await save()).blocks.find(block => block.type === 'late')?.data.text).toBe('drawn');
  });
});
