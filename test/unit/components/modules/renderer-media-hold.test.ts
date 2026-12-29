import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { whenNearViewport } from '../../../../src/components/utils/near-viewport';
import { VideoTool } from '../../../../src/tools/video';
import type { BlokConfig, OutputData } from '../../../../types';
import { FakeObserver } from '../../helpers/fake-intersection-observer';

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  blocks: { render: (data: OutputData) => Promise<void> };
}

const videoPage = (file = 'a.mp4'): OutputData => ({ blocks: [{ id: 'v', type: 'video', data: { url: `https://example.com/${file}` } }] });
const margins = (): Array<string | undefined> => FakeObserver.live().map((observer) => observer.options.rootMargin);

describe('media below the first screen', () => {
  const state: { holder: HTMLDivElement; editor?: Runtime; idle: IdleRequestCallback[] } = { holder: document.createElement('div'), idle: [] };
  const open = (config: Partial<BlokConfig> = {}): Runtime => {
    state.editor = new Blok({
      holder: state.holder,
      tools: { video: VideoTool },
      data: videoPage(),
      ...config,
    }) as unknown as Runtime;

    return state.editor;
  };
  const passIdle = (): void => state.idle.splice(0).forEach((run) => run({ didTimeout: false, timeRemaining: () => 50 }));
  /** Runs idle work again and again: one step of a load can wait for the idle time of another. */
  const settle = async (work: Promise<unknown>): Promise<void> => {
    const timer = setInterval(passIdle, 5);

    await work.finally(() => clearInterval(timer));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    FakeObserver.all = [];
    state.idle = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.stubGlobal('requestIdleCallback', (run: IdleRequestCallback) => state.idle.push(run));
    state.holder = document.createElement('div');
    document.body.appendChild(state.holder);
  });

  afterEach(async () => {
    if (state.editor !== undefined) await settle(state.editor.isReady.catch(() => undefined));
    state.editor?.destroy();
    state.editor = undefined;
    state.holder.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('starts early only once the first screen is ready', async () => {
    const editor = open();

    await vi.waitFor(() => expect(margins()).toEqual(['0px']), { timeout: 4_000 });
    await settle(editor.isReady);
    expect(margins()).toEqual(['1000px 0px']);
  });

  it('waits again when the host shows another document', async () => {
    const editor = open();

    await settle(editor.isReady);
    // Rendering the document that is already shown does nothing.
    const rendered = editor.blocks.render(videoPage('b.mp4'));

    await vi.waitFor(() => expect(margins()).toEqual(['0px']), { timeout: 4_000 });
    await settle(rendered);
    expect(margins()).toEqual(['1000px 0px']);
  });

  it('holds nothing back while the host still loads the document', async () => {
    const answers: Array<(data: OutputData) => void> = [];
    const loading = vi.fn(() => new Promise<OutputData>((resolve) => answers.push(resolve)));
    const editor = open({ data: undefined, persistence: { load: loading, save: () => Promise.resolve() } });

    await vi.waitFor(() => expect(loading).toHaveBeenCalled(), { timeout: 4_000 });
    const cancel = whenNearViewport(document.createElement('div'), vi.fn());

    expect(margins()).toEqual(['1000px 0px']);
    cancel();
    answers[0](videoPage());
    await settle(editor.isReady);
  });

  it('starts early again before the host code of the render, which may throw', async () => {
    const seen: unknown[] = [];
    const editor = open({ onAfterRender: () => seen.push(...margins()) });

    await vi.waitFor(() => expect(margins()).toEqual(['0px']), { timeout: 4_000 });
    await settle(editor.isReady);
    expect(seen).toEqual(['1000px 0px']);
  });
});
