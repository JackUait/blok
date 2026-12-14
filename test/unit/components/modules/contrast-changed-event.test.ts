import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { ContrastChanged, SettingChanged } from '../../../../src/components/events';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { Contrast } from '../../../../types';

interface Bus { on: (name: string, handler: (payload: unknown) => void) => void }

interface Runtime {
  events: Bus;
  contrast: Contrast;
}

const editors: Blok[] = [];

const createEditor = async (config: Record<string, unknown>): Promise<Runtime> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);

  const editor = new Blok({ holder, minHeight: 50, tabSync: false, ...config });

  editors.push(editor);
  await editor.isReady;

  // `events` reaches the instance through the API prototype swap; the class type does not list it.
  return editor as unknown as Runtime;
};

/** Payloads of every emit with this name on any editor bus, boot included. */
const spyEmits = (name: string): (() => unknown[]) => {
  const emit = vi.spyOn(EventsDispatcher.prototype, 'emit');

  return () => emit.mock.calls.filter(([eventName]) => eventName === name).map((call): unknown => call[1]);
};

describe('editor.contrast', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    for (const editor of editors) {
      await editor.isReady;
      editor.destroy();
    }
    editors.length = 0;
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-blok-contrast');
    vi.restoreAllMocks();
  });

  it('is usable before ready: reads the buffered mode and applies it once ready', async () => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);

    const editor = new Blok({ holder, minHeight: 50, tabSync: false });
    const runtime = editor as unknown as Runtime;

    editors.push(editor);

    expect(runtime.contrast.get()).toBe('auto');
    expect(runtime.contrast.getResolved()).toBe('normal');

    runtime.contrast.set('high');
    expect(runtime.contrast.get()).toBe('high');

    await editor.isReady;

    expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');
    expect(runtime.contrast.getResolved()).toBe('high');
  });

  it('sets the attribute from the boot config and removes it for auto', async () => {
    const editor = await createEditor({ contrast: 'normal' });

    expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('normal');

    editor.contrast.set('auto');

    expect(document.documentElement.hasAttribute('data-blok-contrast')).toBe(false);
  });

  it('announces a runtime change for tab sync, never as a public SettingChanged', async () => {
    const settings = spyEmits(SettingChanged);
    const contrast = spyEmits(ContrastChanged);
    const editor = await createEditor({});

    editor.contrast.set('high');

    expect(contrast()).toEqual([{ value: 'high' }]);
    expect(settings()).toEqual([]);
  });

  it('stays silent for the boot config, the pre-ready replay and an unchanged value', async () => {
    const contrast = spyEmits(ContrastChanged);
    const holder = document.createElement('div');

    document.body.appendChild(holder);

    const early = new Blok({ holder, minHeight: 50, tabSync: false });

    editors.push(early);
    (early as unknown as Runtime).contrast.set('high');
    await early.isReady;

    const editor = await createEditor({ contrast: 'high' });

    editor.contrast.set('high');

    expect(contrast()).toEqual([]);
  });
});
