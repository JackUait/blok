import { afterEach, describe, expect, it } from 'vitest';
import { registerInstance, unregisterInstance } from '../../../src/components/utils/ready-registry';
import { ReadyProbe } from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';

const keys: WeakKey[] = [];

/** Register a booting editor inside `scope`. Returns the way to finish its boot. */
const boot = (scope: Element): (() => void) => {
  const key = {};
  const wrapper = document.createElement('div');

  scope.appendChild(wrapper);
  keys.push(key);

  return registerInstance(key, () => wrapper);
};

const scopeOf = (target: HTMLElement): Element => target.firstElementChild ?? target;

afterEach(async () => {
  await cleanup();
  keys.splice(0).forEach((key) => unregisterInstance(key));
});

describe('useBlokReady', () => {
  it('goes true once the editor in its scope is ready', async () => {
    const { app, target } = renderComponent(ReadyProbe, { scoped: true });
    const finish = boot(scopeOf(target));

    await settle();
    expect(app.isReady()).toBe(false);
    finish();
    await settle();
    expect(target.textContent).toContain('ready');
  });

  it('ignores editors outside its scope', async () => {
    const { app, target } = renderComponent(ReadyProbe, { scoped: true });

    boot(document.body);
    boot(scopeOf(target))();
    await settle();
    expect(app.isReady()).toBe(true);
  });

  it('is not ready while its scope is missing, though every editor on the page is', async () => {
    boot(document.body)();
    const view = renderComponent(ReadyProbe, { scoped: true, resolved: false });

    await settle();
    expect(view.app.isReady()).toBe(false);
    view.set({ resolved: true });
    boot(scopeOf(view.target))();
    await settle();
    expect(view.app.isReady()).toBe(true);
  });

  it('watches the whole page without a scope', async () => {
    const { app } = renderComponent(ReadyProbe, { scoped: false });
    const finish = boot(document.body);

    await settle();
    expect(app.isReady()).toBe(false);
    finish();
    await settle();
    expect(app.isReady()).toBe(true);
  });

  it('stops listening on unmount', async () => {
    const { app, destroy } = renderComponent(ReadyProbe, { scoped: false });

    const finish = boot(document.body);

    await settle();
    await destroy();
    finish();
    await settle();
    expect(app.isReady()).toBe(false);
  });
});
