import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

const render = vi.hoisted(() => ({
  next: (): Promise<string> => Promise.resolve('<svg><text>MERMAID-DIAGRAM</text></svg>'),
}));

vi.mock('../../../src/tools/code/mermaid-loader', () => ({
  renderMermaid: (): Promise<string> => render.next(),
}));

const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
};

const pickLanguage = async (b: Booted, id: string, name: string): Promise<void> => {
  holderOf(b.root, id).querySelector<HTMLElement>('[data-blok-testid="code-language-btn"]')?.click();
  await settle();
  const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  if (row === undefined) {
    throw new Error(`no picker row ${name}`);
  }
  press(row);
  await settle();
};

/**
 * A code block switched to mermaid renders a diagram into its preview.
 * Undo back to plain text must leave no trace of it in the block.
 */

describe('code language mermaid, then undo', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no elementFromPoint; the picker's caret restore calls it.
    if (typeof document.elementFromPoint !== 'function') {
      document.elementFromPoint = (): Element | null => null;
    }
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  it('clears the diagram from the preview', async () => {
    const b = await bootExact([
      { id: 'c', type: 'code', data: { code: 'graph TD; A-->B', language: 'plain text' } },
      P('out', 'outside'),
    ]);

    booted = b;
    const before = await snapshot(b.editor, b.root);

    await pickLanguage(b, 'c', 'mermaid');
    b.editor.module.yjsManager.stopCapturing();
    expect(holderOf(b.root, 'c').textContent).toContain('MERMAID-DIAGRAM');

    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(holderOf(b.root, 'c').textContent).not.toContain('MERMAID-DIAGRAM');
    expect(undone.model).toEqual(before.model);
    expect(undone.dom).toEqual(before.dom);
  });

  it('shows the diagram again on redo', async () => {
    const b = await bootExact([
      { id: 'c', type: 'code', data: { code: 'graph TD; A-->B', language: 'plain text' } },
      P('out', 'outside'),
    ]);

    booted = b;
    await pickLanguage(b, 'c', 'mermaid');
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    b.editor.history.undo();
    await settle();
    b.editor.history.redo();
    const redone = await snapshot(b.editor, b.root);

    expect(holderOf(b.root, 'c').textContent).toContain('MERMAID-DIAGRAM');
    expect(redone.dom).toEqual(after.dom);
  });

  it('drops a diagram that finishes after the undo', async () => {
    const late: { resolve: (svg: string) => void } = { resolve: () => undefined };

    render.next = () => new Promise<string>((resolve) => {
      late.resolve = resolve;
    });
    const b = await bootExact([
      { id: 'c', type: 'code', data: { code: 'graph TD; A-->B', language: 'plain text' } },
      P('out', 'outside'),
    ]);

    booted = b;
    await pickLanguage(b, 'c', 'mermaid');
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    late.resolve('<svg><text>MERMAID-DIAGRAM</text></svg>');
    await settle();

    expect(holderOf(b.root, 'c').textContent).not.toContain('MERMAID-DIAGRAM');
  });
});
