import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Block } from '../../../../src/components/block';
import { resolveClickLayer, wrapsOwnInput } from '../../../../src/components/utils/click-layer';

type Box = [left: number, top: number, right: number, bottom: number];

const place = (el: Element, [ left, top, right, bottom ]: Box): void => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}),
  });
};

/**
 * One paragraph-like block: holder 100..140 tall, content box 200..900 wide,
 * an input with 7px top/bottom and 2px side padding filling the content box.
 * The text line is the input's content box grown by 2px: y 105..135, x 200..900.
 */
const mountBlock = (id: string, clickSelects = true, top = 100): { block: Block; holder: HTMLElement; input: HTMLElement; content: HTMLElement } => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-id', id);
  holder.innerHTML = '<div data-blok-element-content=""><div contenteditable="true" style="padding: 7px 2px 7px 2px">Text</div><button>Go</button><span data-blok-own-click=""><b>pic</b></span><i>marker</i></div>';
  document.body.appendChild(holder);
  const content = holder.querySelector('[data-blok-element-content]') as HTMLElement;
  const input = holder.querySelector('[contenteditable]') as HTMLElement;

  place(holder, [ 200, top, 900, top + 40 ]);
  place(content, [ 200, top + 1, 900, top + 39 ]);
  place(input, [ 200, top + 1, 900, top + 39 ]);
  const block = { id, holder, inputs: [ input ], tool: { clickSelects } } as unknown as Block;

  return { block, holder, input, content };
};

describe('resolveClickLayer', () => {
  let blocks: Block[];

  const findBlock = (node: Node): Block | undefined => {
    const holder = node instanceof Element ? node.closest('[data-blok-id]') : node.parentElement?.closest('[data-blok-id]');

    return blocks.find((block) => block.holder === holder);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    blocks = [];
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('gives the caret on the text line, its 2px edge included', () => {
    const { block, input } = mountBlock('p');

    blocks.push(block);

    expect(resolveClickLayer({ findBlock }, input, 400, 120).kind).toBe('text');
    expect(resolveClickLayer({ findBlock }, input, 400, 106).kind).toBe('text');
    expect(resolveClickLayer({ findBlock }, input, 899, 134).kind).toBe('text');
  });

  it('selects on the input padding past the 2px edge: it is the block box, not the text', () => {
    const { block, input } = mountBlock('p');

    blocks.push(block);

    expect(resolveClickLayer({ findBlock }, input, 400, 104)).toEqual({ kind: 'box', block, selects: true });
    expect(resolveClickLayer({ findBlock }, input, 400, 136)).toEqual({ kind: 'box', block, selects: true });
  });

  it('selects on the holder space above the content and on a part with no action', () => {
    const { block, holder } = mountBlock('p');
    const marker = holder.querySelector('i') as HTMLElement;

    blocks.push(block);

    expect(resolveClickLayer({ findBlock }, holder, 400, 100.5)).toEqual({ kind: 'box', block, selects: true });
    expect(resolveClickLayer({ findBlock }, marker, 400, 138)).toEqual({ kind: 'box', block, selects: true });
  });

  it('selects on empty room inside a part that owns only the keyboard (the breadcrumb)', () => {
    const { block, holder } = mountBlock('p');
    const marker = holder.querySelector('i') as HTMLElement;

    marker.setAttribute('data-blok-keyboard-owner', '');
    blocks.push(block);

    expect(resolveClickLayer({ findBlock }, marker, 400, 138)).toEqual({ kind: 'box', block, selects: true });
  });

  it('leaves controls and parts marked data-blok-own-click to their own press, at any depth', () => {
    const { block, holder } = mountBlock('p');

    blocks.push(block);

    expect(resolveClickLayer({ findBlock }, holder.querySelector('button') as HTMLElement, 400, 138).kind).toBe('own');
    expect(resolveClickLayer({ findBlock }, holder.querySelector('b') as HTMLElement, 400, 138).kind).toBe('own');
  });

  it('takes the whole pixel row a fractional holder edge falls in: events carry whole pixels', () => {
    const { block, holder, content, input } = mountBlock('p');

    blocks.push(block);
    place(holder, [ 200, 100.44, 900, 140.44 ]);
    place(content, [ 200, 101.44, 900, 139.44 ]);
    place(input, [ 200, 101.44, 900, 139.44 ]);

    expect(resolveClickLayer({ findBlock }, input, 400, 100)).toEqual({ kind: 'box', block, selects: true });
  });

  it('marks the box of a block that never click-selects, so nothing places a caret there', () => {
    const { block, holder } = mountBlock('t', false);

    blocks.push(block);

    expect(resolveClickLayer({ findBlock }, holder, 400, 100.5)).toEqual({ kind: 'box', block, selects: false });
  });

  it('takes the side band up to 4px outside the content box, where the plate reaches', () => {
    const { block } = mountBlock('p');
    const redactor = document.createElement('div');

    document.body.appendChild(redactor);
    blocks.push(block);
    const hitAt = (x: number): Element | null => (x >= 200 && x <= 900 ? block.holder : redactor);

    expect(resolveClickLayer({ findBlock, hitAt }, redactor, 197, 120)).toEqual({ kind: 'box', block, selects: true });
    expect(resolveClickLayer({ findBlock, hitAt }, redactor, 903, 120)).toEqual({ kind: 'box', block, selects: true });
    expect(resolveClickLayer({ findBlock, hitAt }, redactor, 195, 120).kind).toBe('outside');
  });

  it('looks through the empty room of the toolbar to the band under it, but not through its buttons', () => {
    const { block } = mountBlock('p');
    const actions = document.createElement('div');
    const handle = document.createElement('button');

    actions.setAttribute('data-blok-toolbar-actions', '');
    actions.appendChild(handle);
    document.body.appendChild(actions);
    blocks.push(block);
    const hitAt = (x: number): Element | null => (x >= 200 && x <= 900 ? block.holder : document.body);

    expect(resolveClickLayer({ findBlock, hitAt }, actions, 197, 120)).toEqual({ kind: 'box', block, selects: true });
    expect(resolveClickLayer({ findBlock, hitAt }, handle, 197, 120).kind).toBe('own');
  });

  it('is outside when the press is in a holder but past the block box sideways', () => {
    const { block, holder, content } = mountBlock('p');

    blocks.push(block);
    place(holder, [ 100, 100, 900, 140 ]);
    place(content, [ 200, 101, 900, 139 ]);

    expect(resolveClickLayer({ findBlock }, holder, 150, 120).kind).toBe('outside');
  });

  /** Lays the text of every element under `root` on one line box, as a range over it reports. */
  const layText = (box: Box): void => {
    const [ left, top, right, bottom ] = box;
    const rect = { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) };

    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => [ rect ],
    });
  };

  afterEach(() => {
    Reflect.deleteProperty(Range.prototype, 'getClientRects');
  });

  it('gives no select on the rendered text of a read-only line, whose field is no longer an input', () => {
    const { block, input } = mountBlock('p');

    input.setAttribute('contenteditable', 'false');
    Object.assign(block, { inputs: [] });
    blocks.push(block);
    layText([ 200, 108, 260, 132 ]);

    expect(resolveClickLayer({ findBlock }, input, 210, 120).kind).toBe('text');
  });

  it('gives no select on plain text a tool renders outside its inputs', () => {
    const { block, holder } = mountBlock('p');
    const note = document.createElement('p');

    note.textContent = 'A plain sentence';
    holder.querySelector('[data-blok-element-content]')?.appendChild(note);
    blocks.push(block);
    layText([ 300, 136, 400, 139 ]);

    expect(resolveClickLayer({ findBlock }, note, 350, 137).kind).toBe('text');
  });

  it('keeps the empty end of a read-only line text, as on an editable page (RULES E1)', () => {
    const { block, holder, input } = mountBlock('p');

    holder.setAttribute('data-blok-readonly', '');
    input.setAttribute('contenteditable', 'false');
    Object.assign(block, { inputs: [] });
    blocks.push(block);
    layText([ 200, 108, 260, 132 ]);

    expect(resolveClickLayer({ findBlock }, input, 600, 120).kind).toBe('text');
    // The field's padding is still the block box.
    expect(resolveClickLayer({ findBlock }, input, 600, 104)).toEqual({ kind: 'box', block, selects: true });
  });

  it('still selects beside plain rendered text, and on text that cannot be selected (a list marker)', () => {
    const { block, holder, input } = mountBlock('p');
    const marker = holder.querySelector('i') as HTMLElement;

    input.removeAttribute('contenteditable');
    Object.assign(block, { inputs: [] });
    marker.style.userSelect = 'none';
    blocks.push(block);
    layText([ 200, 108, 260, 132 ]);

    expect(resolveClickLayer({ findBlock }, input, 600, 120)).toEqual({ kind: 'box', block, selects: true });
    expect(resolveClickLayer({ findBlock }, marker, 210, 120)).toEqual({ kind: 'box', block, selects: true });
  });

  it('leaves a focusable custom control or an ARIA widget to its own press, so it takes focus', () => {
    const { block, holder } = mountBlock('p');
    const content = holder.querySelector('[data-blok-element-content]') as HTMLElement;

    content.insertAdjacentHTML('beforeend', '<div tabindex="0" id="focus-me"></div><div role="option" id="opt"></div><div role="slider" id="knob"></div>');
    blocks.push(block);

    [ 'focus-me', 'opt', 'knob' ].forEach((id) => {
      expect(resolveClickLayer({ findBlock }, holder.querySelector(`#${id}`) as HTMLElement, 400, 138).kind).toBe('own');
    });
  });

  it('is outside when no block is under the press', () => {
    const lone = document.createElement('div');

    document.body.appendChild(lone);

    expect(resolveClickLayer({ findBlock, hitAt: () => lone }, lone, 10, 10).kind).toBe('outside');
  });
});

describe('wrapsOwnInput', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is true around the block own field and false around a nested block field', () => {
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-id', 'db');
    holder.innerHTML = '<div class="row"><div contenteditable="true">Title</div></div><div class="cell"><div data-blok-id="child"><div contenteditable="true">Cell</div></div></div>';
    document.body.appendChild(holder);
    const [ title, cell ] = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable]'));
    const block = { holder, inputs: [ title, cell ] } as unknown as Block;

    expect(wrapsOwnInput(block, holder.querySelector('.row') as Element)).toBe(true);
    expect(wrapsOwnInput(block, holder.querySelector('.cell') as Element)).toBe(false);
    expect(wrapsOwnInput(block, title)).toBe(false);
  });
});
