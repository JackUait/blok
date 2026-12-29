import { afterEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { PHONE_TOUCH_QUERY } from '../../../../../src/components/utils/touch-hold';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ImageTool } from '../../../../../src/tools/image';

/** The small window is the same for both. Only the finger differs. */
const windowIs = ({ finger }: { finger: boolean }): void => {
  // jsdom scrolls nothing.
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query === PHONE_TOUCH_QUERY ? finger : query.includes('max-width'),
    media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })));
};

describe('the tools for a finger', () => {
  const editors: Blok[] = [];

  const open = async (place: Element = document.body): Promise<HTMLElement> => {
    const holder = document.createElement('div');

    place.append(holder);
    const editor = new Blok({
      holder, tabSync: false, tools: { paragraph: Paragraph, image: ImageTool },
      data: { blocks: [{ id: 'line', type: 'paragraph', data: { text: 'Plant the beans' } }, { id: 'pic', type: 'image', data: { url: 'https://example.com/a.png' } }] },
    });

    editors.push(editor);
    await editor.isReady;
    const line = await vi.waitFor(() => {
      const found = holder.querySelector<HTMLElement>('[data-blok-id="line"] [data-blok-tool="paragraph"]');

      if (found === null) {
        throw new Error('no line');
      }

      return found;
    });

    // jsdom knows no editable elements.
    line.tabIndex = 0;
    Object.defineProperty(line, 'isContentEditable', { value: true });
    line.focus();

    return holder;
  };

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('are the bar and a button on a picture', async () => {
    windowIs({ finger: true });
    const holder = await open();

    await vi.waitFor(() => expect(holder.querySelector('[data-blok-mobile-bar]')).not.toBeNull());
    expect(holder.querySelector('[data-blok-phone-block-menu="image"]')).not.toBeNull();
  });

  it('are one bar, of the inner editor, when an editor stands in a block of another one', async () => {
    windowIs({ finger: true });
    const outer = await open();
    const block = outer.querySelector('[data-blok-id="pic"]');

    if (block === null) {
      throw new Error('no block to stand in');
    }
    const inner = await open(block);

    await vi.waitFor(() => expect(inner.querySelector('[data-blok-mobile-bar]')).not.toBeNull());
    await vi.waitFor(() => expect(document.querySelectorAll('[data-blok-mobile-bar]')).toHaveLength(1));
  });

  it('do not come in a window just as narrow with a mouse, which has the buttons beside a block', async () => {
    windowIs({ finger: false });
    const holder = await open();

    expect(holder.querySelector('[data-blok-mobile-bar]')).toBeNull();
    expect(holder.querySelector('[data-blok-phone-block-menu]')).toBeNull();
  });
});
