import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../src/components/utils/popover/popover-desktop';
import { PopoverItemType } from '../../src/components/utils/popover/components/popover-item';

// The two tests run in order and share one jsdom document.
describe('a popover destroyed in one test is gone when the next test starts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('destroys an open popover whose box is visible', () => {
    // A visible box makes destroy() keep the card for its exit motion, up to 400ms.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.isConnected ? DOMRect.fromRect({ x: 40, y: 100, width: 200, height: 33 }) : DOMRect.fromRect();
    });

    const popover = new PopoverDesktop({
      items: [{ type: PopoverItemType.Default, name: 'stale', title: 'Stale row', onActivate: () => undefined }],
    });

    popover.show();
    popover.destroy();

    expect(document.querySelector('[data-blok-popover]')).not.toBeNull();
  });

  it('starts with no popover from the test before', () => {
    expect(document.querySelector('[data-blok-popover]')).toBeNull();
  });
});
