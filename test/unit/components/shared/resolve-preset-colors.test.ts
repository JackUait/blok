import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyBlockColor } from '../../../../src/components/shared/block-color';
import { resolvePresetColorVars } from '../../../../src/components/shared/resolve-preset-colors';

describe('resolvePresetColorVars', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('copies a block fill as Notion\'s light fill, so other apps see the color', () => {
    const block = document.createElement('div');

    applyBlockColor(block, { backgroundColor: 'gray' });

    expect(resolvePresetColorVars(block.getAttribute('style') ?? '')).toBe('background-color: #f0efed;');
  });

  it('keeps the preset literal for inline highlights', () => {
    expect(resolvePresetColorVars('background-color: var(--blok-blue-fill-soft-overlay);')).toBe('background-color: #e7f3f8;');
  });

});
