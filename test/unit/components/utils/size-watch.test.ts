import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SizeWatch } from '../../../../src/components/utils/size-watch';
import { fakeResizeObserver } from '../../helpers/fake-resize-observer';

describe('SizeWatch', () => {
  const page: { observer: ReturnType<typeof fakeResizeObserver> | null } = { observer: null };
  const element = document.createElement('div');
  const setHeight = (height: number): void => {
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, height));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    page.observer = fakeResizeObserver();
    setHeight(20);
  });

  afterEach(() => {
    page.observer?.restore();
    vi.restoreAllMocks();
  });

  it('says nothing for the first report of an unchanged element', () => {
    const changed = vi.fn();

    new SizeWatch(changed).watch(element, element.getBoundingClientRect());
    page.observer?.report(element);

    expect(changed).not.toHaveBeenCalled();
  });

  it('tells of a size that changed before the first report, once, and forgets', () => {
    const changed = vi.fn();

    new SizeWatch(changed).watch(element, element.getBoundingClientRect());
    setHeight(40);
    page.observer?.report(element);
    page.observer?.report(element);

    expect(changed).toHaveBeenCalledTimes(1);
    expect(page.observer?.watched()).toBe(0);
  });

  it('watches nothing after clear', () => {
    const changed = vi.fn();
    const watch = new SizeWatch(changed);

    watch.watch(element, element.getBoundingClientRect());
    watch.clear();
    setHeight(40);
    page.observer?.report(element);

    expect(changed).not.toHaveBeenCalled();
  });
});
