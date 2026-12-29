/** The emoji picker is downloaded apart, and neither the click that asks for it nor the letters after it are lost. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Landings from '../../../../src/tools/callout/emoji-landing';
import type * as Picker from '../../../../src/tools/callout/emoji-picker';
import type { CalloutTool } from '../../../../src/tools/callout';
import type { API } from '../../../../types';

const PICKER = '../../../../src/tools/callout/emoji-picker';
const LANDINGS = '../../../../src/tools/callout/emoji-landing';
const GRID = '../../../../src/components/utils/emoji/emoji-grid.json';
const KEYWORDS = '../../../../src/components/utils/emoji/emoji-keywords.json';
const DATA = {
  categories: [{ id: 'people', emojis: ['fire', 'smile'] }],
  emojis: {
    fire: { id: 'fire', name: 'Fire', keywords: ['hot'], skins: [{ native: '🔥', unified: '1f525' }], version: 1 },
    smile: { id: 'smile', name: 'Smile', keywords: ['joy'], skins: [{ native: '😄', unified: '1f604' }], version: 1 },
  },
  aliases: {},
};
/** `arrive` ends the download. It is null until one waits for it. */
const download: { arrive: (() => void) | null; failures: number; count: number } = { arrive: null, failures: 0, count: 0 };
const landed: string[] = [];

const later = async <T>(original: () => Promise<T>): Promise<T> => {
  download.count += 1;
  if (download.failures > 0) {
    download.failures -= 1;
    throw new Error('offline');
  }
  const code = await original();

  await new Promise<void>((resolve) => {
    download.arrive = resolve;
  });

  return code;
};

const settle = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 20);
});

const arrive = async (): Promise<void> => {
  await vi.waitFor(() => expect(download.arrive).not.toBeNull());
  await settle();
  download.arrive?.();
  await vi.dynamicImportSettled();
  await settle();
};

const api = (): API => ({
  styles: { block: '' },
  i18n: { t: (key: string) => key, has: () => false, getLocale: () => 'en', getEnglishTranslation: () => '' },
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  blocks: { getChildren: () => [], getBlockIndex: () => 0 },
  caret: { setToBlock: vi.fn(), isAtStart: () => false },
} as unknown as API);

const tools: CalloutTool[] = [];

const callout = async (readOnly = false): Promise<{ tool: CalloutTool; button: HTMLButtonElement; face: HTMLElement }> => {
  const { CalloutTool: Tool } = await import('../../../../src/tools/callout');
  const tool = new Tool({ data: { emoji: '💡', textColor: null, backgroundColor: null }, config: {}, api: api(), readOnly, block: { id: 'c' } as never });
  const root = tool.render();
  const button = root.querySelector<HTMLButtonElement>('[data-blok-testid="callout-emoji-btn"]');
  const face = root.querySelector<HTMLElement>('[data-blok-testid="callout-emoji-face"]');

  tools.push(tool);
  document.body.append(root);
  if (button === null || face === null) throw new Error('no emoji button');

  return { tool, button, face };
};

const click = (button: HTMLElement): void => {
  button.focus();
  button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  button.click();
};

const picker = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-emoji-picker]:not([hidden])');
const search = (): HTMLInputElement | null => picker()?.querySelector('input') ?? null;

const type = (text: string): void => {
  const field = document.activeElement;

  if (!(field instanceof HTMLInputElement)) throw new Error('no field has the focus');
  field.value += text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  Object.assign(download, { arrive: null, failures: 0, count: 0 });
  landed.length = 0;
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.doMock(GRID, async () => (await import('../utils/emoji/emoji-data.fixture')).emojiGridModule(DATA));
  vi.doMock(KEYWORDS, async () => (await import('../utils/emoji/emoji-data.fixture')).emojiKeywordsModule(DATA));
  vi.doMock(PICKER, (original) => later(() => original<typeof Picker>()));
  vi.doMock(LANDINGS, async (original) => ({
    ...await original<typeof Landings>(),
    playLanding: (kind: string) => {
      landed.push(kind);

      return () => undefined;
    },
  }));
});

afterEach(() => {
  tools.splice(0).forEach((tool) => tool.destroy());
  [PICKER, LANDINGS, GRID, KEYWORDS].forEach((path) => vi.doUnmock(path));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the emoji picker while its code downloads', () => {
  it('opens from the first click, and the letters typed meanwhile are in its search', async () => {
    const { button } = await callout();

    click(button);
    expect(picker()).toBeNull();
    type('fi');
    type('re');
    await arrive();

    expect(search()?.value).toBe('fire');
    expect(search()).toHaveFocus();
    expect(picker()?.querySelectorAll('[data-emoji-native]')).toHaveLength(1);
  });

  it('plays a landing for the first pick', async () => {
    const { button, face } = await callout();

    click(button);
    await arrive();
    picker()?.querySelectorAll<HTMLElement>('[data-emoji-native]')[0]?.click();

    expect(face.textContent).not.toBe('💡');
    expect(landed).toHaveLength(1);
  });

  it('gives the focus back to the icon when the picker closes', async () => {
    const { button } = await callout();

    click(button);
    await arrive();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(picker()).toBeNull();
    expect(button).toHaveFocus();
  });

  it('a second click does not lose what was typed', async () => {
    const { button } = await callout();

    click(button);
    type('fire');
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    button.click();
    await arrive();

    expect(search()?.value).toBe('fire');
  });

  it('tries a failed download again on the next click', async () => {
    const { button } = await callout();

    download.failures = 1;
    click(button);
    await settle();
    expect(picker()).toBeNull();
    expect(button).toHaveFocus();
    click(button);
    await arrive();

    expect(download.count).toBe(2);
    expect(picker()).not.toBeNull();
  });

  it.each([
    ['a press elsewhere', (_tool: CalloutTool) => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['reading mode', (tool: CalloutTool) => tool.setReadOnly(true)],
    ['a removed block', (tool: CalloutTool) => tool.destroy()],
  ])('opens nothing after %s', async (_name, leave) => {
    const { tool, button } = await callout();

    click(button);
    leave(tool);
    await arrive();

    expect(picker()).toBeNull();
    expect(document.querySelectorAll('body > input')).toHaveLength(0);
  });

  it('a reader sees the emoji and downloads no picker', async () => {
    const { button, face } = await callout(true);

    click(button);
    await settle();

    expect(face.textContent).toBe('💡');
    expect(download.count).toBe(0);
  });

  it('every tool that opens it asks core to download it early', async () => {
    const { emojiPickerCode } = await import('../../../../src/components/shared/late-emoji-picker');
    const { Callout, TabsTool, Page, Database } = await import('../../../../src/tools');

    [Callout, TabsTool, Page, Database].forEach((tool) => {
      expect(Reflect.get(tool, 'blok.editingParts')).toContain(emojiPickerCode);
    });
    // Loading every tool afresh takes longer than 5 s on a cold runner.
  }, 30_000);
});
