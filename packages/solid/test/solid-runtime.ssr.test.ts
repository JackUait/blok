import { describe, expect, it } from 'vitest';
import { renderToString } from '@solidjs/web';
import { solid } from '../src/solid-runtime';
import { toPlain } from '../src/plain';
import { el } from './fixtures/element';
import { SERVER_HTML, ServerPage } from './fixtures/server-page';

const html = (view: () => unknown): string => renderToString(() => view() as string);

describe('the Solid runtime on a server', () => {
  it('is the server build, and needs no document', () => {
    expect(solid.isServer).toBe(true);
    expect(typeof document).toBe('undefined');
  });

  it('gives the page that hydrates in the browser', () => {
    expect(html(() => solid.component(ServerPage, {}))).toBe(SERVER_HTML);
  });

  it('gives contexts, memos and lists, and runs no effect', () => {
    const context = solid.context<string>('letter');
    const ran: string[] = [];
    const page = html(() =>
      context.provide('a', () =>
        solid.component(() => {
          const letters = solid.mapList(() => ['x', 'y'], (item) => `${item}${context.use() ?? ''}`);

          solid.effect(() => 1, () => {
            ran.push('effect');
          });
          solid.ready(() => {
            ran.push('ready');
          });

          const text = solid.memo(() => letters().join());

          return [el('p', {}, () => text()), solid.element('i', solid.omit({ id: 'i', editor: 1 }, ['editor']))];
        }, {})
      )
    );

    expect(page).toContain('xa,ya</p>');
    expect(page).toContain('id="i"');
    expect(page).not.toContain('editor');
    expect(ran).toEqual([]);
  });

  it('leaves plain data alone', () => {
    const data = { blocks: [{ id: 'a' }] };

    expect(toPlain(data)).toBe(data);
  });
});
