import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closestOnce } from '../../../../src/components/utils/closest-once';

describe('closestOnce', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('answers like closest, and asks each element once', () => {
    document.body.innerHTML = '<main class="x"><div><b></b><i class="x"><u></u></i></div></main><p></p>';
    const all = [...document.body.querySelectorAll('*')];
    const expected = all.map((element) => element.closest('.x'));
    const matches = vi.spyOn(Element.prototype, 'matches');
    const find = closestOnce('.x');

    expect([...all, ...all].map(find)).toEqual([...expected, ...expected]);
    // The six elements, the body and the root.
    expect(matches).toHaveBeenCalledTimes(all.length + 2);
    expect(find(null)).toBeNull();
  });
});
