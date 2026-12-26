import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DragCursor } from '../../../../../../src/components/modules/drag/utils/dragCursor';

const MARK = 'data-blok-drag-cursor';

/** An editor with `count` root blocks, each with text two levels down, and a toolbar beside the blocks. */
const build = (count: number): { wrapper: HTMLElement; redactor: HTMLElement; toolbar: HTMLElement; blocks: Element[] } => {
  const wrapper = document.createElement('div');

  wrapper.innerHTML = `<div data-blok-redactor>${'<div><p><b>text</b></p></div>'.repeat(count)}</div><div><button></button></div>`;
  document.body.appendChild(wrapper);

  const [redactor, toolbar] = Array.from(wrapper.children) as HTMLElement[];

  return { wrapper, redactor, toolbar, blocks: Array.from(redactor.children) };
};

const markedIn = (blocks: Element[]): number[] =>
  blocks.flatMap((block, index) => block.hasAttribute(MARK) ? [index] : []);

describe('DragCursor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'elementFromPoint');
    document.body.innerHTML = '';
  });

  it('marks the root block under the pointer and its neighbors, not the whole document', () => {
    const { wrapper, redactor, blocks } = build(500);
    const cursor = new DragCursor(wrapper, redactor);

    cursor.moveTo(blocks[250].querySelector('b'));

    const marked = markedIn(blocks);

    expect(marked).toContain(250);
    expect(marked).toContain(249);
    expect(marked).toContain(251);
    expect(marked.length).toBeLessThan(100);
    expect(redactor.querySelectorAll(`[${MARK}] [${MARK}]`)).toHaveLength(0);
  });

  it('marks a block the pointer jumps to', () => {
    const { wrapper, redactor, blocks } = build(500);
    const cursor = new DragCursor(wrapper, redactor);

    cursor.moveTo(blocks[0]);
    cursor.moveTo(blocks[400]);

    expect(markedIn(blocks)).toEqual(expect.arrayContaining([0, 400]));
  });

  it('marks editor parts beside the blocks', () => {
    const { wrapper, redactor, toolbar } = build(3);

    new DragCursor(wrapper, redactor).moveTo(toolbar.querySelector('button'));

    expect(toolbar.hasAttribute(MARK)).toBe(true);
  });

  it('marks nothing for the page, the editor itself or no element', () => {
    const { wrapper, redactor } = build(3);
    const outside = document.createElement('p');
    const cursor = new DragCursor(wrapper, redactor);

    document.body.appendChild(outside);
    [null, outside, document.body, wrapper, redactor].forEach((element) => cursor.moveTo(element));

    expect(document.querySelectorAll(`[${MARK}]`)).toHaveLength(0);
  });

  it('takes every mark off at the end, also from a block that moved', () => {
    const { wrapper, redactor, blocks } = build(50);
    const cursor = new DragCursor(wrapper, redactor);

    cursor.moveTo(blocks[10]);
    blocks[40].appendChild(blocks[10]);
    cursor.clear();

    expect(document.querySelectorAll(`[${MARK}]`)).toHaveLength(0);
  });

  it('follows a scroll under a still pointer, until the end', () => {
    const { wrapper, redactor, blocks } = build(500);
    const cursor = new DragCursor(wrapper, redactor);
    const under = vi.fn((): Element | null => blocks[300]);

    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: under });
    cursor.moveTo(blocks[0], { x: 7, y: 9 });
    redactor.dispatchEvent(new Event('scroll'));

    expect(under).toHaveBeenCalledWith(7, 9);
    expect(blocks[300].hasAttribute(MARK)).toBe(true);

    cursor.clear();
    redactor.dispatchEvent(new Event('scroll'));

    expect(under).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(`[${MARK}]`)).toHaveLength(0);
  });

  it('looks under the pointer again only when a scroll nears the end of the marked blocks', () => {
    const { wrapper, redactor, blocks } = build(500);
    const cursor = new DragCursor(wrapper, redactor);
    const scroll = { top: 0 };
    const under = vi.fn((): Element | null => blocks[Math.floor((scroll.top + 400) / 30)]);

    blocks.forEach((block, index) => {
      vi.spyOn(block, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, index * 30 - scroll.top, 600, 30));
    });
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: under });
    cursor.moveTo(blocks[13], { x: 7, y: 400 });

    for (let step = 1; step <= 100; step++) {
      scroll.top = step * 30;
      redactor.dispatchEvent(new Event('scroll'));
      expect(blocks[13 + step].hasAttribute(MARK)).toBe(true);
      expect(blocks[13 + step + 10].hasAttribute(MARK)).toBe(true);
    }

    expect(under.mock.calls.length).toBeLessThan(10);
  });
});
