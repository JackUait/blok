import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { scrollPageToTop } from '../../../../src/components/breadcrumbs/scroll-to-top';

const scroller = (): HTMLElement => {
  const box = document.createElement('div');

  box.style.overflowY = 'auto';
  Object.defineProperty(box, 'scrollHeight', { value: 2000 });
  Object.defineProperty(box, 'clientHeight', { value: 500 });
  box.scrollTo = vi.fn();

  return box;
};

describe('scrollPageToTop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('scrolls the nearest scrolling ancestor to its top', () => {
    const outer = scroller();
    const crumb = document.createElement('span');

    outer.append(crumb);
    document.body.append(outer);
    const windowScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    scrollPageToTop(crumb);

    expect(outer.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    expect(windowScroll).not.toHaveBeenCalled();
  });

  it('scrolls the window when nothing around the crumb scrolls', () => {
    const crumb = document.createElement('span');

    document.body.append(crumb);
    const windowScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    scrollPageToTop(crumb);

    expect(windowScroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });
});
