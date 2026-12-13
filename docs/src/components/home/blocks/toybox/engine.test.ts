import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToyBox } from './engine.js';
import { TOY_PIECES } from './shapes';

describe('toy box engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives no scene and throws nothing when the canvas has no WebGL', () => {
    const box = document.createElement('div');
    const canvas = document.createElement('canvas');
    const getContext = vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    box.append(canvas);

    const toy = createToyBox(box, canvas, {
      look: 'slim',
      upright: true,
      eyes: false,
      pieces: TOY_PIECES.map(([label, w, h]) => [label, w, h, '#f6f4ee']),
      font: 'sans-serif',
    });

    expect(toy).toBeNull();
    expect(getContext).toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });
});
