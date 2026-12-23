import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TOGGLE_ATTR } from '../../../../src/tools/toggle/constants';
import { updateToggleEmptyState } from '../../../../src/tools/toggle/toggle-lifecycle';

describe('updateToggleEmptyState', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('writes the attribute only when the answer changes', () => {
    const wrapper = document.createElement('div');
    const slot = document.createElement('div');
    const write = vi.spyOn(wrapper, 'setAttribute');

    updateToggleEmptyState(wrapper, slot);
    updateToggleEmptyState(wrapper, slot);
    expect(wrapper.getAttribute(TOGGLE_ATTR.toggleEmpty)).toBe('true');
    expect(write).toHaveBeenCalledTimes(1);

    slot.textContent = 'text';
    updateToggleEmptyState(wrapper, slot);
    expect(wrapper.getAttribute(TOGGLE_ATTR.toggleEmpty)).toBe('false');
    expect(write).toHaveBeenCalledTimes(2);
  });
});
