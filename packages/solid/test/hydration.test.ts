import { hydrate } from '@solidjs/web';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, OutputData } from '@/types';
import { solid } from '../src/solid-runtime';
import { AppPage, pageDocument, SERVER_FILE } from './fixtures/app-page';
import { cleanup, settle } from './fixtures/harness';

const BOOT = { timeout: 30_000 };

/** A page as the server sent it, and the app started on it. */
const start = () => {
  const page = document.body.appendChild(document.createElement('div'));

  // `render.ssr.test.ts` writes this file, with a line for each tag.
  page.innerHTML = readFileSync(resolve(import.meta.dirname, SERVER_FILE), 'utf8').trim().replaceAll('>\n<', '><');
  const nodes = [...page.querySelectorAll('*')];
  const data = solid.cell<OutputData>(pageDocument());
  const editors: Blok[] = [];

  // The script a server page carries, reduced to what `hydrate` reads.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe: () => undefined, done: false } });
  const dispose = hydrate(
    () =>
      solid.component(AppPage, {
        get data() {
          return data.get();
        },
        trail: () => [{ pageId: 'home', title: 'Home' }],
        onEditor: (editor: Blok) => editors.push(editor),
      }) as Node,
    page
  );
  const find = (selector: string): Element => {
    const found = page.querySelector(selector);

    if (found === null) {
      throw new Error(`no ${selector}`);
    }

    return found;
  };

  return { page, nodes, data, editors, dispose, find };
};

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, '_$HY');
});

describe('a page from the server', () => {
  it('keeps every node, starts its editors, and stays live', async () => {
    const said = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const { page, nodes, data, editors, dispose, find } = start();

    await vi.waitFor(() => expect(page.querySelectorAll('[data-testid="note"]')).toHaveLength(2), BOOT);
    await settle();

    // The server's own nodes, and nothing twice.
    expect(nodes.length).toBeGreaterThan(10);
    expect(nodes.filter((node) => !node.isConnected)).toEqual([]);
    expect(find('main').children).toHaveLength(8);
    expect(find('footer').textContent).toBe('after');
    expect(find('#view').innerHTML).toContain('a &lt;b&gt; <i>c</i> d');
    expect(find('label').textContent).toBe('a <b> c dDo it');
    expect(find('aside').textContent).toBe('a <b> c dDo itbetweena <b> c dDo it');

    // The editors are in the divs of the server, and their blocks see the contexts of the app.
    expect(find('#editor [data-testid="note"]').textContent).toBe('dark first 0');
    expect(find('#content [data-testid="note"]').textContent).toBe('dark second 0');
    expect([...find('#editor').classList]).toEqual(['mine']);
    expect(find('#title').childElementCount).toBeGreaterThan(0);
    expect(editors).toHaveLength(1);
    await vi.waitFor(() => expect(find('[data-testid="state"]').textContent).toBe('ready 1'), BOOT);
    expect(find('#crumbs').textContent).toBe('Home');

    find('#editor [data-testid="note"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(find('#editor [data-testid="note"]').textContent).toBe('dark first 1');

    data.set(pageDocument('new'));
    await settle();
    expect(find('#view').textContent).toBe('newDo it');
    expect(find('label').textContent).toBe('newDo it');
    expect(find('aside').textContent).toBe('newDo itbetweennewDo it');
    expect(find('footer').textContent).toBe('after');

    said.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    dispose();
    await settle();
    expect(document.querySelectorAll('[data-blok-interface="blok"]')).toHaveLength(0);
  }, 60_000);
});
