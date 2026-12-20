import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DropParentTint, DROP_PARENT_FADE_OUT_MS } from '../../../../../../src/components/modules/drag/utils/DropParentTint';

const ATTR = 'data-blok-drop-parent';

/** A holder whose content box sits 20px in from the left and 30px from the right. */
const makeHolder = (): HTMLElement => {
  const holder = document.createElement('div');
  const content = document.createElement('div');

  content.setAttribute('data-blok-element-content', '');
  holder.appendChild(content);
  document.body.appendChild(holder);

  vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 40));
  vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 0, 450, 40));

  return holder;
};

describe('DropParentTint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('takes its own top and bottom when given: a nested toggle\'s halo ends at its last child, not its plate', () => {
    const tint = new DropParentTint();
    const holder = makeHolder();

    tint.show(holder, 1, 0, 0, { top: 2, bottom: 8 });

    expect(holder.style.getPropertyValue('--drop-parent-top')).toBe('2px');
    expect(holder.style.getPropertyValue('--drop-parent-bottom')).toBe('8px');

    tint.clear();

    expect(holder.style.getPropertyValue('--drop-parent-top')).toBe('');
    expect(holder.style.getPropertyValue('--drop-parent-bottom')).toBe('');
  });

  it('marks the container and pulls the tint in to its content box', () => {
    const tint = new DropParentTint();
    const holder = makeHolder();

    tint.show(holder);

    expect(holder.getAttribute(ATTR)).toBe('');
    expect(holder.style.getPropertyValue('--drop-parent-left')).toBe('20px');
    expect(holder.style.getPropertyValue('--drop-parent-right')).toBe('30px');
  });

  it('fades the old container out and removes its mark when the target changes', () => {
    const tint = new DropParentTint();
    const first = makeHolder();
    const second = makeHolder();

    tint.show(first);
    tint.show(second);

    expect(first.getAttribute(ATTR)).toBe('leaving');
    expect(second.getAttribute(ATTR)).toBe('');

    vi.advanceTimersByTime(DROP_PARENT_FADE_OUT_MS);

    expect(first.hasAttribute(ATTR)).toBe(false);
    expect(first.style.getPropertyValue('--drop-parent-left')).toBe('');
    expect(second.getAttribute(ATTR)).toBe('');
  });

  it('keeps the same container shown without restarting its fade-in', () => {
    const tint = new DropParentTint();
    const holder = makeHolder();

    tint.show(holder);
    const setAttribute = vi.spyOn(holder, 'setAttribute');

    tint.show(holder);

    expect(setAttribute).not.toHaveBeenCalled();
    expect(holder.getAttribute(ATTR)).toBe('');
  });

  it('brings back a container that is still fading out', () => {
    const tint = new DropParentTint();
    const holder = makeHolder();

    tint.show(holder);
    tint.show(null);
    tint.show(holder);
    vi.advanceTimersByTime(DROP_PARENT_FADE_OUT_MS);

    expect(holder.getAttribute(ATTR)).toBe('');
  });

  it('show(null) fades the current container out', () => {
    const tint = new DropParentTint();
    const holder = makeHolder();

    tint.show(holder);
    tint.show(null);

    expect(holder.getAttribute(ATTR)).toBe('leaving');

    vi.advanceTimersByTime(DROP_PARENT_FADE_OUT_MS);

    expect(holder.hasAttribute(ATTR)).toBe(false);
  });

  it('clear() removes every mark at once', () => {
    const tint = new DropParentTint();
    const first = makeHolder();
    const second = makeHolder();

    tint.show(first);
    tint.show(second);
    tint.clear();

    expect(first.hasAttribute(ATTR)).toBe(false);
    expect(second.hasAttribute(ATTR)).toBe(false);
    expect(second.style.getPropertyValue('--drop-parent-right')).toBe('');
  });
});
