import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type React from 'react';

import { BlokView, useBlokView } from '../src';
import type { OutputData } from '@bloklabs/core';

const paragraphDoc = (text: string): OutputData => ({
  blocks: [{ type: 'paragraph', data: { text } }],
});

describe('BlokView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sets the document direction on the wrapper and each block follows its own text', () => {
    const { container } = render(
      <BlokView
        direction="rtl"
        data={{
          blocks: [
            { type: 'paragraph', data: { text: 'Hello' } },
            { type: 'paragraph', data: { text: '123' } },
          ],
        }}
      />
    );

    expect(container.firstElementChild?.getAttribute('dir')).toBe('rtl');

    const contents = container.querySelectorAll('[data-blok-element] > div');

    expect(contents[0]?.getAttribute('dir')).toBe('ltr');
    expect(contents[1]?.hasAttribute('dir')).toBe(false);
  });

  it('renders semantic HTML synchronously inside a single wrapper div', () => {
    const { container } = render(
      <BlokView
        data={{
          blocks: [
            { type: 'header', data: { text: 'Title', level: 2 } },
            { type: 'paragraph', data: { text: 'Body <b>bold</b>' } },
          ],
        }}
      />
    );

    // Synchronous: no act/waitFor — content is present immediately.
    const wrapper = container.firstElementChild;

    expect(wrapper).toBeInstanceOf(HTMLDivElement);
    expect(wrapper?.children).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Title');
    expect(container.querySelector('p b')).toHaveTextContent('bold');
  });

  it('applies className to the wrapper', () => {
    const { container } = render(<BlokView data={paragraphDoc('x')} className="rich-text" />);

    expect(container.firstElementChild).toHaveClass('rich-text');
  });

  it('sanitizes malicious inline content', () => {
    const { container } = render(
      <BlokView data={paragraphDoc('safe<img src=x onerror="window.pwned=true"><script>window.pwned=true</script>')} />
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('p')).toHaveTextContent('safe');
    expect(Reflect.get(window, 'pwned')).toBeUndefined();
  });

  it('supports custom renderers', () => {
    const { container } = render(
      <BlokView
        data={{ blocks: [{ type: 'shout', data: { text: 'loud' } }] }}
        renderers={{ shout: (data, ctx) => `<aside>${ctx.sanitizeInline(String(data.text))}</aside>` }}
      />
    );

    expect(container.querySelector('aside')).toHaveTextContent('loud');
  });

  it('updates when data changes', () => {
    const { container, rerender } = render(<BlokView data={paragraphDoc('before')} />);

    expect(container.querySelector('p')).toHaveTextContent('before');

    rerender(<BlokView data={paragraphDoc('after')} />);

    expect(container.querySelector('p')).toHaveTextContent('after');
  });

  it('renders a checklist checkbox as a real checkbox input', () => {
    render(
      <BlokView
        data={{
          blocks: [
            { type: 'list', data: { style: 'checklist', text: 'Done thing', checked: true } },
          ],
        }}
      />
    );

    const checkbox = screen.getByRole('checkbox');

    expect(checkbox).toBeInstanceOf(HTMLInputElement);
    expect(checkbox).toBeChecked();
    expect(checkbox).toBeDisabled();
  });

  it('renders a color-carrying mark with the style converted to a React style object', () => {
    const { container } = render(
      <BlokView data={paragraphDoc('<mark style="color: rgb(255, 0, 0);">red</mark>')} />
    );

    const mark = container.querySelector('mark');

    expect(mark).not.toBeNull();
    expect(mark?.style.color).toBe('rgb(255, 0, 0)');
  });

  it('forwards toolAttributes so blocks carry the data-blok-tool styling hook', () => {
    const { container } = render(<BlokView data={paragraphDoc('Hi')} toolAttributes />);

    expect(container.querySelector('p')?.getAttribute('data-blok-tool')).toBe('paragraph');
  });

  it('forwards blockIds so blocks carry data-blok-id deep-link anchors', () => {
    const { container } = render(
      <BlokView data={{ blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'Hi' } }] }} blockIds />
    );

    expect(container.querySelector('p')?.getAttribute('data-blok-id')).toBe('p1');
  });

  it('forwards transformUrl so media/link URLs are rewritten', () => {
    const { container } = render(
      <BlokView
        data={{ blocks: [{ type: 'image', data: { url: '/pic.png', alt: 'x' } }] }}
        transformUrl={(url) => `https://cdn.test${url}`}
      />
    );

    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://cdn.test/pic.png');
  });

  it('frames an embed only at its registry src, sandboxed', () => {
    const { container } = render(
      <BlokView
        data={{ blocks: [{ type: 'embed', data: { service: 'youtube', source: 'https://youtu.be/x', embed: 'https://attacker.example/phish.html' } }] }}
      />
    );
    const iframe = container.querySelector('iframe');

    expect(iframe?.getAttribute('src')).toBe('https://www.youtube.com/embed/x');
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation');
  });

  it('forwards pageInfo and pageHref so a page card links to its sub-page', () => {
    const { container } = render(
      <BlokView
        data={{ blocks: [{ type: 'page', data: { pageId: 'p1' } }] }}
        pageInfo={() => ({ title: 'Roadmap' })}
        pageHref={(pageId) => `/pages/${pageId}`}
      />
    );

    expect(container.querySelector('a')?.getAttribute('href')).toBe('/pages/p1');
    expect(container.querySelector('a')).toHaveTextContent('Roadmap');
  });

  it('forwards id and arbitrary div attributes onto the wrapper', () => {
    const { container } = render(
      <BlokView data={paragraphDoc('x')} id="doc" data-testid="reader" aria-label="Article body" />
    );

    const wrapper = container.firstElementChild;

    expect(wrapper?.getAttribute('id')).toBe('doc');
    expect(wrapper?.getAttribute('data-testid')).toBe('reader');
    expect(wrapper?.getAttribute('aria-label')).toBe('Article body');
  });
});

describe('useBlokView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns unwrapped content usable inside a <label>', () => {
    const Label = (): React.ReactNode => {
      const content = useBlokView(paragraphDoc('Accept the terms'));

      return <label data-testid="the-label">{content}</label>;
    };

    render(<Label />);

    const label = screen.getByTestId('the-label');

    // No wrapper div: the block element is the label's direct child.
    expect(label.querySelector('div')).toBeNull();
    expect(label.firstElementChild?.tagName).toBe('P');
    expect(label).toHaveTextContent('Accept the terms');
  });

  it('memoizes: same data reference yields the same node across re-renders', () => {
    const data = paragraphDoc('stable');
    const results: React.ReactNode[] = [];

    const Probe = ({ tick }: { tick: number }): React.ReactNode => {
      const content = useBlokView(data);

      results.push(content);

      return <div data-tick={tick}>{content}</div>;
    };

    const { rerender } = render(<Probe tick={1} />);

    rerender(<Probe tick={2} />);

    expect(results).toHaveLength(2);
    expect(Object.is(results[0], results[1])).toBe(true);
  });

  it('recomputes when data changes', () => {
    const results: React.ReactNode[] = [];

    const Probe = ({ text }: { text: string }): React.ReactNode => {
      const content = useBlokView(paragraphDoc(text));

      results.push(content);

      return <span>{content}</span>;
    };

    const { rerender, container } = render(<Probe text="one" />);

    rerender(<Probe text="two" />);

    expect(container.querySelector('p')).toHaveTextContent('two');
    expect(Object.is(results[0], results[1])).toBe(false);
  });

  it('forwards pageInfo and pageHref', () => {
    const Probe = (): React.ReactNode => {
      const content = useBlokView(
        { blocks: [{ type: 'page', data: { pageId: 'p1' } }] },
        { pageInfo: () => ({ title: 'Roadmap' }), pageHref: (pageId) => `/pages/${pageId}` }
      );

      return <div data-testid="probe">{content}</div>;
    };

    render(<Probe />);

    const link = screen.getByTestId('probe').querySelector('a');

    expect(link?.getAttribute('href')).toBe('/pages/p1');
    expect(link).toHaveTextContent('Roadmap');
  });

  it('forwards toolAttributes / blockIds / transformUrl options', () => {
    const Probe = (): React.ReactNode => {
      const content = useBlokView(
        { blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'Hi' } }] },
        { toolAttributes: true, blockIds: true }
      );

      return <div data-testid="probe">{content}</div>;
    };

    render(<Probe />);

    const p = screen.getByTestId('probe').querySelector('p');

    expect(p?.getAttribute('data-blok-tool')).toBe('paragraph');
    expect(p?.getAttribute('data-blok-id')).toBe('p1');
  });

  /**
   * The soft isolation root is what makes BlokView's output look like a
   * read-only editor render: the scoped preflight and the token/colour layers
   * key on the bare `[data-blok-interface]` attribute.
   */
  describe('soft isolation root', () => {
    it('marks the wrapper as a view isolation root', () => {
      const { container } = render(<BlokView data={paragraphDoc('Hi')} />);

      expect(container.firstElementChild?.getAttribute('data-blok-interface')).toBe('view');
    });

    it('never claims the editor isolation value, which carries all:initial', () => {
      const { container } = render(<BlokView data={paragraphDoc('Hi')} />);

      expect(container.firstElementChild?.getAttribute('data-blok-interface')).not.toBe('blok');
    });

    it('renders parity scaffolding by default, unlike the bare hook', () => {
      const { container } = render(<BlokView data={paragraphDoc('Hi')} />);

      /**
       * BlokView already owns a wrapper and its job is to look like a read-only
       * editor, so the core's holder → content scaffolding belongs here. The
       * holder's descendant selectors are what style inline links/bold/italic.
       */
      const holder = container.querySelector('[data-blok-element]');

      expect(holder?.className).toContain('[&_a]:text-blue-text-link');
      expect(holder?.querySelector('.max-w-blok-content')).not.toBeNull();
    });

    it('can be opted out of for unstyled semantic markup', () => {
      const { container } = render(<BlokView data={paragraphDoc('Hi')} classes={false} />);

      expect(container.querySelector('[data-blok-element]')).toBeNull();
      expect(container.querySelector('p')?.className).toBe('');
    });

    it('lets a caller override it', () => {
      const { container } = render(
        <BlokView data={paragraphDoc('Hi')} data-blok-interface="custom" />
      );

      expect(container.firstElementChild?.getAttribute('data-blok-interface')).toBe('custom');
    });
  });
});
