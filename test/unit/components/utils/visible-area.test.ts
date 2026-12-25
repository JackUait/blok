import { afterEach, describe, expect, it, vi } from 'vitest';

import { visibleArea, watchVisibleArea } from '../../../../src/components/utils/visible-area';

const show = (view: Partial<VisualViewport> | undefined): void => {
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('innerHeight', 844);
  vi.stubGlobal('visualViewport', view);
};

describe('visibleArea', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is the window without a keyboard', () => {
    show({ height: 844, offsetTop: 0, scale: 1 });
    expect(visibleArea()).toEqual({ width: 390, top: 0, bottom: 844, height: 844, covered: 0 });
  });

  it('is the window where the browser does not say', () => {
    show(undefined);
    expect(visibleArea()).toEqual({ width: 390, top: 0, bottom: 844, height: 844, covered: 0 });
  });

  it('ends at the keyboard', () => {
    show({ height: 508, offsetTop: 0, scale: 1 });
    expect(visibleArea()).toEqual({ width: 390, top: 0, bottom: 508, height: 508, covered: 336 });
  });

  it('follows a page that the phone pushed up over the keyboard', () => {
    show({ height: 508, offsetTop: 100, scale: 1 });
    expect(visibleArea()).toEqual({ width: 390, top: 100, bottom: 608, height: 508, covered: 236 });
  });

  it('does not take the bar of a browser for a keyboard', () => {
    show({ height: 785, offsetTop: 0, scale: 1 });
    expect(visibleArea().covered).toBe(0);
    show({ height: 784, offsetTop: 0, scale: 1 });
    expect(visibleArea().covered).toBe(60);
  });

  it('does not take a pinch zoom for a keyboard', () => {
    show({ height: 422, offsetTop: 80, scale: 2 });
    expect(visibleArea()).toEqual({ width: 390, top: 0, bottom: 844, height: 844, covered: 0 });
  });

  it('tells of each change until stopped', () => {
    const view = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
    const seen = vi.fn();

    vi.stubGlobal('visualViewport', view);
    const stop = watchVisibleArea(seen);

    view.dispatchEvent(new Event('resize'));
    view.dispatchEvent(new Event('scroll'));
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
    view.dispatchEvent(new Event('resize'));
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
