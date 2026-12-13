import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ToyBox } from './ToyBox';

const engine = vi.hoisted(() => ({
  loaded: vi.fn(),
  destroy: vi.fn(),
  createToyBox: vi.fn(),
}));

vi.mock('./toybox/engine.js', () => {
  engine.loaded();

  return { createToyBox: engine.createToyBox };
});

type Notice = Pick<IntersectionObserverEntry, 'isIntersecting'>;

const observers: { notify: (batch: Notice[]) => void; options?: IntersectionObserverInit }[] = [];

class ControlledObserver {
  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    observers.push({
      notify: (batch) => callback(batch as IntersectionObserverEntry[], this as unknown as IntersectionObserver),
      options,
    });
  }

  observe(): void {}

  unobserve(): void {}

  disconnect(): void {}
}

const notify = async (batch: Notice[]): Promise<void> => {
  await act(async () => {
    observers[observers.length - 1].notify(batch);
    await Promise.resolve();
  });
};

describe('ToyBox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    observers.length = 0;
    engine.createToyBox.mockReturnValue({ destroy: engine.destroy });
    vi.stubGlobal('IntersectionObserver', ControlledObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders the dark tile with its canvas, the same on the server', () => {
    const markup = '<div class="tile t-blok t-box" id="toybox"><canvas class="box3d" aria-hidden="true"></canvas></div>';

    expect(renderToStaticMarkup(<ToyBox />)).toBe(markup);
    expect(render(<ToyBox />).container.innerHTML).toBe(markup);
  });

  it('loads nothing until the tile is near the viewport', async () => {
    render(<ToyBox />);
    await notify([{ isIntersecting: false }]);

    expect(engine.loaded).not.toHaveBeenCalled();
    expect(engine.createToyBox).not.toHaveBeenCalled();
    expect(observers[0].options?.rootMargin).toBe('300px');
  });

  it('trusts the last notice of a batch, not the first', async () => {
    render(<ToyBox />);
    await notify([{ isIntersecting: true }, { isIntersecting: false }]);

    expect(engine.createToyBox).not.toHaveBeenCalled();

    await notify([{ isIntersecting: false }, { isIntersecting: true }]);
    await waitFor(() => expect(engine.createToyBox).toHaveBeenCalledTimes(1));
  });

  it('starts the Slim box: upright blocks with no eyes, one for each block type', async () => {
    const { container } = render(<ToyBox />);

    await notify([{ isIntersecting: true }]);
    await waitFor(() => expect(engine.createToyBox).toHaveBeenCalledTimes(1));

    const [box, canvas, cfg] = engine.createToyBox.mock.calls[0];

    expect(box).toBe(container.querySelector('#toybox'));
    expect(canvas).toBe(container.querySelector('canvas.box3d'));
    expect(cfg).toMatchObject({ look: 'slim', upright: true, eyes: false });
    expect(cfg.pieces).toHaveLength(16);
    expect(cfg.pieces[0].slice(0, 3)).toEqual(['Heading', 150, 62]);
  });

  it('disposes of the scene when it leaves the page', async () => {
    const { unmount } = render(<ToyBox />);

    await notify([{ isIntersecting: true }]);
    await waitFor(() => expect(engine.createToyBox).toHaveBeenCalledTimes(1));
    unmount();

    expect(engine.destroy).toHaveBeenCalledTimes(1);
  });

  it('never starts a scene for a tile that left before the engine arrived', async () => {
    const { unmount } = render(<ToyBox />);

    act(() => observers[0].notify([{ isIntersecting: true }]));
    unmount();
    await act(async () => { await new Promise((done) => setTimeout(done, 20)); });

    expect(engine.createToyBox).not.toHaveBeenCalled();
  });

  it('stays a plain tile when there is no WebGL', async () => {
    engine.createToyBox.mockReturnValue(null);
    const { container, unmount } = render(<ToyBox />);

    await notify([{ isIntersecting: true }]);
    await waitFor(() => expect(engine.createToyBox).toHaveBeenCalledTimes(1));

    expect(container.querySelector('canvas.box3d')).not.toBeNull();
    expect(() => unmount()).not.toThrow();
  });

  it('stays a plain tile when the scene fails to build', async () => {
    const failures: unknown[] = [];
    const onFail = (event: PromiseRejectionEvent | ErrorEvent): void => { failures.push(event); };

    window.addEventListener('unhandledrejection', onFail);
    window.addEventListener('error', onFail);
    engine.createToyBox.mockImplementation(() => { throw new Error('shader'); });
    const { container } = render(<ToyBox />);

    await notify([{ isIntersecting: true }]);
    await waitFor(() => expect(engine.createToyBox).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
    window.removeEventListener('unhandledrejection', onFail);
    window.removeEventListener('error', onFail);

    expect(failures).toEqual([]);
    expect(container.querySelector('canvas.box3d')).not.toBeNull();
  });
});
