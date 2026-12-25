import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { destroy, HINT_DELAY, PASSING_HINT_DELAY, TAB_HINT_DELAY } from '../../../src/components/utils/tooltip';
import { renderHintGallery } from '../../../src/playground/hint-gallery';

describe('playground Hints page', () => {
  let container: HTMLElement;

  const button = (kind: string): HTMLElement => {
    const found = container.querySelector<HTMLElement>(`[data-hint-demo="${kind}"]`);

    if (found === null) throw new Error(`no ${kind} button`);

    return found;
  };
  const isShown = (): boolean => document.getElementById('blok-tooltip')?.closest('[aria-hidden]')?.getAttribute('aria-hidden') === 'false';

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.append(container);
    renderHintGallery(container);
  });

  afterEach(() => {
    destroy();
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it.each([['usual', HINT_DELAY], ['passing', PASSING_HINT_DELAY], ['tab', TAB_HINT_DELAY]])('the %s button shows the real hint after its wait', (kind, wait) => {
    expect(button(kind).textContent).toContain(`${wait} ms`);
    button(kind).dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(wait - 1);
    expect(isShown()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(isShown()).toBe(true);
  });

  it('the button that waits for nothing shows its hint at once', () => {
    button('at-once').dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(0);
    expect(isShown()).toBe(true);
  });

  it.each([['above', 'top'], ['below', 'bottom'], ['beside', 'right']])('the "%s" button has its hint on that side', (kind, placement) => {
    vi.spyOn(button(kind), 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 400, y: 300, width: 120, height: 32 }));
    button(kind).dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(HINT_DELAY);
    expect(document.getElementById('blok-tooltip')?.getAttribute('data-blok-placement')).toBe(placement);
  });

  it('says why, and who decided it', () => {
    expect(container.textContent).toContain('on its way to the text');
    expect(container.textContent).toContain('2026-12-24');
  });
});
