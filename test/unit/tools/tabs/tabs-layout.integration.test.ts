import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { IconCheck20 } from '../../../../src/components/icons';
import { Paragraph } from '../../../../src/tools/paragraph';
import { TabsTool } from '../../../../src/tools/tabs';
import { TabTool } from '../../../../src/tools/tab';
import type { API, OutputBlockData, OutputData } from '../../../../types';

interface MenuRow {
  name?: string;
  title?: string;
  icon?: string;
  trailingIcon?: string;
  onActivate?: () => void;
}

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  history: { undo: () => void; redo: () => void };
  module: {
    yjsManager: { stopCapturing: () => void };
    blockManager: { getBlockById: (id: string) => { getTunes: () => { toolTunes: MenuRow[] } } | undefined };
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => {
      setTimeout(resolve, 0);
    });
    await new Promise(resolve => {
      requestAnimationFrame(() => resolve(undefined));
    });
  }
};

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const boot = async (blocks: OutputBlockData[], readOnly = false): Promise<TestEditor> => {
  const instance = new Blok({
    holder,
    readOnly,
    tools: { paragraph: Paragraph, tabs: TabsTool, tab: TabTool },
    data: { blocks },
  }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await settle();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const doc = (data: Record<string, unknown> = {}): OutputBlockData[] => [
  { id: 'tabs', type: 'tabs', data, content: ['t1', 't2', 't3'] },
  { id: 't1', type: 'tab', data: { title: 'Overview' }, parent: 'tabs', content: ['p1'] },
  { id: 'p1', type: 'paragraph', data: { text: 'one' }, parent: 't1' },
  { id: 't2', type: 'tab', data: { title: 'Timeline' }, parent: 'tabs', content: [] },
  { id: 't3', type: 'tab', data: { title: 'Risks' }, parent: 'tabs', content: [] },
];

const part = (name: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-blok-tabs-${name}]`);

  if (element === null) {
    throw new Error(`no ${name}`);
  }

  return element;
};

const pills = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));

const onSide = (): boolean => part('strip').hasAttribute('data-blok-tabs-side') && part('panels').hasAttribute('data-blok-tabs-side');

const savedTabs = async (instance: TestEditor): Promise<Record<string, unknown>> => {
  const saved = await instance.save();
  const block = saved.blocks.find(candidate => candidate.type === 'tabs');

  return block?.data ?? {};
};

const menuRows = (instance: TestEditor): MenuRow[] => {
  const rows = instance.module.blockManager.getBlockById('tabs')?.getTunes().toolTunes ?? [];

  return rows.filter(candidate => candidate.name?.startsWith('tabs-layout-') === true);
};

const row = (instance: TestEditor, name: string): MenuRow => {
  const found = menuRows(instance).find(candidate => candidate.name === name);

  if (found === undefined) {
    throw new Error(`no menu row ${name}`);
  }

  return found;
};

/** jsdom lays nothing out: give the block a width, as a browser would. */
const widen = (width: number): void => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function clientWidth(this: HTMLElement) {
    return this.hasAttribute('data-blok-tabs') ? width : 0;
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  holder = document.createElement('div');
  document.body.appendChild(holder);
});

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  holder?.remove();
  holder = undefined;
  vi.restoreAllMocks();
});

describe('tabs block: tabs on top or on the side', () => {
  it('shows a saved side view with the tabs in a column', async () => {
    await boot(doc({ layout: 'side' }));

    expect(onSide()).toBe(true);
    expect(part('scroller').getAttribute('aria-orientation')).toBe('vertical');
  });

  it('keeps tabs on top when nothing is saved', async () => {
    const instance = await boot(doc());

    expect(onSide()).toBe(false);
    expect(part('scroller').getAttribute('aria-orientation')).toBe('horizontal');
    expect(await savedTabs(instance)).toEqual({});
  });

  it('saves the side view with the block', async () => {
    const instance = await boot(doc({ layout: 'side' }));

    expect(await savedTabs(instance)).toEqual({ layout: 'side' });
  });

  it('never marks the tool root, so turning the strip is not a content edit', async () => {
    await boot(doc({ layout: 'side' }));

    const root = document.querySelector<HTMLElement>('[data-blok-tabs]');

    expect(root?.hasAttribute('data-blok-tabs-side')).toBe(false);
  });

  it('offers both views in the block menu and checks the current one', async () => {
    const instance = await boot(doc());

    expect(menuRows(instance).map(candidate => candidate.name)).toEqual(['tabs-layout-top', 'tabs-layout-side']);
    expect(row(instance, 'tabs-layout-top').title).toBe('Tabs on top');
    expect(row(instance, 'tabs-layout-side').title).toBe('Tabs on the side');
    expect(row(instance, 'tabs-layout-top').trailingIcon).toBe(IconCheck20);
    expect(row(instance, 'tabs-layout-side').trailingIcon).toBeUndefined();
  });

  it('moves the tabs to the side from the block menu, and saves it', async () => {
    const instance = await boot(doc());

    row(instance, 'tabs-layout-side').onActivate?.();
    await settle();

    expect(onSide()).toBe(true);
    expect(await savedTabs(instance)).toEqual({ layout: 'side' });
    expect(row(instance, 'tabs-layout-side').trailingIcon).toBe(IconCheck20);
    expect(row(instance, 'tabs-layout-top').trailingIcon).toBeUndefined();
  });

  it('moves the tabs back on top from the block menu, and saves nothing', async () => {
    const instance = await boot(doc({ layout: 'side' }));

    row(instance, 'tabs-layout-top').onActivate?.();
    await settle();

    expect(onSide()).toBe(false);
    expect(await savedTabs(instance)).toEqual({});
  });

  it('undoes a view change', async () => {
    const instance = await boot(doc());

    row(instance, 'tabs-layout-side').onActivate?.();
    await settle();
    instance.module.yjsManager.stopCapturing();
    instance.history.undo();
    await settle();

    expect(onSide()).toBe(false);
    expect(await savedTabs(instance)).toEqual({});
  });

  it('keeps the open tab open when the view changes', async () => {
    const instance = await boot(doc());

    pills()[1].click();
    await settle();
    row(instance, 'tabs-layout-side').onActivate?.();
    await settle();

    expect(pills().map(pill => pill.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  });

  it('moves between tabs with the up and down arrows on the side', async () => {
    await boot(doc({ layout: 'side' }));

    pills()[0].focus();
    pills()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await settle();

    expect(pills().map(pill => pill.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  });

  it('moves between tabs with the left and right arrows on top', async () => {
    await boot(doc());

    pills()[0].focus();
    pills()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await settle();

    expect(pills().map(pill => pill.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);

    pills()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await settle();

    expect(pills().map(pill => pill.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  });

  // Under 480px a column of tabs leaves no room for the content.
  it('shows a saved side view on top in a narrow block, and keeps the saved choice', async () => {
    widen(390);

    const instance = await boot(doc({ layout: 'side' }));

    expect(onSide()).toBe(false);
    expect(await savedTabs(instance)).toEqual({ layout: 'side' });
    expect(row(instance, 'tabs-layout-side').trailingIcon).toBe(IconCheck20);
  });

  it('shows the side view in a block wide enough for it', async () => {
    widen(720);
    await boot(doc({ layout: 'side' }));

    expect(onSide()).toBe(true);
  });

  it('offers no view rows while read-only', async () => {
    const instance = await boot(doc({ layout: 'side' }), true);

    expect(onSide()).toBe(true);
    expect(menuRows(instance)).toEqual([]);
  });

  it('ignores a view it does not know', async () => {
    const instance = await boot(doc({ layout: 'diagonal' }));

    expect(onSide()).toBe(false);
    expect(await savedTabs(instance)).toEqual({});
  });
});

describe('tabs block: strip parts', () => {
  // The hidden twin that holds a pill at its widest reads the title from here.
  it('writes each title on its label, for the weight twin', async () => {
    await boot(doc());

    const labels = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-tabs-pill-label]'));

    expect(labels.map(label => label.getAttribute('data-blok-tabs-pill-label'))).toEqual(['Overview', 'Timeline', 'Risks']);
  });

  it('names the add button, for the row it becomes on the side', async () => {
    await boot(doc());

    const add = part('add');

    expect(add.querySelector('[data-blok-tabs-add-label]')?.textContent).toBe('Add tab');
    expect(add.getAttribute('aria-label')).toBe('Add tab');
  });

  const hintAfterHover = async (): Promise<string | null> => {
    const add = part('add');

    add.dispatchEvent(new MouseEvent('mouseenter'));
    await new Promise(resolve => {
      setTimeout(resolve, 650);
    });

    const shown = document.querySelector('[data-blok-testid="tooltip"][data-blok-shown="true"]');

    return shown?.textContent ?? null;
  };

  it('shows no hint on the add row on the side, where the row says its name', async () => {
    await boot(doc({ layout: 'side' }));

    expect(await hintAfterHover()).toBeNull();
  });

  it('marks the strip as liftable, for the grab cursor', async () => {
    await boot(doc());

    expect(part('strip').hasAttribute('data-blok-tabs-liftable')).toBe(true);
  });

  it('does not mark a read-only strip as liftable', async () => {
    await boot(doc(), true);

    expect(part('strip').hasAttribute('data-blok-tabs-liftable')).toBe(false);
  });

  it('keeps the hint on the bare add button on top', async () => {
    await boot(doc());

    expect(await hintAfterHover()).toBe(part('add').getAttribute('aria-label'));
  });
});

describe('tabs block: turning the strip', () => {
  interface Flight {
    target: HTMLElement;
    frames: Keyframe[];
    options: KeyframeAnimationOptions;
  }

  let flights: Flight[] = [];

  const box = (left: number, top: number): DOMRect =>
    ({ left, top, width: 50, height: 32, right: left + 50, bottom: top + 32, x: left, y: top, toJSON: () => ({}) });

  /** Tabs stand in a row on top and in a column on the side; the card moves right to make room. */
  const layOut = (): void => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function place(this: HTMLElement) {
      const side = this.closest('[data-blok-tabs]')?.querySelector('[data-blok-tabs-strip]')?.hasAttribute('data-blok-tabs-side') === true;
      const index = Array.from(this.parentElement?.querySelectorAll('[role="tab"]') ?? []).indexOf(this);

      if (this.getAttribute('role') === 'tab') {
        return side ? box(0, 24 + index * 34) : box(24 + index * 54, 0);
      }

      if (this.hasAttribute('data-blok-tabs-panels')) {
        return side ? box(167, 0) : box(0, 31);
      }

      return box(0, 0);
    });
  };

  beforeEach(() => {
    flights = [];
    Object.assign(HTMLElement.prototype, {
      animate(this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions): Animation {
        flights.push({ target: this, frames, options });

        return { cancel: vi.fn(), finish: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation;
      },
      getAnimations: (): Animation[] => [],
    });
  });

  afterEach(() => {
    delete (HTMLElement.prototype as Partial<{ animate: unknown }>).animate;
    delete (HTMLElement.prototype as Partial<{ getAnimations: unknown }>).getAnimations;
    vi.unstubAllGlobals();
  });

  const flightOf = (element: Element | null | undefined): Flight | undefined => flights.find(flight => flight.target === element);

  it('flies each tab from its old place to its new one, one after another', async () => {
    const instance = await boot(doc());

    layOut();
    flights = [];
    row(instance, 'tabs-layout-side').onActivate?.();

    const [first, second, third] = pills();

    expect(flightOf(first)?.frames).toEqual([{ transform: 'translate(24px, -24px)' }, { transform: 'none' }]);
    expect(flightOf(second)?.frames[0]).toEqual({ transform: 'translate(78px, -58px)' });
    expect(flightOf(third)?.frames[0]).toEqual({ transform: 'translate(132px, -92px)' });
    expect([first, second, third].map(pill => flightOf(pill)?.options.delay)).toEqual([0, 16, 32]);
    // Held at the old place until its turn comes, never shown at the new one first.
    expect(flightOf(third)?.options.fill).toBe('backwards');
  });

  it('moves the card with the tabs, and brings the open tab sheet in last', async () => {
    const instance = await boot(doc());

    layOut();
    flights = [];
    row(instance, 'tabs-layout-side').onActivate?.();

    expect(flightOf(part('panels'))?.frames[0]).toEqual({ transform: 'translate(-167px, 31px)' });
    expect(flightOf(part('indicator'))?.frames.map(frame => frame.opacity)).toEqual([0, 0, 1]);
  });

  it('turns at once when the reader asks for less motion', async () => {
    const instance = await boot(doc());

    layOut();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    flights = [];
    row(instance, 'tabs-layout-side').onActivate?.();

    expect(onSide()).toBe(true);
    expect(flights).toEqual([]);
  });

  it('puts a lifted strip down before the tabs land', async () => {
    const instance = await boot(doc());
    const strip = part('strip');
    const scroller = part('scroller');

    strip.setAttribute('data-lifted', '');
    scroller.style.transform = 'translate(40px, 90px)';
    row(instance, 'tabs-layout-side').onActivate?.();

    expect(strip.hasAttribute('data-lifted')).toBe(false);
    expect(scroller.style.transform).toBe('');
  });

  it('lets the strip be lifted only where a column fits, and never while read-only', async () => {
    widen(390);
    await boot(doc());

    const strip = part('strip');

    strip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 600, clientY: 16 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 600, clientY: 90 }));
    expect(strip.hasAttribute('data-lifted')).toBe(false);
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 600, clientY: 90 }));

    vi.restoreAllMocks();
    widen(720);
    strip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 600, clientY: 16 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 600, clientY: 90 }));
    expect(strip.hasAttribute('data-lifted')).toBe(true);
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 600, clientY: 90 }));
  });

  it('turns the strip when the lifted tabs are let go over the tray, and saves it', async () => {
    widen(720);

    const instance = await boot(doc());
    const strip = part('strip');

    // The block box is at the origin in jsdom: the tray zone is below 44px, within 220px of the start.
    strip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 100, clientY: 0 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 100, clientY: 120 }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 100, clientY: 120 }));
    await settle();

    expect(onSide()).toBe(true);
    expect(await savedTabs(instance)).toEqual({ layout: 'side' });
  });
});
