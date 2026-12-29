import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { DATA_ATTR } from '../../../../../src/components/constants/data-attributes';
import { Paragraph } from '../../../../../src/tools/paragraph';

const TOOL_SELECTION = `[${DATA_ATTR.toolSelection}]`;

const idle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

describe('the first key after a page opens', () => {
  const state: { editor?: Blok; holder: HTMLElement } = { holder: document.createElement('div') };

  /** Opens a page and lists the searches for tool selections in it from then on. */
  const open = async (readOnly: boolean): Promise<string[]> => {
    const searches: string[] = [];
    const original = Element.prototype.querySelector;

    vi.spyOn(Element.prototype, 'querySelector').mockImplementation(function (this: Element, selector: string) {
      if (selector === TOOL_SELECTION && state.holder.contains(this)) {
        searches.push(selector);
      }

      return original.call(this, selector);
    });
    state.editor = new Blok({
      holder: state.holder,
      readOnly,
      tools: { paragraph: Paragraph },
      data: { blocks: [ { id: 'a', type: 'paragraph', data: { text: 'Line' } } ] },
    });
    await state.editor.isReady;

    return searches;
  };

  const pressKey = (): void => {
    state.holder.querySelector('[contenteditable="true"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    state.holder = document.createElement('div');
    document.body.appendChild(state.holder);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    state.editor?.destroy();
    state.editor = undefined;
    state.holder.remove();
  });

  it('finds the page already searched for tool selections', async () => {
    const searches = await open(false);

    await idle();
    expect(searches).toHaveLength(1);

    pressKey();
    expect(searches).toHaveLength(1);
  });

  it('is not searched for on a page nobody can edit', async () => {
    const searches = await open(true);

    await idle();
    expect(searches).toHaveLength(0);
  });
});
