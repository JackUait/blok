/** Markup of a host renderer that React would read in its own way. */
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlokView } from '../src/BlokView';

const show = (html: string): React.ReactElement => (
  <BlokView
    data={{ blocks: [{ type: 'card', data: {} }] }}
    renderers={{ card: () => html }}
    classes={false}
  />
);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BlokView with names React keeps for itself', () => {
  it.each(['ref', 'key', 'children'])('draws an element with a `%s` attribute, and its text', (name) => {
    const { container } = render(show(`<p ${name}="x">Body</p><p ${name}="x">Second</p>`));

    expect(Array.from(container.querySelectorAll('p'), (p) => p.textContent)).toEqual(['Body', 'Second']);
  });

  it('draws an empty element with a `children` attribute', () => {
    const { container } = render(show('<p children="x"></p><hr children="x">'));

    expect(container.querySelector('p')?.textContent).toBe('');
    expect(container.querySelector('hr')).not.toBeNull();
  });
});

describe('BlokView with an iframe', () => {
  // A loaded page keeps the sandbox it was loaded with.
  it('makes a new iframe when its sandbox changes', () => {
    const { container, rerender } = render(show('<iframe src="https://a.example/" sandbox="allow-scripts"></iframe>'));
    const before = container.querySelector('iframe');

    expect(before).not.toBeNull();
    rerender(show('<iframe src="https://a.example/" sandbox=""></iframe>'));
    expect(container.querySelector('iframe')?.getAttribute('sandbox')).toBe('');
    expect(container.querySelector('iframe')).not.toBe(before);
  });

  it('keeps an iframe that did not change', () => {
    const { container, rerender } = render(show('<iframe src="https://a.example/"></iframe>'));
    const before = container.querySelector('iframe');

    rerender(show('<iframe src="https://a.example/"></iframe><p>New</p>'));
    expect(before).not.toBeNull();
    expect(container.querySelector('iframe')).toBe(before);
  });
});
