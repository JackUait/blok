import { act, waitFor } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { expect } from 'vitest';
import type { UseBlokConfig } from '../../src';
import type { Blok, OutputData } from '@/types';
import { Paragraph } from '../../../../src/tools/paragraph';

/** Tools for a real editor under test. Pass extra entries loosely: tool configs are untyped. */
export const toolsWith = (extra: Record<string, unknown> = {}): UseBlokConfig['tools'] =>
  ({ paragraph: { class: Paragraph }, ...extra });

export const TOOLS = toolsWith();

export const doc = (text: string, id = 'p1'): OutputData => ({
  blocks: [{ id, type: 'paragraph', data: { text } }],
});

export const blockDoc = (type: string, data: Record<string, unknown> = {}, id = 'c1'): OutputData => ({
  blocks: [{ id, type, data }],
});

export const settle = async (ms = 0): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  });
};

/** Waits for the editor, then past its boot frames. */
export const ready = async (get: () => Blok | null): Promise<Blok> => {
  const editor = await waitFor(() => {
    const live = get();

    expect(live).not.toBeNull();

    return live;
  }, { timeout: 5000 });

  await settle(300);

  if (editor === null) {
    throw new Error('the editor never became ready');
  }

  return editor;
};

/** Types into a paragraph the way a browser reports it. */
export const typeInto = (root: HTMLElement, text: string, id = 'p1'): void => {
  const element = root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`);

  if (element === null) {
    throw new Error(`no paragraph ${id}`);
  }
  act(() => {
    element.textContent = text;
    element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'x' }));
  });
};

/** Shows the error that would otherwise unmount the host app. */
export class CrashBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  public state: { error: Error | null } = { error: null };

  public static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  public render(): ReactNode {
    return this.state.error === null ? this.props.children : <div data-testid="crash">{String(this.state.error)}</div>;
  }
}
