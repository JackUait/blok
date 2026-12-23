import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AttributeWatch } from '../../../../src/components/utils/attribute-watch';

describe('AttributeWatch', () => {
  let root: HTMLElement;
  let watch: AttributeWatch;

  beforeEach(() => {
    vi.clearAllMocks();
    root = document.createElement('div');
    root.innerHTML = '<p>text</p><section></section>';
    watch = new AttributeWatch(root, 'data-mark');
  });

  afterEach(() => {
    watch.disconnect();
    vi.restoreAllMocks();
  });

  it('sees a mark set, removed, or moved in with a subtree in the same task', () => {
    expect(watch.hasMatch).toBe(false);

    root.querySelector('p')?.setAttribute('data-mark', '');
    expect(watch.hasMatch).toBe(true);

    root.querySelector('p')?.removeAttribute('data-mark');
    expect(watch.hasMatch).toBe(false);

    const added = document.createElement('div');

    added.innerHTML = '<i data-mark></i>';
    root.querySelector('section')?.append(added);
    expect(watch.hasMatch).toBe(true);

    added.remove();
    expect(watch.hasMatch).toBe(false);
  });

  it('sees a mark whose record was already delivered', async () => {
    root.querySelector('p')?.setAttribute('data-mark', '');
    await Promise.resolve();

    expect(watch.hasMatch).toBe(true);
  });

  it('does not scan the root again while nothing can have changed the answer', () => {
    const scan = vi.spyOn(root, 'querySelector');

    root.append(document.createElement('p'));

    expect(watch.hasMatch).toBe(false);
    expect(watch.hasMatch).toBe(false);
    expect(scan).not.toHaveBeenCalled();
  });
});
