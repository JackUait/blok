import { afterEach, describe, expect, it, vi } from 'vitest';
import { hydrate } from '@solidjs/web';
import type { MountedRoot } from '../src/runtime-contract';
import { solid } from '../src/solid-runtime';
import { el } from './fixtures/element';
import { cleanup, isSolid2, settle } from './fixtures/harness';
import { SERVER_HTML, ServerPage } from './fixtures/server-page';

/** The script a server page carries, reduced to what `hydrate` reads. */
const startHydration = (): void => {
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe: () => undefined, done: false } });
};

describe('the Solid runtime on a page from the server', () => {
  afterEach(async () => {
    await cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, '_$HY');
  });

  it('keeps the nodes of the server, and draws a root mounted while the page hydrates', async () => {
    const errors = vi.fn();
    const roots: MountedRoot[] = [];
    const page = document.body.appendChild(document.createElement('div'));

    page.innerHTML = SERVER_HTML;
    const [box, footer] = [page.querySelector('#box'), page.querySelector('footer')];

    startHydration();
    const dispose = hydrate(
      () =>
        solid.component(ServerPage, {
          onScope: (scope: ReturnType<typeof solid.scope>, find: () => HTMLElement | undefined) => {
            const host = find()?.appendChild(document.createElement('div'));

            if (host !== undefined) {
              roots.push(solid.mountRoot(scope, host, () => el('button', {}, () => 'block'), errors));
            }
          },
        }) as Node,
      page
    );

    await settle();

    expect(page.querySelector('#box')).toBe(box);
    expect(page.querySelector('footer')).toBe(footer);
    expect(box?.querySelector('button')?.textContent).toBe('block');
    expect(errors).not.toHaveBeenCalled();
    roots.forEach((root) => root.dispose());
    dispose();
  });

  it.runIf(isSolid2)('lets the page load its modules, and draws a root mounted in the meantime', async () => {
    const page = document.body.appendChild(document.createElement('div'));
    const host = document.body.appendChild(document.createElement('div'));
    const module: { load: () => void } = { load: () => undefined };
    const loading = new Promise<void>((resolve) => {
      module.load = resolve;
    });

    startHydration();
    // What a server page with a lazy module carries.
    Object.assign(Reflect.get(globalThis, '_$HY') as WeakKey, {
      modules: {},
      loading: { module: loading },
      r: { island_assets: { module: '/module.js' } },
    });
    const dispose = hydrate(() => null, page, { renderId: 'island' });
    const queue = globalThis.queueMicrotask;
    const queued = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((run) => {
      // An endless loop would hang the test.
      if (queued.mock.calls.length < 1000) {
        queue(run);
      }
    });
    const root = solid.mountRoot(null, host, () => el('button', {}, () => 'block'), vi.fn());

    await settle();
    expect(queued.mock.calls.length).toBeLessThan(1000);
    expect(host.textContent).toBe('');
    module.load();

    await vi.waitFor(() => expect(host.textContent).toBe('block'));
    root.dispose();
    dispose();
  });
});
