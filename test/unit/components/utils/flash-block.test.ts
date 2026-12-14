import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLASH_ATTR, FLASH_MS, FLASH_REDUCED_MS, flashBlock } from '../../../../src/components/utils/flash-block';

const setReducedMotion = (reduce: boolean): void => {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: reduce && query === '(prefers-reduced-motion: reduce)',
  })));
};

describe('flashBlock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    setReducedMotion(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the plate for 750ms plus a 200ms fade out, as Notion does', () => {
    expect(FLASH_MS).toBe(950);
    expect(FLASH_REDUCED_MS).toBe(750);
  });

  it('marks the content element, where the plate marks live, and leaves the holder bare', () => {
    const holder = document.createElement('div');
    const content = document.createElement('div');

    content.setAttribute('data-blok-element-content', '');
    holder.append(content);

    flashBlock(holder);

    expect(content.hasAttribute(FLASH_ATTR)).toBe(true);
    expect(holder.hasAttribute(FLASH_ATTR)).toBe(false);

    vi.advanceTimersByTime(FLASH_MS);
    expect(content.hasAttribute(FLASH_ATTR)).toBe(false);
  });

  it('marks the holder, then clears the mark once the flash is over', () => {
    const holder = document.createElement('div');

    flashBlock(holder);

    expect(holder.hasAttribute(FLASH_ATTR)).toBe(true);

    vi.advanceTimersByTime(FLASH_MS - 1);
    expect(holder.hasAttribute(FLASH_ATTR)).toBe(true);

    vi.advanceTimersByTime(1);
    expect(holder.hasAttribute(FLASH_ATTR)).toBe(false);
  });

  it('with reduced motion, holds the static plate 750ms and then drops it', () => {
    setReducedMotion(true);

    const holder = document.createElement('div');

    flashBlock(holder);

    vi.advanceTimersByTime(FLASH_REDUCED_MS - 1);
    expect(holder.hasAttribute(FLASH_ATTR)).toBe(true);

    vi.advanceTimersByTime(1);
    expect(holder.hasAttribute(FLASH_ATTR)).toBe(false);
  });

  it('ignores a second flash while one is showing, so the first timer still clears it', () => {
    const holder = document.createElement('div');

    flashBlock(holder);
    vi.advanceTimersByTime(500);
    flashBlock(holder);
    vi.advanceTimersByTime(FLASH_MS - 500);

    expect(holder.hasAttribute(FLASH_ATTR)).toBe(false);
  });

  it('can flash again after the first flash ended', () => {
    const holder = document.createElement('div');

    flashBlock(holder);
    vi.advanceTimersByTime(FLASH_MS);
    flashBlock(holder);

    expect(holder.hasAttribute(FLASH_ATTR)).toBe(true);
  });
});
