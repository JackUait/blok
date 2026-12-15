import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MathTool, type MathData } from '../../../../src/tools/math';
import type { API, BlockAPI, BlockToolConstructorOptions } from '../../../../types';

const api = {
  i18n: { t: (key: string) => key, getLocale: () => 'en' },
} as unknown as API;

interface Made {
  tool: MathTool;
  root: HTMLElement;
  block: { dispatchChange: ReturnType<typeof vi.fn>; select: ReturnType<typeof vi.fn> };
}

const make = (data: Partial<MathData>, extra: Partial<BlockToolConstructorOptions> = {}): Made => {
  const block = { dispatchChange: vi.fn(), select: vi.fn() };
  const tool = new MathTool({
    api,
    config: {},
    data,
    readOnly: false,
    block: block as unknown as BlockAPI,
    origin: 'load',
    ...extra,
  } as unknown as BlockToolConstructorOptions<MathData>);
  const root = tool.render();

  document.body.append(root);
  tool.rendered();

  return { tool, root, block };
};

/** KaTeX loads lazily; one macrotask is enough once it is cached. */
const settle = async (): Promise<void> => {
  await import('katex');
  // A user insert opens the editor on the next frame.
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const editor = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-math-editor]');
const textbox = (): HTMLElement => {
  const box = document.querySelector<HTMLElement>('[data-blok-math-editor] [role="textbox"]');

  if (box === null) {
    throw new Error('no textbox');
  }

  return box;
};

const type = (text: string): void => {
  const box = textbox();

  box.textContent = text;
  box.dispatchEvent(new InputEvent('input', { bubbles: true }));
};

const key = (init: KeyboardEventInit): void => {
  textbox().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
};

describe('MathTool (Block equation)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('shows the TeX logo and "Add a TeX equation" with no source', async () => {
    const { root } = make({ latex: '' });

    await settle();

    expect(root.querySelector('[data-blok-math-empty]')?.textContent).toBe('tools.math.placeholder');
    expect(root.querySelector('[data-blok-math-logo] annotation')?.textContent).toBe('\\TeX');
    expect(root.querySelector('[data-blok-math-logo]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders the source in display mode', async () => {
    const { root } = make({ latex: 'E = mc^2' });

    await settle();

    expect(root.querySelector('[data-blok-math-empty]')).toBeNull();
    expect(root.querySelector('.katex-display annotation')?.textContent).toBe('E = mc^2');
  });

  it('scrolls a wide equation with Blok\'s own sideways thumb, not a native bar', async () => {
    const { root } = make({ latex: 'E = mc^2' });

    await settle();

    expect(root.querySelector('[data-blok-math-body]')?.hasAttribute('data-blok-thumb-scroller')).toBe(true);
    expect(root.querySelector('[data-blok-math-rail] [data-blok-scroll-thumb="x"]')).not.toBeNull();
  });

  it('shows the KaTeX parse error in the block when the source does not parse', async () => {
    const { root } = make({ latex: '\\frac{1}{' });

    await settle();

    expect(root.querySelector('[data-blok-math-error]')?.textContent)
      .toBe('KaTeX parse error: Unexpected end of input in a macro argument, expected \'}\' at end of input: \\frac{1}{');
  });

  it('saves the source as is', () => {
    const { tool } = make({ latex: 'a^2+b^2' });

    expect(tool.save()).toEqual({ latex: 'a^2+b^2' });
  });

  it('starts from an empty source when data has none', () => {
    const { tool } = make({});

    expect(tool.save()).toEqual({ latex: '' });
  });

  it('redraws on setData (undo, redo, a peer)', async () => {
    const { tool, root } = make({ latex: 'x' });

    await settle();
    tool.setData({ latex: 'y^2' });
    await settle();

    expect(root.querySelector('.katex-display annotation')?.textContent).toBe('y^2');
  });

  it('opens the editor right away when the user inserts it, not on load or convert', async () => {
    make({ latex: '' }, { origin: 'load' } as Partial<BlockToolConstructorOptions>);
    make({ latex: 'x' }, { origin: 'convert' } as Partial<BlockToolConstructorOptions>);
    await settle();

    expect(editor()).toBeNull();

    make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);
    await settle();

    expect(editor()).not.toBeNull();
    expect(textbox()).toHaveFocus();
  });

  it('opens the editor on a click on the card, with the whole source selected', async () => {
    const { root } = make({ latex: 'E = mc^2' });

    await settle();
    root.querySelector<HTMLElement>('[data-blok-math-card]')?.click();
    await settle();

    // Notion's field ends in one \n the user never typed, too.
    expect(textbox().textContent).toBe('E = mc^2\n');
    expect(window.getSelection()?.toString()).toBe('E = mc^2');
    expect(root.querySelector('[data-blok-math-card]')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('owns its keys, so the editor arrow and Enter handling stands down in it', async () => {
    make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);
    await settle();

    expect(editor()?.hasAttribute('data-blok-keyboard-owner')).toBe(true);
  });

  it('opens the editor on Enter while the block is selected', async () => {
    const { tool } = make({ latex: 'x' });

    expect(tool.onNavigationEnter()).toBe(true);
    await settle();

    expect(editor()).not.toBeNull();
  });

  it('updates the block live while typing and reports each change', async () => {
    const { root, block } = make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);

    await settle();
    type('x^2');
    await settle();

    expect(root.querySelector('.katex-display annotation')?.textContent).toBe('x^2');
    expect(block.dispatchChange).toHaveBeenCalled();
  });

  it('redraws a typed key by swapping only the formula, keeping its body and thumb', async () => {
    const { root } = make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);

    await settle();
    type('x');
    await settle();
    const body = root.querySelector('[data-blok-math-body]');
    const thumb = root.querySelector('[data-blok-scroll-thumb]');

    type('x^2');
    await settle();

    expect(root.querySelector('.katex-display annotation')?.textContent).toBe('x^2');
    expect(root.querySelector('[data-blok-math-body]')).toBe(body);
    expect(root.querySelector('[data-blok-scroll-thumb]')).toBe(thumb);
  });

  it('closes on Enter and selects the block', async () => {
    const { tool, block } = make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);

    await settle();
    type('x');
    key({ key: 'Enter' });

    expect(editor()).toBeNull();
    expect(tool.save()).toEqual({ latex: 'x' });
    expect(block.select).toHaveBeenCalledTimes(1);
  });

  it('keeps Shift+Enter for a new line', async () => {
    make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);
    await settle();
    key({ key: 'Enter', shiftKey: true });

    expect(editor()).not.toBeNull();
  });

  it('closes on Escape, keeps the typed source and selects the block', async () => {
    const { tool, block } = make({ latex: 'a' });

    tool.onNavigationEnter();
    await settle();
    type('\\frac{');
    key({ key: 'Escape' });

    expect(editor()).toBeNull();
    expect(tool.save()).toEqual({ latex: '\\frac{' });
    expect(block.select).toHaveBeenCalledTimes(1);
  });

  it('disables Done and explains why while the source does not parse', async () => {
    make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);
    await settle();
    type('\\frac{1}{');
    await settle();

    const done = document.querySelector<HTMLElement>('[data-blok-math-done]');
    const alert = document.querySelector<HTMLElement>('[data-blok-math-editor] [role="alert"]');

    expect(done?.getAttribute('aria-disabled')).toBe('true');
    expect(alert?.textContent).toContain('tools.math.invalid');
    expect(alert?.textContent).toContain('Unexpected end of input in a macro argument');

    type('\\frac{1}{2}');
    await settle();

    expect(done?.getAttribute('aria-disabled')).toBeNull();
    expect(document.querySelector('[data-blok-math-editor] [role="alert"]')).toBeNull();
  });

  it('does not close on Enter while the source does not parse', async () => {
    make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);
    await settle();
    type('\\frac{');
    await settle();
    key({ key: 'Enter' });

    expect(editor()).not.toBeNull();
  });

  it('types a tab character on Tab', async () => {
    make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);
    await settle();
    key({ key: 'Tab' });

    expect(editor()).not.toBeNull();
  });

  it('never opens in read-only mode', async () => {
    const { root } = make({ latex: 'x' }, { readOnly: true } as Partial<BlockToolConstructorOptions>);

    await settle();
    root.querySelector<HTMLElement>('[data-blok-math-card]')?.click();
    await settle();

    expect(editor()).toBeNull();
  });

  it('closes its editor when the block is removed', async () => {
    const { tool } = make({ latex: '' }, { origin: 'user' } as Partial<BlockToolConstructorOptions>);

    await settle();
    tool.removed();

    expect(editor()).toBeNull();
  });

  it('turns into text as its source, escaped', () => {
    const { export: toText } = MathTool.conversionConfig;

    expect(typeof toText === 'function' && toText({ latex: 'a<b & c' })).toBe('a&lt;b &amp; c');
  });

  it('takes the plain text of a text block as its source', () => {
    const { import: fromText } = MathTool.conversionConfig;

    expect(typeof fromText === 'function' && fromText('x^2 &lt; <b>y</b><br>z', {})).toEqual({ latex: 'x^2 < y\nz' });
  });

  it('copies as $$ lines, like Notion', () => {
    expect(MathTool.clipboardHtml({ latex: 'x^2' })).toBe('<p>$$<br>x^2<br>$$</p>');
    expect(MathTool.clipboardHtml({ latex: '' })).toBe('');
  });

  it('is found by Notion\'s search words', () => {
    const toolbox = MathTool.toolbox;
    const entry = Array.isArray(toolbox) ? toolbox[0] : toolbox;

    expect(entry.titleKey).toBe('math');
    expect(entry.searchTerms).toEqual(expect.arrayContaining(['latex', 'math', 'block', 'equation', '$$', 'formula', 'tex']));
  });

  it('heads its block menu with its title and holds no children', () => {
    expect(MathTool.blockMenu).toEqual({ titled: true });
    expect(MathTool.acceptsChildren).toBe(false);
    expect(MathTool.isReadOnlySupported).toBe(true);
  });
});
