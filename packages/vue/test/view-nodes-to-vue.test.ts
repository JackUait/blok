import { mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import type { ViewNode } from '@bloklabs/core/view';

import { viewNodesToVue } from '../src/view-nodes-to-vue';
import { rootOf } from './root-of';

const draw = (nodes: ViewNode[]) => mount((props: { nodes: ViewNode[] }) => viewNodesToVue(props.nodes), { props: { nodes } });

/** Vue reads `^onclick` as the attribute `onclick`, and `.srcdoc` as a property. */
it('leaves out attribute names that mean something to Vue', () => {
  const attrs = { '^onclick': 'alert(1)', '.title': 'x', key: 'k', ref: 'r', id: 'ok' };
  const element = rootOf(draw([{ tag: 'p', attrs, children: [] }]));

  expect(element.querySelector('p')?.outerHTML).toBe('<p id="ok"></p>');
  expect(element.querySelector('p')?.title).toBe('');
});

it.each(['innerHTML', 'textContent', 'children', 'onClick', 'onVnodeMounted'])('leaves out %s and keeps the content', (name) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const element = rootOf(draw([{ tag: 'p', attrs: { [name]: '<img src=x>' }, children: [{ text: 'kept' }] }]));

  expect(element.querySelector('p')?.outerHTML).toBe('<p>kept</p>');
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});

/** A new `sandbox` counts only for the next load, so a used iframe must not get it. */
it('makes a new iframe when its attributes change', async () => {
  const frame = (src: string, sandbox: string): ViewNode => ({ tag: 'iframe', attrs: { src, sandbox }, children: [] });
  const wrapper = draw([{ tag: 'div', attrs: {}, children: [frame('about:blank#1', 'allow-scripts')] }]);
  const first = wrapper.find('iframe').element;

  await wrapper.setProps({ nodes: [{ tag: 'div', attrs: {}, children: [frame('about:blank#1', 'allow-scripts')] }] });
  expect(wrapper.find('iframe').element).toBe(first);
  await wrapper.setProps({ nodes: [{ tag: 'div', attrs: {}, children: [frame('about:blank#2', '')] }] });
  expect(wrapper.find('iframe').element).not.toBe(first);
});
