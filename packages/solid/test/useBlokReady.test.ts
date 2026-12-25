import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerInstance, unregisterInstance } from '../../../src/components/utils/ready-registry';
import type { Accessor } from '../src/runtime-contract';
import { solid } from '../src/solid-runtime';
import { useBlokReady } from '../src/useBlokReady';
import { el } from './fixtures/element';
import { cleanup, renderComponent, settle } from './fixtures/harness';

interface ProbeProps {
  scoped: boolean;
  resolved: boolean;
  onReady: (ready: Accessor<boolean>) => void;
}

const ReadyProbe = (props: ProbeProps): unknown => {
  const box: { element?: Element } = {};
  const ready = solid.untrack(() => props.scoped)
    ? useBlokReady({ within: () => (props.resolved ? box.element : undefined) })
    : useBlokReady();

  solid.untrack(() => props.onReady(ready));

  return solid.div({}, (element) => {
    box.element = element;
  });
};

const show = (props: Partial<ProbeProps>) => {
  const seen: { ready: Accessor<boolean> } = { ready: () => false };
  const view = renderComponent(ReadyProbe, {
    scoped: true,
    resolved: true,
    onReady: (ready) => {
      seen.ready = ready;
    },
    ...props,
  });

  return { ...view, isReady: () => solid.untrack(() => seen.ready()), scope: view.target.firstElementChild ?? view.target };
};

const keys: WeakKey[] = [];

/** Register a booting editor inside `scope`. Returns the way to finish its boot. */
const boot = (scope: Element): (() => void) => {
  const key = {};
  const wrapper = document.createElement('div');

  scope.appendChild(wrapper);
  keys.push(key);

  return registerInstance(key, () => wrapper);
};

beforeEach(() => vi.clearAllMocks());

afterEach(async () => {
  await cleanup();
  keys.splice(0).forEach((key) => unregisterInstance(key));
});

describe('useBlokReady', () => {
  it('goes true once the editor in its scope is ready', async () => {
    const { isReady, scope } = show({});
    const finish = boot(scope);

    await settle();
    expect(isReady()).toBe(false);
    finish();
    await settle();
    expect(isReady()).toBe(true);
  });

  it('is there in the page: it draws again', async () => {
    const { target } = renderComponent(() => {
      const ready = useBlokReady();

      return el('p', {}, () => () => (ready() ? 'ready' : 'waiting'));
    }, {});
    const finish = boot(document.body);

    await settle();
    expect(target.textContent).toBe('waiting');
    finish();
    await settle();
    expect(target.textContent).toBe('ready');
  });

  it('ignores editors outside its scope', async () => {
    const { isReady, scope } = show({});

    boot(document.body);
    boot(scope)();
    await settle();
    expect(isReady()).toBe(true);
  });

  it('is not ready while its scope is missing, though every editor on the page is', async () => {
    boot(document.body)();
    const view = show({ resolved: false });

    await settle();
    expect(view.isReady()).toBe(false);
    view.set({ resolved: true });
    boot(view.scope)();
    await settle();
    expect(view.isReady()).toBe(true);
  });

  it('stops listening on unmount', async () => {
    const { isReady, destroy } = show({ scoped: false });
    const finish = boot(document.body);

    await settle();
    destroy();
    await settle();
    finish();
    await settle();
    expect(isReady()).toBe(false);
  });
});
