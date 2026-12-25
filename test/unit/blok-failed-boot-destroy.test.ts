import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../src/blok';
import { Paragraph } from '../../src/tools/paragraph';
import type { BlokConfig, OutputData } from '../../types';

type Listener = { target: EventTarget; type: string; handler: unknown; capture: boolean };

const captureOf = (options: unknown): boolean =>
  options === true || (typeof options === 'object' && options !== null && 'capture' in options && options.capture === true);

/** Tracks the page-level listeners alive right now. */
const watchPageListeners = (): (() => string[]) => {
  const live: Listener[] = [];
  const targets: EventTarget[] = [window, document];

  for (const target of targets) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);

    vi.spyOn(target, 'addEventListener').mockImplementation((...args: Parameters<typeof add>) => {
      const [type, handler, options] = args;

      live.push({ target, type, handler, capture: captureOf(options) });
      add(type, handler, options);
    });
    vi.spyOn(target, 'removeEventListener').mockImplementation((...args: Parameters<typeof remove>) => {
      const [type, handler, options] = args;
      const at = live.findIndex((entry) =>
        entry.target === target && entry.type === type && entry.handler === handler && entry.capture === captureOf(options));

      if (at !== -1) {
        live.splice(at, 1);
      }
      remove(type, handler, options);
    });
  }

  return () => live.map((entry) => `${entry.target === window ? 'window' : 'document'}:${entry.type}`);
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const notATool = {} as NonNullable<BlokConfig['tools']>[string];

/** Stops the start after the blocks are ready and before the theme is. */
class EditOnly extends Paragraph {
  public static get isReadOnlySupported(): boolean {
    return false;
  }
}

const FAILURES: Array<[string, (holder: HTMLElement) => BlokConfig, string]> = [
  ['a tool without a class', (holder) => ({ holder, tools: { paragraph: Paragraph, broken: notATool } }), 'must be a constructor function'],
  ['a missing holder', () => ({ holder: 'no-such-holder', tools: { paragraph: Paragraph } }), 'is missing'],
  ['a refused option', (holder) => ({ holder, documentId: '', tools: { paragraph: Paragraph } }), 'documentId'],
  ['a tool that cannot be read-only', (holder) => ({ holder, readOnly: true, tools: { paragraph: EditOnly } }), 'read-only'],
  ['a rejected load', (holder) => ({
    holder,
    tools: { paragraph: Paragraph },
    persistence: {
      load: async (): Promise<OutputData> => {
        throw new Error('endpoint down');
      },
      save: async (): Promise<void> => {},
    },
  }), 'endpoint down'],
];

describe('destroy() after a failed start', () => {
  let holder: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    holder.remove();
  });

  it.each(FAILURES)('releases everything after %s', async (_name, configOf, message) => {
    const pageListeners = watchPageListeners();
    const editor = new Blok(configOf(holder));

    await expect(editor.isReady).rejects.toThrow(message);
    expect(() => editor.destroy()).not.toThrow();

    expect(pageListeners()).toEqual([]);
    expect(holder.childElementCount).toBe(0);

    const timers = vi.spyOn(window, 'setTimeout');

    // A one-off idle job may still land; a retry loop never leaves a quiet window.
    await vi.waitFor(async () => {
      timers.mockClear();
      await wait(50);
      expect(timers).toHaveBeenCalledTimes(1);
    }, { timeout: 5_000 });
    expect(pageListeners()).toEqual([]);
  }, 60_000);

  it('releases everything when destroy() came before the start failed', async () => {
    const pageListeners = watchPageListeners();
    const editor = new Blok({ holder, tools: { paragraph: Paragraph, broken: notATool } });
    const ready = editor.isReady;

    editor.destroy();

    await expect(ready).rejects.toThrow('must be a constructor function');
    expect(pageListeners()).toEqual([]);
  }, 60_000);

  it('leaves the theme of another editor on the page alone', async () => {
    const otherHolder = document.createElement('div');

    document.body.appendChild(otherHolder);
    const other = new Blok({ holder: otherHolder, theme: 'dark', contrast: 'high', tools: { paragraph: Paragraph } });

    await other.isReady;
    const attributes = (): string[] => document.documentElement.getAttributeNames()
      .map((name) => `${name}=${document.documentElement.getAttribute(name) ?? ''}`);
    const regions = (): number => document.querySelectorAll('[aria-live]').length;
    const before = { attributes: attributes(), regions: regions() };

    expect(before.attributes.length).toBeGreaterThan(1);
    expect(before.regions).toBeGreaterThan(0);

    const failed = new Blok({ holder, tools: { paragraph: Paragraph, broken: notATool } });

    await expect(failed.isReady).rejects.toThrow('must be a constructor function');
    failed.destroy();

    expect({ attributes: attributes(), regions: regions() }).toEqual(before);
    other.destroy();
    otherHolder.remove();
  }, 60_000);
});

describe('a failed start that the host never destroys', () => {
  let holder: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    holder.remove();
  });

  it.each(FAILURES)('stops its retry timers after %s', async (_name, configOf, message) => {
    const editor = new Blok(configOf(holder));

    await expect(editor.isReady).rejects.toThrow(message);

    const timers = vi.spyOn(window, 'setTimeout');

    try {
      await vi.waitFor(async () => {
        timers.mockClear();
        await wait(50);
        expect(timers).toHaveBeenCalledTimes(1);
      }, { timeout: 5_000 });
    } finally {
      editor.destroy();
    }
  }, 60_000);
});
