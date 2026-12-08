import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { API, BlockToolConstructorOptions } from '../../../../types';
import type { SpacerData } from '../../../../src/tools/spacer/types';
import { BlockSettingsClosed } from '../../../../src/components/events/BlockSettingsClosed';
import { BlockSettingsOpened } from '../../../../src/components/events/BlockSettingsOpened';

type Listener = () => void;

const createBus = (): { api: API; emit: (name: string) => void; count: () => number } => {
  const listeners = new Map<string, Set<Listener>>();
  const api = {
    i18n: { t: (k: string) => k },
    events: {
      on: (name: string, cb: Listener): void => {
        listeners.set(name, (listeners.get(name) ?? new Set()).add(cb));
      },
      off: (name: string, cb: Listener): void => {
        listeners.get(name)?.delete(cb);
      },
    },
  } as unknown as API;

  return {
    api,
    emit: (name) => [ ...(listeners.get(name) ?? []) ].forEach((cb) => cb()),
    count: () => [ ...listeners.values() ].reduce((sum, set) => sum + set.size, 0),
  };
};

const createOptions = (api: API, selected: boolean, readOnly = false): BlockToolConstructorOptions<SpacerData> => ({
  data: { height: 64 },
  config: {},
  api,
  readOnly,
  block: { id: 'spacer-block-id', selected } as never,
});

const chromeOf = (el: HTMLElement): HTMLElement[] =>
  Array.from(el.querySelectorAll<HTMLElement>('[data-blok-spacer-grip], [data-blok-spacer-readout]'));

const isRevealed = (el: HTMLElement): boolean =>
  el.classList.contains('outline-dashed') && chromeOf(el).every((node) => !node.classList.contains('opacity-0'));

const isHidden = (el: HTMLElement): boolean =>
  !el.classList.contains('outline-dashed') && chromeOf(el).every((node) => node.classList.contains('opacity-0'));

describe('SpacerTool — controls while its block menu is open', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the outline, grips and size while its own block menu is open, and hides them when it closes', async () => {
    const { SpacerTool } = await import('../../../../src/tools/spacer');
    const bus = createBus();
    const el = new SpacerTool(createOptions(bus.api, true)).render();

    expect(isHidden(el)).toBe(true);

    bus.emit(BlockSettingsOpened);
    expect(isRevealed(el)).toBe(true);

    bus.emit(BlockSettingsClosed);
    expect(isHidden(el)).toBe(true);
  });

  it('stays hidden when the open menu belongs to another block', async () => {
    const { SpacerTool } = await import('../../../../src/tools/spacer');
    const bus = createBus();
    const el = new SpacerTool(createOptions(bus.api, false)).render();

    bus.emit(BlockSettingsOpened);

    expect(isHidden(el)).toBe(true);
  });

  it('keeps a spacer that is being dragged revealed when the menu closes', async () => {
    const { SpacerTool } = await import('../../../../src/tools/spacer');
    const bus = createBus();
    const el = new SpacerTool(createOptions(bus.api, true)).render();

    bus.emit(BlockSettingsOpened);
    el.setAttribute('data-blok-spacer-dragging', '');
    bus.emit(BlockSettingsClosed);

    expect(isRevealed(el)).toBe(true);
  });

  it('shows nothing in read-only mode, and works once the spacer becomes editable', async () => {
    const { SpacerTool } = await import('../../../../src/tools/spacer');
    const bus = createBus();
    const tool = new SpacerTool(createOptions(bus.api, true, true));
    const el = tool.render();

    bus.emit(BlockSettingsOpened);
    expect(el.classList.contains('outline-dashed')).toBe(false);
    bus.emit(BlockSettingsClosed);

    tool.setReadOnly(false);
    bus.emit(BlockSettingsOpened);
    expect(isRevealed(el)).toBe(true);
  });

  it('stops listening when the block is removed', async () => {
    const { SpacerTool } = await import('../../../../src/tools/spacer');
    const bus = createBus();
    const tool = new SpacerTool(createOptions(bus.api, true));

    tool.render();
    expect(bus.count()).toBe(2);

    tool.removed();
    expect(bus.count()).toBe(0);
  });
});
