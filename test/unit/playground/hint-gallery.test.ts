import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { destroy, HINT_DELAY, PASSING_HINT_DELAY } from '../../../src/components/utils/tooltip';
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

  it.each([['usual', HINT_DELAY], ['passing', PASSING_HINT_DELAY]])('the %s button shows the real hint after its wait', (kind, wait) => {
    expect(button(kind).textContent).toContain(`${wait} ms`);
    button(kind).dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(wait - 1);
    expect(isShown()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(isShown()).toBe(true);
  });

  it('says why, and who decided it', () => {
    expect(container.textContent).toContain('on its way to the text');
    expect(container.textContent).toContain('2026-12-24');
  });
});
