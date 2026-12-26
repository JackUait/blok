/** An editor component on the real core, as the test files that use no mocks start it. */
import { expect, vi } from 'vitest';
import type { Blok } from '@/types';
import { BlokEditor } from '../../src/BlokEditor';
import { solid } from '../../src/solid-runtime';
import type { BlokEditorHandle, BlokEditorProps } from '../../src/types';
import { renderComponent, settle, type RenderedComponent } from './harness';

export const BOOT = { timeout: 30_000 };

/** Wait until `handle` has an editor other than `old`. */
export const readyEditor = async (handle: BlokEditorHandle | null, old: Blok | null = null): Promise<Blok> => {
  const now = (): Blok | null => solid.untrack(() => handle?.instance() ?? null);

  await vi.waitFor(() => {
    // Compared outside `expect`: a failure would print the whole editor.
    expect(now() !== null && now() !== old).toBe(true);
  }, BOOT);
  await settle();
  const editor = now();

  if (editor === null) {
    throw new Error('not ready');
  }

  return editor;
};

export interface StartedEditor extends RenderedComponent<BlokEditorProps> {
  handle: BlokEditorHandle;
  editor: Blok;
}

export const startEditor = async (props: BlokEditorProps, options: { theme?: string } = {}): Promise<StartedEditor> => {
  const box: { handle: BlokEditorHandle | null } = { handle: null };
  const view = renderComponent<BlokEditorProps>(
    BlokEditor,
    {
      ...props,
      ref: (handle) => {
        box.handle = handle;
      },
    },
    options
  );
  const editor = await readyEditor(box.handle);

  if (box.handle === null) {
    throw new Error('no handle');
  }

  return { ...view, handle: box.handle, editor };
};
