import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fadeFrozen, freezePaint } from '../../../../../../src/components/modules/drag/utils/frozenPaint';

const LINE = { content: '""', display: 'block', left: '0px', top: '50px', width: '100px', height: '4px', transform: 'matrix(1, 0, 0, 1, 0, 4)', backgroundColor: 'rgba(35, 131, 226, 0.43)', backgroundImage: 'none', backgroundPosition: '', backgroundSize: '', backgroundRepeat: '', boxShadow: 'none', borderRadius: '0px' };

describe('frozen drop paint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('keeps the paint where it was when frozen, whatever its element does after (a side drop wraps the target in columns)', () => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 100, 100, 50));
    vi.spyOn(window, 'getComputedStyle').mockReturnValue(LINE as unknown as CSSStyleDeclaration);

    const layer = freezePaint([[holder, '::before']]);

    vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 400, 50, 50));
    expect(layer).not.toBeNull();
    fadeFrozen(document.body, layer as HTMLElement);

    const copy = document.querySelector<HTMLElement>('[data-blok-drop-fade] > *');

    expect(copy?.style.left).toBe('10px');
    expect(copy?.style.top).toBe('154px');
    expect(copy?.style.height).toBe('4px');

    vi.advanceTimersByTime(200);
    expect(document.querySelector('[data-blok-drop-fade]')).toBeNull();
  });

  it('freezes nothing when no pseudo-element paints', () => {
    const holder = document.createElement('div');

    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ ...LINE, content: 'none' } as unknown as CSSStyleDeclaration);

    expect(freezePaint([[holder, '::before']])).toBeNull();
  });
});
