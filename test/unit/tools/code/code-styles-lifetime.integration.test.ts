/** All code blocks on a page share one adopted stylesheet with the token colors. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blok } from '../../../../src/blok';
import { CodeTool } from '../../../../src/tools/code';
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
});
