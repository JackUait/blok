import { renderToString } from '@solidjs/web';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  BlokContent,
  BlokEditor,
  BlokProvider,
  BlokTitle,
  BlokView,
  BlokViewContent,
  Breadcrumbs,
  createBlok,
  getDirection,
  normalizeLocale,
  useBlocks,
  useBlokDefaults,
  useBlokInstance,
  useBlokReady,
} from '../src/index';
import { solid } from '../src/solid-runtime';
import type { BlokViewContentProps } from '../src/types';
import { AppPage, pageDocument, SERVER_FILE } from './fixtures/app-page';
import { el } from './fixtures/element';

const render = (view: () => unknown): string => renderToString(() => view() as string);

/** Markup as a reader sees it: without the hydration keys and comments, and with one space. */
const html = (component: unknown, props: BlokViewContentProps | Record<string, unknown> = {}): string =>
  render(() => solid.component(component, props))
    .replace(/ (?:_hk|data-hk)=(?:"[^"]*"|[^\s>]+)/g, '')
    .split('<!--')
    .map((part, index) => (index === 0 ? part : part.slice(part.indexOf('-->') + 3)))
    .join('')
    .replace(/\s+(?=\s|"|\/?>)/g, '');

/** One block whose markup is `markup`. */
const raw = (markup: string): BlokViewContentProps => ({
  data: { blocks: [{ type: 'raw', data: {} }] },
  renderers: { raw: () => markup },
});

describe('on the server', () => {
  it('has no document', () => {
    expect(Reflect.get(globalThis, 'document')).toBeUndefined();
  });

  it('draws the containers empty, with their attributes', () => {
    const trail = vi.fn(() => []);
    const ref = vi.fn();

    expect(html(BlokEditor, { id: 'e', theme: 'dark', data: { blocks: [] }, onSave: () => undefined })).toBe('<div id="e"></div>');
    expect(html(BlokContent, { editor: null, class: 'c', ref })).toBe('<div class="c"></div>');
    expect(html(BlokTitle, { editor: null, id: 't', ref })).toBe('<div id="t"></div>');
    expect(html(Breadcrumbs, { trail, id: 'b', label: 'x', ref })).toBe('<div id="b"></div>');
    expect(html(Breadcrumbs, { trail: [{ pageId: 'a', title: 'A' }] })).toBe('<div></div>');
    expect(trail).not.toHaveBeenCalled();
    expect(ref).not.toHaveBeenCalled();
  });

  it('runs the primitives', () => {
    const Probe = (): unknown => {
      const editor = createBlok(() => ({ theme: 'dark', data: pageDocument() }), () => 'a');
      const [blocks, isReady, instance, defaults] = [useBlocks(editor), useBlokReady(), useBlokInstance(), useBlokDefaults()];

      return el('p', {}, () => () =>
        JSON.stringify([editor(), blocks.getBlocksCount(), blocks.getChildren(null), isReady(), instance(), defaults().width])
      );
    };

    expect(
      html(BlokProvider, {
        defaults: { width: 'full' },
        get children() {
          return solid.component(Probe, {});
        },
      })
    ).toBe('<p>[null,0,[],false,null,"full"]</p>');
  });

  it('draws a document in full', () => {
    const data = { title: 'Plan', blocks: [{ type: 'header', data: { text: 'Title', level: 3 } }] };
    const page = html(BlokView, { data, class: 'rich', documentTitle: true, direction: 'rtl' });

    expect(page).toMatch(/^<div(?=[^>]* data-blok-interface="view")(?=[^>]* dir="rtl")(?=[^>]* class="rich")[^>]*>/);
    expect(page).toContain('>Title</h3>');
    expect(page).toContain('Plan');
    expect(html(BlokView, { data, classes: false })).toContain('<h3>Title</h3>');
  });

  it('draws the same document without the div', () => {
    expect(html(BlokViewContent, { data: { blocks: [{ type: 'header', data: { text: 'One <b>two</b> three', level: 3 } }] } })).toBe(
      '<h3>One <b>two</b> three</h3>'
    );
  });

  it('escapes text and attributes of a document', () => {
    const page = html(BlokViewContent, raw('&lt;script&gt;1&lt;/script&gt;<a style="--x:&quot;><i>&quot;" title="&quot;><i>">x</a>'));

    // A quote that is not escaped would end the value, and the rest would be markup.
    expect(page.replace(/"[^"]*"/g, '""')).toBe('&lt;script&gt;1&lt;/script&gt;<a style="" title="">x</a>');
    expect(page.match(/&quot;/g)).toHaveLength(3);
  });

  it('writes elements nested deeper than the call stack', () => {
    const markup = `${'<div>'.repeat(4000)}deep${'</div>'.repeat(4000)}`;

    expect(html(BlokViewContent, raw(markup))).toBe(markup);
  });

  it('closes what the markup of a host leaves open, and drops an end tag too many', () => {
    expect(html(BlokViewContent, raw('</label><p>a<b>b'))).toBe('<p>a<b>b</b></p>');
  });

  it('writes raw text as it is only where a browser reads it as it is', () => {
    expect(render(() => solid.component(BlokViewContent, raw('<style>a > b { c: "&" }</style>')))).toBe('<style>a > b { c: "&" }</style>');
    // The browser reads this style as markup, so the text must not become an element.
    expect(html(BlokViewContent, raw('<svg><style>&lt;/style&gt;&lt;img src=x&gt;</style></svg>'))).not.toContain('<img');
  });

  it('keeps the first empty line of a pre', () => {
    // A browser drops one line break after the start tag.
    expect(render(() => solid.component(BlokViewContent, raw('<pre>\n\na</pre>')))).toBe('<pre>\n\na</pre>');
  });

  it('writes a boolean attribute, and leaves no end tag on an element without one', () => {
    const page = html(BlokViewContent, raw('<input type="checkbox" checked=""><video muted="" controls=""></video><br>'));

    expect(page).toMatch(/<input[^>]* checked/);
    expect(page).toMatch(/<video[^>]* muted/);
    expect(page).toMatch(/<video[^>]* controls/);
    expect(page).not.toMatch(/<\/(input|br)>/);
  });

  it('gives the page that hydrates in the browser', async () => {
    const trail = vi.fn(() => []);

    await expect(
      render(() => solid.component(AppPage, { data: pageDocument(), trail })).replaceAll('><', '>\n<')
    ).toMatchFileSnapshot(SERVER_FILE);
    expect(trail).not.toHaveBeenCalled();
  });

  it('has the locale helpers', () => {
    expect(getDirection('ar')).toBe('rtl');
    expect(normalizeLocale('en-US')).toBe('en');
  });

  it('ships a README a reader can start from', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

    expect(readme).toContain('npm install @bloklabs/solid @bloklabs/core');
    expect(readme).toContain('@bloklabs/solid/solid1');
    expect(readme).toContain('https://blokeditor.com/docs');
  });
});
