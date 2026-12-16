import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

import { lastUsedColor, rememberColor, resetLastUsedColor } from '../../../../src/components/shared/last-used-color';

describe('last-used-color', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetLastUsedColor();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts on the yellow background, as Notion does', () => {
    expect(lastUsedColor()).toEqual({ field: 'backgroundColor', name: 'yellow' });
  });

  it('keeps the last colour picked', () => {
    rememberColor('textColor', 'red');

    expect(lastUsedColor()).toEqual({ field: 'textColor', name: 'red' });
  });
});
