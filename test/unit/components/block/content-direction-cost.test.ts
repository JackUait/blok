import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { syncContentDirection } from '../../../../src/components/block/content-direction';

/** A block holder whose tool root holds `fields` editable fields with `text` each. */
const blockWith = (fields: number, text: string): { holder: HTMLElement; content: HTMLElement; root: HTMLElement } => {
  const holder = document.createElement('div');
  const content = document.createElement('div');
  const root = document.createElement('div');

  holder.setAttribute('data-blok-element', '');
  root.innerHTML = Array.from({ length: fields }, () => `<div contenteditable="true">${text}</div>`).join('');
  content.appendChild(root);
  holder.appendChild(content);
  document.body.appendChild(holder);

  return { holder, content, root };
};

describe('syncContentDirection cost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('does not inspect each field of a block whose text has no strong letter (an empty 100x100 table)', () => {
    const { holder, content, root } = blockWith(50, '12 ');
    const closest = vi.spyOn(Element.prototype, 'closest');

    content.setAttribute('dir', 'rtl');
    syncContentDirection(content, root, holder, false);

    expect(closest).not.toHaveBeenCalled();
    expect(content.hasAttribute('dir')).toBe(false);
  });

  it('does not inspect the fields of nested blocks (a filled 100x100 table)', () => {
    const { holder, content, root } = blockWith(0, '');

    root.innerHTML = '<div data-blok-element><div contenteditable="true">Line</div></div>'.repeat(50)
      + '<div contenteditable="true">مرحبا</div>';
    const closest = vi.spyOn(Element.prototype, 'closest');

    syncContentDirection(content, root, holder, false);

    expect(closest.mock.calls.length).toBeLessThan(10);
    expect(content.getAttribute('dir')).toBe('rtl');
  });

  it('reads its own fields when the block itself sits in another block', () => {
    const { holder, content, root } = blockWith(1, 'Line');
    const outer = document.createElement('div');

    outer.setAttribute('data-blok-element', '');
    document.body.appendChild(outer);
    outer.appendChild(holder);
    syncContentDirection(content, root, holder, false);

    expect(content.getAttribute('dir')).toBe('ltr');
  });

  it.each([
    ['plain text', 'Line 1', 0],
    ['marks', '<b>1</b> <i>Line</i>', 0],
    ['a run with its own direction', '<span dir="rtl">مرحبا</span> Line', 1],
  ])('walks a field only when it holds text that is not its own: %s', (_name, text, walks) => {
    const { holder, content, root } = blockWith(2, text);
    const walk = vi.spyOn(document, 'createTreeWalker');

    syncContentDirection(content, root, holder, false);

    expect(walk.mock.calls.length).toBe(walks);
    expect(content.getAttribute('dir')).toBe('ltr');
  });

  it('still reads the direction from the first strong letter', () => {
    const { holder, content, root } = blockWith(2, 'مرحبا');

    syncContentDirection(content, root, holder, false);

    expect(content.getAttribute('dir')).toBe('rtl');
  });
});
