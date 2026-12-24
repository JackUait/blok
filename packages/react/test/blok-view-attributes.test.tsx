import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { blocksToHtml } from '@bloklabs/core/view';
import { BlokView } from '../src';
import type { OutputData } from '@/types';

const card: OutputData = { blocks: [{ type: 'card', data: {} }] };

/** Draws `html` from a custom renderer and returns the element the selector finds. */
const draw = (html: string, selector: string): HTMLElement => {
  const renderers = { card: (): string => html };

  expect(blocksToHtml(card, { renderers })).toBe(html);
  const { container } = render(<BlokView data={card} renderers={renderers} classes={false} />);
  const found = container.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`nothing matches ${selector}`);
  }

  return found;
};

describe('BlokView checkboxes', () => {
  it('follow data', () => {
    const todo = (checked: boolean): OutputData => ({ blocks: [{ id: 'l', type: 'list', data: { text: 'todo', style: 'checklist', checked } }] });
    const view = render(<BlokView data={todo(false)} />);
    const isTicked = (): boolean | undefined => view.container.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked;

    expect(isTicked()).toBe(false);
    view.rerender(<BlokView data={todo(true)} />);
    expect(isTicked()).toBe(true);
    view.rerender(<BlokView data={todo(false)} />);
    expect(isTicked()).toBe(false);
  });
});

describe('BlokView inline styles from a custom renderer', () => {
  it('keep a data: URL whole', () => {
    expect(draw('<div data-target="" style="background-image:url(data:image/png;base64,AAAA);color:red">x</div>', '[data-target]').style.backgroundImage)
      .toContain('base64,AAAA');
  });

  it('keep a semicolon inside quotes', () => {
    const { style } = draw('<div data-target="" style="--sep:\'a;b\';color:red">x</div>', '[data-target]');

    expect(style.getPropertyValue('--sep')).toBe("'a;b'");
    expect(style.color).toBe('red');
  });

  it('apply a value marked !important', () => {
    expect(draw('<div data-target="" style="color:red !important">x</div>', '[data-target]').style.color).toBe('red');
  });
});

describe('BlokView value attribute', () => {
  it.each([
    ['progress', '<progress value="3" max="10"></progress>', '3'],
    ['li', '<ol><li value="5">x</li></ol>', '5'],
    ['meter', '<meter value="0.5"></meter>', '0.5'],
    ['button', '<button value="go">x</button>', 'go'],
  ])('stays on <%s>', (tag, html, value) => {
    expect(draw(html, tag).getAttribute('value')).toBe(value);
  });
});
