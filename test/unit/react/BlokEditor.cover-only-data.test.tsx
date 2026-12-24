import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlokEditor } from '../../../packages/react/src/BlokEditor';
import { Paragraph } from '../../../src/tools/paragraph';
import type { Blok, OutputData } from '../../../types';

const page = (coverId: string): OutputData => ({
  title: 'T',
  cover: { type: 'gallery', id: coverId },
  blocks: [{ id: 'a', type: 'paragraph', data: { text: 'a' } }],
});

const tools = { paragraph: Paragraph };

describe('BlokEditor data that only changes the cover', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the new cover', async () => {
    const onReady = vi.fn<(editor: Blok) => void>();
    const view = render(<BlokEditor tools={tools} onReady={onReady} data={page('dusk')} />);

    await vi.waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: 20_000 });
    const editor = onReady.mock.calls[0][0];

    await act(async () => { view.rerender(<BlokEditor tools={tools} onReady={onReady} data={page('dawn')} />); });

    await vi.waitFor(() => expect(editor.title.cover.get()).toEqual({ type: 'gallery', id: 'dawn' }), { timeout: 5_000 });
    view.unmount();
  }, 30_000);
});
