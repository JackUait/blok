/** All code blocks on a page share one adopted stylesheet with the token colors. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blok } from '../../../../src/blok';
import { CodeTool } from '../../../../src/tools/code';
import { openFilePreview } from '../../../../src/tools/file/preview-modal';
import { openMathEditor } from '../../../../src/tools/math/editor';
import type { Blocks } from '../../../../types/api';

const frames = async (): Promise<void> => {
  for (const _frame of [1, 2, 3]) {
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
  }
};

const tokenSheets = (): number => document.adoptedStyleSheets
  .filter((sheet) => Array.from(sheet.cssRules).some((rule) => rule.cssText.includes('.blok-code .token'))).length;

describe('the token colors of code blocks', () => {
  const holder = document.createElement('div');
  let editor: Blok | null = null;

  beforeEach(async () => {
    vi.clearAllMocks();
    document.body.appendChild(holder);
    editor = new Blok({
      holder,
      tools: { code: CodeTool },
      data: {
        blocks: ['one', 'two'].map((id) => ({ id, type: 'code', data: { code: `const ${id} = 1;`, language: 'javascript' } })),
      },
    });
    await editor.isReady;
    await vi.waitFor(() => {
      expect(holder.querySelectorAll('.blok-code .token.keyword')).toHaveLength(2);
    }, { timeout: 20000 });
  }, 60000);

  afterEach(() => {
    editor?.destroy();
    editor = null;
    holder.remove();
    vi.restoreAllMocks();
  });

  const api = (): Blocks => (editor as unknown as { blocks: Blocks }).blocks;

  it('stay after composeBlockData() reads the default data', async () => {
    const destroyed = vi.spyOn(CodeTool.prototype, 'destroy');

    expect(tokenSheets()).toBe(1);
    await api().composeBlockData('code');
    await vi.waitFor(() => expect(destroyed).toHaveBeenCalledTimes(1), { timeout: 5000 });

    expect(tokenSheets()).toBe(1);
  }, 60000);

  it('stay while one highlighted block is left, and go with the last one', async () => {
    // Lets queued highlights finish: a late one would bring the sheet back.
    await frames();
    await api().delete(0);
    expect(tokenSheets()).toBe(1);

    editor?.destroy();
    editor = null;
    expect(tokenSheets()).toBe(0);
  }, 60000);

  const deleteCodeBlocks = async (): Promise<void> => {
    // Lets queued highlights finish: a late one would bring the sheet back.
    await frames();
    editor?.destroy();
    editor = null;
  };

  it.each([
    ['code', 'cup.js', 'const cup = 1;'],
    ['markdown', 'cup.md', '# Cup'],
  ])('stay while a %s file preview is open, and go when it closes', async (_kind, fileName, text) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(text));
    const close = openFilePreview({ url: `https://example.com/${fileName}`, fileName, labels: { close: 'Close' } });

    try {
      await vi.waitFor(() => {
        expect(document.querySelector('.blok-file-preview .blok-code .token')).not.toBeNull();
      }, { timeout: 20000 });
      await deleteCodeBlocks();
      expect(tokenSheets()).toBe(1);
    } finally {
      close();
    }
    expect(tokenSheets()).toBe(0);
  }, 60000);

  it('do not come back when a file preview closes before its colors are ready', async () => {
    await deleteCodeBlocks();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('# Cup'));
    const close = openFilePreview({ url: 'https://example.com/cup.md', fileName: 'cup.md', labels: { close: 'Close' } });
    const source = (): Element | null => document.querySelector('[data-role="file-preview-md-raw"]');
    // The colors come later, so close in the same turn the text arrives.
    const arrived = new Promise<void>((resolve) => {
      new MutationObserver((_records, observer) => {
        if (source() !== null) {
          observer.disconnect();
          expect(source()?.querySelector('.token')).toBeNull();
          close();
          resolve();
        }
      }).observe(document.body, { childList: true, subtree: true });
    });

    await arrived;
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(tokenSheets()).toBe(0);
  }, 60000);

  it('stay while the equation editor is open, and go when it closes', async () => {
    const math = openMathEditor({
      anchor: holder,
      value: '\\frac{1}{2}',
      i18n: { t: (key: string): string => key } as Parameters<typeof openMathEditor>[0]['i18n'],
      onInput: () => undefined,
      onClose: () => undefined,
    });

    try {
      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-math-source] .token')).not.toBeNull();
      }, { timeout: 20000 });
      await deleteCodeBlocks();
      expect(tokenSheets()).toBe(1);
    } finally {
      math.close();
    }
    expect(tokenSheets()).toBe(0);
  }, 60000);
});
