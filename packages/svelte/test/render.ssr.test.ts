import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import {
  BlokContent,
  BlokEditor,
  BlokTitle,
  BlokView,
  Breadcrumbs,
  getDirection,
  normalizeLocale,
} from '../src/index.js';
import { BlocksProbe, ReadyProbe, UseBlokHost } from './fixtures/components.js';

/** Markup without the hydration comments. */
const html = (body: string): string => body.split('<!--').map((part, i) => (i === 0 ? part : part.slice(part.indexOf('-->') + 3))).join('').trim();

describe('on the server', () => {
  it('has no document', () => {
    expect(Reflect.get(globalThis, 'document')).toBeUndefined();
  });

  it('draws the containers empty, with their attributes', () => {
    const trail = vi.fn(() => []);

    expect(html(render(BlokEditor, { props: { id: 'e', theme: 'dark', data: { blocks: [] }, onSave: () => undefined } }).body)).toBe('<div id="e"></div>');
    expect(html(render(BlokContent, { props: { editor: null, class: 'c' } }).body)).toBe('<div class="c"></div>');
    expect(html(render(BlokTitle, { props: { editor: null, id: 't' } }).body)).toBe('<div id="t"></div>');
    expect(html(render(Breadcrumbs, { props: { trail, id: 'b', label: 'x' } }).body)).toBe('<div id="b"></div>');
    expect(trail).not.toHaveBeenCalled();
  });

  it('runs the hooks', () => {
    expect(html(render(UseBlokHost, { props: { config: { theme: 'dark' }, defaults: { width: 'full' } } }).body)).toBe('<div class="target"></div>');
    expect(html(render(UseBlokHost, { props: { config: {}, mode: 'attach' } }).body)).toBe('<div class="target"></div>');
    expect(render(ReadyProbe, { props: { scoped: true } }).body).toContain('waiting');
    expect(html(render(BlocksProbe, { props: { editor: null } }).body)).toBe('<p></p>');
  });

  it('draws a document in full', () => {
    const { body } = render(BlokView, {
      props: { data: { blocks: [{ type: 'header', data: { text: 'Title', level: 3 } }] }, class: 'rich' },
    });

    expect(body).toContain('data-blok-interface="view"');
    expect(body).toContain('>Title</h3>');
  });

  it('has the locale helpers', () => {
    expect(getDirection('ar')).toBe('rtl');
    expect(normalizeLocale('en-US')).toBe('en');
  });

  it('ships a README a reader can start from', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

    expect(readme).toContain('npm install @bloklabs/svelte');
    expect(readme).toContain('https://blokeditor.com/docs');
  });
});
