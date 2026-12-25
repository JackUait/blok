// @vitest-environment node
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it, vi } from 'vitest';

// Not from the index: that loads the editor, which needs a browser.
import { BlokView } from '../src/BlokView';

it('renders on a server, with no window and no warnings', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const html = await renderToString(createSSRApp({
    render: () => h(BlokView, {
      class: 'rich',
      data: {
        blocks: [
          { type: 'header', data: { text: 'SSR &lt;Title&gt;', level: 3 } },
          { type: 'list', data: { style: 'checklist', text: 'Task', checked: true } },
        ],
      },
    }),
  }));

  expect(html).toContain('data-blok-interface="view"');
  expect(html).toContain('class="rich"');
  expect(html).toContain('>SSR &lt;Title&gt;</h3>');
  expect(html).toMatch(/<input[^>]* checked/);
  expect(warn).not.toHaveBeenCalled();
  expect(Reflect.get(globalThis, 'window')).toBeUndefined();
});
