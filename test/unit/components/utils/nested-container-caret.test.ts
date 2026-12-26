import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../src/components/block';
import { findCommonNestedContainer } from '../../../../src/components/utils/nested-container-caret';

const lineIn = (container: HTMLElement | null): Block => {
  const holder = document.createElement('div');

  container?.append(holder);

  return { holder } as unknown as Block;
};

const slot = (): HTMLElement => {
  const container = document.createElement('div');

  container.setAttribute('data-blok-nested-blocks', '');

  return container;
};

describe('findCommonNestedContainer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is the container every line sits in, and null for lines of two containers', () => {
    const cell = slot();

    expect(findCommonNestedContainer([lineIn(cell), lineIn(cell)])).toBe(cell);
    expect(findCommonNestedContainer([lineIn(cell), lineIn(slot())])).toBeNull();
  });

  it('does not count a line that is off the page', () => {
    const cell = slot();

    expect(findCommonNestedContainer([lineIn(null), lineIn(cell)])).toBe(cell);
    expect(findCommonNestedContainer([lineIn(null)])).toBeNull();
  });
});
