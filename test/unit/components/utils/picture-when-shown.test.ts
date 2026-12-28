import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IconPlus16 } from '../../../../src/components/icons';
import { pictureWhenShown } from '../../../../src/components/utils/picture-when-shown';

describe('pictureWhenShown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws an icon once and hands back the same picture after that', () => {
    const control = document.createElement('button');
    const draw = vi.fn(() => IconPlus16);
    const first = pictureWhenShown(control, draw);

    expect(control.querySelectorAll('svg')).toHaveLength(1);
    expect(pictureWhenShown(control, draw)).toBe(first);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('takes an element made for the control', () => {
    const control = document.createElement('button');
    const picture = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

    expect(pictureWhenShown(control, () => picture)).toBe(picture);
    expect(picture.parentElement).toBe(control);
  });

  it('shows the picture at rest to the browser only when it fades right after', () => {
    const read = vi.spyOn(window, 'getComputedStyle');

    pictureWhenShown(document.createElement('button'), () => IconPlus16);
    expect(read).not.toHaveBeenCalled();

    const fading = document.createElement('button');
    const picture = pictureWhenShown(fading, () => IconPlus16, { fades: true });

    expect(read).toHaveBeenCalledWith(picture);
    pictureWhenShown(fading, () => IconPlus16, { fades: true });
    expect(read).toHaveBeenCalledTimes(1);
  });
});
