import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { API } from '../../../../types';

import { TOGGLE_ATTR } from '../../../../src/tools/toggle/constants';
import { updateBodyPlaceholderVisibility, updateToggleEmptyState } from '../../../../src/tools/toggle/toggle-lifecycle';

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

// Every toggle runs this on every add or remove in the document.
describe('updateBodyPlaceholderVisibility', () => {
  const getChildren = vi.fn(() => []);
  const api = { blocks: { getChildren } } as unknown as API;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['closed', false, false],
    ['read-only', true, true],
    ['open and empty', true, false],
  ])('reports no change to the page when a %s toggle is already right', (_, isOpen, readOnly) => {
    const placeholder = document.createElement('div');
    const observer = new MutationObserver(() => undefined);

    updateBodyPlaceholderVisibility(placeholder, api, 'toggle', isOpen, readOnly);
    observer.observe(placeholder, { attributes: true });
    updateBodyPlaceholderVisibility(placeholder, api, 'toggle', isOpen, readOnly);

    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
  });

  it('never looks up the children of a closed toggle', () => {
    updateBodyPlaceholderVisibility(document.createElement('div'), api, 'toggle', false, false);

    expect(getChildren).not.toHaveBeenCalled();
  });
});
