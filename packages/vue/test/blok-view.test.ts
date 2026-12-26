import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, reactive, ref } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@bloklabs/core';
import { blocksToHtml } from '@bloklabs/core/view';

import { BlokView } from '../src/BlokView';
import { useBlokView } from '../src/useBlokView';
import { rootOf } from './root-of';

const paragraph = (text: string): OutputData => ({ blocks: [{ type: 'paragraph', data: { text } }] });

const ARTICLE: OutputData = {
  blocks: [
    { id: 'h', type: 'header', data: { text: 'Title', level: 2 } },
    { id: 'p', type: 'paragraph', data: { text: 'Body <b>bold</b> <a href="https://example.com">link</a> &amp; more<br>next' } },
    { id: 'm', type: 'paragraph', data: { text: '<mark style="color: rgb(255, 0, 0);">red</mark>' } },
    { id: 'l1', type: 'list', data: { style: 'ordered', text: 'One', start: 3 } },
    { id: 'l2', type: 'list', data: { style: 'checklist', text: 'Open', checked: false } },
    { id: 'i', type: 'image', data: { url: 'https://example.com/a.png', alt: 'An image', caption: 'Below' } },
    { id: 'c', type: 'code', data: { code: 'const a = "<b>";', language: 'javascript' } },
    { id: 'pg', type: 'page', data: { pageId: 'p1', cache: { title: 'Roadmap' } } },
    { id: 'd', type: 'divider', data: {} },
  ],
};

/** What the browser makes of the HTML text of core. */
const parsed = (html: string): string => {
  const box = document.createElement('div');

  box.innerHTML = html;

  return box.innerHTML;
};

describe('BlokView', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([true, false])('draws the same elements as blocksToHtml, classes %s', (classes) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const options = { classes, blockIds: true, toolAttributes: true };
    const wrapper = mount(BlokView, { props: { data: ARTICLE, ...options } });

    expect(rootOf(wrapper).innerHTML).toBe(parsed(blocksToHtml(ARTICLE, options)));
    expect(warn).not.toHaveBeenCalled();
  });

  it('has one wrapper div that takes the attributes of the host', () => {
    const wrapper = mount(BlokView, {
      props: { data: paragraph('x'), direction: 'rtl' },
      attrs: { class: 'rich', id: 'article', title: 'Tooltip' },
    });

    expect(rootOf(wrapper).tagName).toBe('DIV');
    expect(wrapper.attributes()).toEqual({
      'data-blok-interface': 'view', dir: 'rtl', class: 'rich', id: 'article', title: 'Tooltip',
    });
  });

  it('draws the title of the document only when asked', () => {
    const data = { ...paragraph('x'), title: 'My page' };

    expect(mount(BlokView, { props: { data } }).find('h1').exists()).toBe(false);
    expect(mount(BlokView, { props: { data, documentTitle: true } }).find('h1').text()).toBe('My page');
  });

  it('removes unsafe markup', () => {
    const element = rootOf(mount(BlokView, { props: { data: paragraph('safe<img src=x onerror="alert(1)"><script>1</script>') } }));

    expect(element.querySelector('img, script')).toBeNull();
    expect(element.textContent).toContain('safe');
  });

  it('shows a ticked checkbox', () => {
    const data = { blocks: [{ type: 'list', data: { style: 'checklist', text: 'Done', checked: true } }] };
    const box = mount(BlokView, { props: { data } }).find<HTMLInputElement>('input[type="checkbox"]').element;

    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
  });

  it('draws the page icon as real SVG', () => {
    const svg = rootOf(mount(BlokView, { props: { data: ARTICLE } })).querySelector('svg');

    expect(svg?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 20 20');
  });

  it('uses the renderers and the URL rewrite of the host', () => {
    const element = rootOf(mount(BlokView, {
      props: {
        data: { blocks: [{ type: 'shout', data: { text: 'loud' } }, { type: 'image', data: { url: '/a.png' } }] },
        renderers: { shout: (data, context) => `<my-shout some-prop="x">${context.sanitizeInline(String(data.text))}</my-shout>` },
        transformUrl: (url) => `https://cdn.test${url}`,
      },
    }));

    expect(element.querySelector('my-shout')?.getAttribute('some-prop')).toBe('x');
    expect(element.querySelector('img')?.getAttribute('src')).toBe('https://cdn.test/a.png');
  });

  it('follows new data, and data changed in place', async () => {
    const wrapper = mount(BlokView, { props: { data: paragraph('before') } });

    await wrapper.setProps({ data: paragraph('after') });
    expect(wrapper.text()).toBe('after');

    const live = reactive(paragraph('one'));

    await wrapper.setProps({ data: live });
    live.blocks[0].data.text = 'two';
    await nextTick();
    expect(wrapper.text()).toBe('two');
  });

  it('is empty without data', () => {
    expect(rootOf(mount(BlokView, { props: { data: null } })).innerHTML).toBe('');
  });
});

describe('useBlokView', () => {
  it('draws the blocks with no wrapper, and follows its refs', async () => {
    const data = ref<OutputData>(paragraph('<b>hi</b>'));
    const Label = defineComponent(() => {
      const content = useBlokView(data);

      return () => h('label', [content()]);
    });
    const wrapper = mount(Label);

    expect(rootOf(wrapper).innerHTML).toBe('<p><b>hi</b></p>');
    data.value = paragraph('next');
    await nextTick();
    expect(rootOf(wrapper).innerHTML).toBe('<p>next</p>');
  });

  it('works as a component in a template, more than once', () => {
    const Twice = defineComponent(() => {
      const Content = useBlokView(() => paragraph('x'), () => ({ toolAttributes: true }));

      return () => h('div', [h(Content), h(Content)]);
    });

    expect(mount(Twice).findAll('p[data-blok-tool="paragraph"]')).toHaveLength(2);
  });
});
