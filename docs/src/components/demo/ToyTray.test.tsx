import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { ToyTray } from './ToyTray';

const ITEMS = ['Slash', 'Drag', 'Tables', 'Read-only', 'JSON'].map((title) => ({ title, desc: `${title} text` }));

// jsdom lays nothing out: each slot of the tray gets a box by its place among the blocks.
const SLOTS = [
  [0, 0, 300, 300],
  [316, 0, 300, 300],
  [0, 316, 200, 300],
  [216, 316, 200, 300],
  [432, 316, 200, 300],
];
const slot = (el: HTMLElement) => SLOTS[[...(el.parentElement?.children ?? [])].indexOf(el)] ?? [0, 0, 0, 0];

describe('ToyTray', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Less motion: every glide lands at once, so the test reads the end state.
    vi.mocked(window.matchMedia).mockImplementation((query: string) => ({ matches: query.includes('reduce'), media: query } as MediaQueryList));
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return slot(this)[0]; });
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return slot(this)[1]; });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return slot(this)[2]; });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return slot(this)[3]; });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const blocks = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('.ty')];

  it('lays the five jobs out as colored blocks, the first two wide', () => {
    const { container } = render(<ToyTray items={ITEMS} />);
    const all = blocks(container);

    expect(all.map((b) => b.dataset.toy)).toEqual(['yellow', 'pink', 'blue', 'green', 'orange']);
    expect(all.map((b) => b.classList.contains('wide'))).toEqual([true, true, false, false, false]);
    for (const [k, b] of all.entries()) {
      expect(b.querySelector('h3')).toHaveTextContent(ITEMS[k].title);
      expect(b.querySelector('p')).toHaveTextContent(ITEMS[k].desc);
      expect(b.querySelector('.ty-grip')).not.toBeNull();
      expect(b.querySelector('.ty-art')).toHaveAttribute('aria-hidden', 'true');
    }
    expect(container.querySelector('.ty-key')).toHaveTextContent('/');
  });

  it('moves a dragged block to where it is dropped, and the first two places stay wide', () => {
    const { container } = render(<ToyTray items={ITEMS} />);
    const first = blocks(container)[0];

    fireEvent.pointerDown(first, { button: 0, clientX: 10, clientY: 10 });
    expect(first).toHaveClass('held');
    // Over the fourth place.
    fireEvent.pointerMove(window, { clientX: 300, clientY: 400 });
    fireEvent.pointerUp(window);

    const after = blocks(container);
    expect(after.map((b) => b.querySelector('h3')?.textContent)).toEqual(['Drag', 'Tables', 'Read-only', 'Slash', 'JSON']);
    expect(after.map((b) => b.classList.contains('wide'))).toEqual([true, true, false, false, false]);
    expect(first).not.toHaveClass('held');
  });

  it('ignores a press with any button but the main one', () => {
    const { container } = render(<ToyTray items={ITEMS} />);
    const first = blocks(container)[0];

    fireEvent.pointerDown(first, { button: 2, clientX: 10, clientY: 10 });

    expect(first).not.toHaveClass('held');
  });
});
