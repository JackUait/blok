import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlokView, BlokViewContent } from '../src/BlokView';
import { solid } from '../src/solid-runtime';
import type { BlokViewContentProps, BlokViewProps } from '../src/types';
import { el } from './fixtures/element';
import { cleanup, renderComponent, renderView } from './fixtures/harness';
import { makeStore } from './fixtures/make-store';

type Data = NonNullable<BlokViewProps['data']>;

const doc = (text: string): Data => ({ blocks: [{ id: 'p1', type: 'paragraph', data: { text } }] });
const todo = (checked: boolean): Data => ({
  blocks: [{ type: 'list', data: { style: 'checklist', text: 'Do it', checked } }],
});
/** One block whose markup is `html`, as a renderer of the host gives it. */
const raw = (html: string): Pick<BlokViewContentProps, 'data' | 'renderers'> => ({
  data: { blocks: [{ type: 'raw', data: {} }] },
  renderers: { raw: () => html },
});
const show = (props: BlokViewProps) => {
  const view = renderComponent<BlokViewProps>(BlokView, props);

  return { ...view, root: view.target.firstElementChild };
};
const showContent = (props: BlokViewContentProps) => renderComponent<BlokViewContentProps>(BlokViewContent, props);

/** The two components draw the same document, one of them without the div. */
const both = [
  ['BlokView', show],
  ['BlokViewContent', showContent],
] as const;

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe.each(both)('%s', (_name, draw) => {
  it('strips unsafe content, and keeps text as text', () => {
    const { target } = draw({ data: doc('a &lt;i&gt;b&lt;/i&gt;<img src=x onerror="window.pwned=true"><script>1</script>') });

    expect(target.querySelector('img, script, i')).toBeNull();
    expect(target.textContent).toContain('a <i>b</i>');
  });

  it('forwards every render option', () => {
    const { target } = draw({
      data: {
        blocks: [
          { id: 'p1', type: 'paragraph', data: { text: '<kbd>K</kbd> <a href="/a">x</a>' } },
          { id: 'c1', type: 'page', data: { pageId: 'plan' } },
          { id: 's1', type: 'shout', data: { text: 'loud' } },
          { id: 'i1', type: 'image', data: { url: '/a.png' } },
        ],
      },
      blockIds: true,
      toolAttributes: true,
      transformUrl: (url) => (url.startsWith('/a.') ? `https://cdn.test${url}` : url),
      renderers: { shout: (data, ctx) => `<aside>${ctx.sanitizeInline(String(data.text))}</aside>` },
      schema: { baseSanitize: { kbd: {} }, tools: {} },
      inlineRenderers: { a: ({ text }) => `<i>${text}!</i>` },
      pageInfo: (id) => ({ title: `Page ${id}` }),
      pageHref: (id) => `/pages/${id}`,
    });

    expect(target.querySelector('[data-blok-id="p1"]')).not.toBeNull();
    expect(target.querySelector('[data-blok-tool="paragraph"]')).not.toBeNull();
    expect(target.querySelector('img')?.getAttribute('src')).toBe('https://cdn.test/a.png');
    expect(target.querySelector('aside')?.textContent).toBe('loud');
    expect(target.querySelector('kbd')?.textContent).toBe('K');
    expect(target.querySelector('i')?.textContent).toBe('x!');
    expect(target.querySelector('a[href="/pages/plan"]')?.textContent).toContain('Page plan');
  });

  it('draws the page title first with documentTitle', () => {
    const data = { title: 'Plan', ...doc('body') };

    expect(draw({ data, documentTitle: true }).target.textContent).toBe('Planbody');
    expect(draw({ data }).target.querySelector('h1')).toBeNull();
  });

  it('follows the checkbox of a to-do', () => {
    const view = draw({ data: todo(false) });
    const isChecked = (): boolean | undefined => view.target.querySelector('input')?.checked;

    expect(isChecked()).toBe(false);
    view.set({ data: todo(true) });
    expect(isChecked()).toBe(true);
    view.set({ data: todo(false) });
    expect(isChecked()).toBe(false);
  });

  it('follows new data and no data', () => {
    const view = draw({ data: doc('one') });

    view.set({ data: doc('two') });
    expect(view.target.textContent).toBe('two');
    view.set({ data: null });
    expect(view.target.textContent).toBe('');
    view.set({ data: undefined });
    expect(view.target.textContent).toBe('');
  });

  it('follows a store edited in place', () => {
    const live = makeStore(doc('one'));
    const view = draw({ data: live.store });

    live.edit((draft) => {
      Object.assign(draft.blocks[0], { data: { text: 'two' } });
    });
    solid.settle();
    expect(view.target.textContent).toBe('two');
  });

  it('is not drawn again when a parent that spreads its props changes another one', () => {
    const renderer = vi.fn(() => '<aside>x</aside>');
    const all = solid.cell({ ...raw(''), renderers: { raw: renderer }, other: 1 });
    const component = draw === show ? BlokView : BlokViewContent;
    const { target } = renderView(() =>
      solid.component(component, {
        get data() {
          return all.get().data;
        },
        get renderers() {
          return all.get().renderers;
        },
      })
    );
    const before = target.querySelector('aside');

    all.set({ ...solid.untrack(() => all.get()), other: 2 });
    solid.settle();
    expect(renderer).toHaveBeenCalledTimes(1);
    expect(target.querySelector('aside')).toBe(before);
  });
});

describe.each(both)('%s with the markup of a host', (_name, draw) => {
  it('draws elements nested deeper than the call stack', () => {
    const depth = 1000;
    const { target } = draw(raw(`${'<section>'.repeat(depth)}deep${'</section>'.repeat(depth)}`));

    expect(target.querySelectorAll('section')).toHaveLength(depth);
    expect(target.textContent).toBe('deep');
  });

  it('puts every element of an svg in its namespace', () => {
    const { target } = draw(raw('<svg width="9"><title>T</title><a href="/x"><text y="1">q</text></a></svg><a href="/y">h</a>'));

    expect([...target.querySelectorAll('svg, svg *')].map((node) => node.namespaceURI)).toEqual(
      Array.from({ length: 4 }, () => 'http://www.w3.org/2000/svg')
    );
    expect(target.querySelector('a[href="/y"]')?.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
  });

  it('keeps names that Solid reads as its own as attributes', () => {
    const { target } = draw(
      raw('<a href="/ok" prop:href="X" attr:href="Y" on:click="x" onclick="z" ref="r" children="c" class:a="1" bool:b=""></a>')
    );
    const link = target.querySelector('a');

    expect(link?.getAttribute('href')).toBe('/ok');
    expect(link?.textContent).toBe('');
    expect(link?.getAttributeNames()).toEqual(
      ['href', 'prop:href', 'attr:href', 'on:click', 'onclick', 'ref', 'children', 'class:a', 'bool:b']
    );
  });

  it('keeps its elements for a new document that is equal', () => {
    const view = draw({ data: doc('one') });
    const before = view.target.querySelector('p');

    view.set({ data: doc('one') });
    expect(before).not.toBeNull();
    expect(view.target.querySelector('p')).toBe(before);
  });
});

describe('BlokView', () => {
  it('draws the document in one div, at once', () => {
    const { target, root } = show({ data: doc('Body <b>bold</b>'), class: 'rich', id: 'x', title: 'Tip' });

    expect(target.children).toHaveLength(1);
    expect(root?.getAttribute('data-blok-interface')).toBe('view');
    expect([root?.className, root?.id, root?.getAttribute('title')]).toEqual(['rich', 'x', 'Tip']);
    expect(target.querySelector('p b')?.textContent).toBe('bold');
  });

  it('keeps the options off the div, and the document in it', () => {
    const { root } = show({
      data: doc('x'),
      blockIds: true,
      toolAttributes: true,
      documentTitle: true,
      ...({ children: 'not this', innerHTML: '<i>nor this</i>' } as Record<string, unknown>),
    });

    expect(root?.getAttributeNames().sort()).toEqual(['data-blok-interface']);
    expect(root?.textContent).toBe('x');
  });

  it('draws the editor classes, or bare markup with classes={false}', () => {
    const view = show({ data: doc('x'), classes: undefined });

    expect(view.target.querySelector('[data-blok-element]')).not.toBeNull();
    view.set({ classes: false });
    expect(view.target.querySelector('[data-blok-element]')).toBeNull();
  });

  it('names an unknown block in a comment when the policy says so', () => {
    const data: Data = { blocks: [{ type: 'nobody', data: {} }] };

    expect(show({ data }).root?.innerHTML).toBe('');
    expect(show({ data, onUnknownBlock: 'comment' }).root?.innerHTML).toMatch(/<!--[^>]*nobody/);
  });

  it('sets the direction, and lets the host win over its own attributes', () => {
    expect(show({ data: doc('x'), direction: 'rtl' }).root?.getAttribute('dir')).toBe('rtl');

    const { root } = show({ data: doc('x'), direction: 'rtl', dir: 'ltr', ...({ 'data-blok-interface': 'mine' } as Record<string, unknown>) });

    expect([root?.getAttribute('dir'), root?.getAttribute('data-blok-interface')]).toEqual(['ltr', 'mine']);
  });

  it('gives the div to ref, also to the setter of a signal', () => {
    const div = solid.cell<unknown>(null);
    const { root } = show({ data: doc('x'), ref: (element) => div.set(element) });

    solid.settle();
    expect(solid.untrack(() => div.get())).toBe(root);
  });
});

describe('BlokViewContent', () => {
  it('draws no element around the document', () => {
    const { target } = renderView(() =>
      el('label', {}, () => solid.component(BlokViewContent, { data: doc('Body <b>bold</b>') }))
    );

    expect(target.innerHTML).toBe('<label><p>Body <b>bold</b></p></label>');
  });

  it('leaves comments out', () => {
    const { target } = showContent({ data: { blocks: [{ type: 'nobody', data: {} }] }, onUnknownBlock: 'comment' });

    expect(target.innerHTML).not.toContain('nobody');
  });

  it('draws the editor classes only with classes', () => {
    const view = showContent({ data: doc('x'), classes: false });

    expect(view.target.querySelector('[data-blok-element]')).toBeNull();
    view.set({ classes: true });
    expect(view.target.querySelector('[data-blok-element]')).not.toBeNull();
  });

  it('writes attributes as the HTML has them', () => {
    const html =
      '<details open=""><summary>s</summary></details>' +
      '<a download="" href="/x" style="background:url(&quot;/a;b.png&quot;)" class="one two" data-empty="">x</a>' +
      '<my-card heading="h"></my-card><input type="checkbox" checked="" disabled=""><video controls="" muted=""></video>';
    const { target } = showContent(raw(html));

    expect(target.querySelector('details')?.open).toBe(true);
    expect(target.querySelector('a')?.getAttribute('download')).toBe('');
    expect(target.querySelector('a')?.getAttribute('data-empty')).toBe('');
    expect(target.querySelector('a')?.getAttribute('style')).toContain('/a;b.png');
    expect(target.querySelector('a')?.className).toBe('one two');
    expect(target.querySelector('my-card')?.getAttribute('heading')).toBe('h');
    expect([target.querySelector('input')?.checked, target.querySelector('input')?.disabled]).toEqual([true, true]);
    // jsdom does not read `muted` from the attribute, as browsers do for parsed markup.
    expect([target.querySelector('video')?.controls, target.querySelector('video')?.hasAttribute('muted')]).toEqual([true, true]);
  });

  it('puts svg and math in their namespaces', () => {
    const { target } = showContent(
      raw('<svg viewBox="0 0 4 4"><path stroke-width="2" d="M0 0"></path></svg><math><mrow><mi>x</mi></mrow></math>')
    );

    expect(target.querySelector('path')?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(target.querySelector('path')?.getAttribute('stroke-width')).toBe('2');
    expect(target.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 4 4');
    expect([...target.querySelectorAll('math, mrow, mi')].map((node) => node.namespaceURI)).toEqual(
      Array.from({ length: 3 }, () => 'http://www.w3.org/1998/Math/MathML')
    );
    expect(target.querySelector('mi')?.textContent).toBe('x');
  });
});
