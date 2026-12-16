import { afterEach, describe, expect, it, vi } from 'vitest';
import { figureInsets } from '../../../../src/tools/image/figure-insets';

const make = (figureLeft: number, figureRight: number): { root: HTMLElement; figure: HTMLElement } => {
  const root = document.createElement('div');
  const figure = document.createElement('div');

  root.style.setProperty('--blok-frame-inset', '2px');
  root.appendChild(figure);
  document.body.appendChild(root);
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 700, 300));
  vi.spyOn(figure, 'getBoundingClientRect').mockReturnValue(new DOMRect(figureLeft, 0, figureRight - figureLeft, 300));

  return { root, figure };
};

describe('figureInsets', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('does not move the handle for a full-width frame on the text edge: Notion keeps it where it is for every block', () => {
    const { root, figure } = make(2, 698);

    expect(figureInsets(root, figure)).toBeUndefined();
  });

  it('moves the handle with a narrower figure, by how far it sits past the text edge', () => {
    const { root, figure } = make(152, 548);

    expect(figureInsets(root, figure)).toEqual({ left: 150, right: 150 });
  });
});
