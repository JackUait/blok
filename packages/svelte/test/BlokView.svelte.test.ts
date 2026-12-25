import { afterEach, describe, expect, it } from 'vitest';
import { BlokView } from './fixtures/components.js';
import { cleanup, renderComponent } from './fixtures/harness.svelte.js';
import type { BlokViewProps } from '../src/types.js';

const doc = (text: string): NonNullable<BlokViewProps['data']> => ({ blocks: [{ id: 'p1', type: 'paragraph', data: { text } }] });
const show = (props: BlokViewProps) => {
  const view = renderComponent(BlokView, props);

  return { ...view, root: view.target.firstElementChild };
};

afterEach(cleanup);

describe('BlokView', () => {
  it('draws the document in one wrapper, at once', () => {
    const { target, root } = show({ data: doc('Body <b>bold</b>'), class: 'rich', id: 'x' });

    expect(target.children).toHaveLength(1);
    expect(root?.getAttribute('data-blok-interface')).toBe('view');
    expect(root?.className).toBe('rich');
    expect(target.querySelector('p b')?.textContent).toBe('bold');
  });

  it('draws the editor classes, or bare markup with classes={false}', () => {
    const view = show({ data: doc('x') });

    expect(view.target.querySelector('[data-blok-element]')).not.toBeNull();
    view.set({ classes: false });
    expect(view.target.querySelector('[data-blok-element]')).toBeNull();
  });

  it('strips unsafe content', () => {
    const { target } = show({ data: doc('safe<img src=x onerror="window.pwned=true"><script>1</script>') });

    expect(target.querySelector('img, script')).toBeNull();
    expect(target.textContent).toContain('safe');
  });

  it('sets the direction, and forwards the render options', () => {
    const { target, root } = show({
      data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: '<a href="/a">x</a>' } }, { type: 'shout', data: { text: 'loud' } }] },
      direction: 'rtl',
      blockIds: true,
      toolAttributes: true,
      transformUrl: (url) => `https://cdn.test${url}`,
      renderers: { shout: (data, ctx) => `<aside>${ctx.sanitizeInline(String(data.text))}</aside>` },
    });

    expect(root?.getAttribute('dir')).toBe('rtl');
    expect(target.querySelector('[data-blok-id="p1"]')).not.toBeNull();
    expect(target.querySelector('[data-blok-tool="paragraph"]')).not.toBeNull();
    expect(target.querySelector('a')?.getAttribute('href')).toBe('https://cdn.test/a');
    expect(target.querySelector('aside')?.textContent).toBe('loud');
    expect(root?.hasAttribute('blockids')).toBe(false);
  });

  it('forwards schema, inline renderers, page links and the policy for unknown blocks', () => {
    const { target } = show({
      data: {
        blocks: [
          { id: 'p1', type: 'paragraph', data: { text: '<kbd>K</kbd> <a href="/a">x</a>' } },
          { id: 'c1', type: 'page', data: { pageId: 'plan' } },
          { id: 'u1', type: 'nobody', data: {} },
        ],
      },
      schema: { baseSanitize: { kbd: {} }, tools: {} },
      inlineRenderers: { a: ({ text }) => `<i>${text}!</i>` },
      onUnknownBlock: 'comment',
      pageInfo: (id) => ({ title: `Page ${id}` }),
      pageHref: (id) => `/pages/${id}`,
    });

    expect(target.querySelector('kbd')?.textContent).toBe('K');
    expect(target.querySelector('i')?.textContent).toBe('x!');
    expect(target.querySelector('a[href="/pages/plan"]')?.textContent).toContain('Page plan');
    expect(target.innerHTML).toMatch(/<!--[^>]*nobody/);
  });

  it('draws the page title first with title={true}', () => {
    const { target } = show({ data: { title: 'Plan', ...doc('body') }, title: true });

    expect(target.querySelector('h1')?.textContent).toBe('Plan');
    expect(target.textContent).toBe('Planbody');
    expect(show({ data: { title: 'Plan', ...doc('body') } }).target.querySelector('h1')).toBeNull();
  });

  it('follows the checkbox of a to-do', () => {
    const todo = (checked: boolean): BlokViewProps['data'] => ({
      blocks: [{ type: 'list', data: { style: 'checklist', text: 'Do it', checked } }],
    });
    const view = show({ data: todo(false) });
    const isChecked = (): boolean | undefined => view.target.querySelector('input')?.checked;

    expect(isChecked()).toBe(false);
    view.set({ data: todo(true) });
    expect(isChecked()).toBe(true);
    view.set({ data: todo(false) });
    expect(isChecked()).toBe(false);
  });

  it('takes a string title as the attribute', () => {
    expect(show({ data: doc('x'), title: 'Tip' }).root?.getAttribute('title')).toBe('Tip');
    expect(show({ data: doc('x'), title: true }).root?.hasAttribute('title')).toBe(false);
  });

  it('follows new data, an edit in place, and no data', async () => {
    const data = $state(doc('one'));
    const view = show({ data });

    (data.blocks[0].data as { text: string }).text = 'two';
    view.set({});
    expect(view.target.textContent).toBe('two');
    view.set({ data: null });
    expect(view.target.textContent).toBe('');
    view.set({ data: undefined });
    expect(view.target.textContent).toBe('');
  });
});
