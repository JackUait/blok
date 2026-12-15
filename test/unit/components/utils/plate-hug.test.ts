import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hugPlate } from '../../../../src/components/utils/plate-hug';

describe('hugPlate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('marks the root as plate parts and the frame as a hugging part', () => {
    const root = document.createElement('div');
    const frame = document.createElement('figure');

    root.appendChild(frame);
    hugPlate(root, frame);

    expect(root.hasAttribute('data-blok-plate-parts')).toBe(true);
    expect(frame.hasAttribute('data-blok-plate-part')).toBe(true);
    expect(frame.hasAttribute('data-blok-plate-hug')).toBe(true);
  });

  it('gives the root its plain plate back when there is no frame', () => {
    const root = document.createElement('div');

    root.setAttribute('data-blok-plate-parts', '');
    hugPlate(root, null);

    expect(root.hasAttribute('data-blok-plate-parts')).toBe(false);
  });
});
