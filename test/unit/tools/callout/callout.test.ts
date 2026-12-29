// test/unit/tools/callout/callout.test.ts

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import type { API, BlockToolConstructorOptions } from '../../../../types';
import { PopoverItemType } from '../../../../types/utils/popover/popover-item-type';
import type { CalloutData, CalloutConfig } from '../../../../src/tools/callout/types';
import { TOGGLE_ATTR } from '../../../../src/tools/toggle/constants';
import { readyPicker } from '../../../../src/components/shared/late-emoji-picker';

vi.mock('../../../../src/components/utils/emoji/emoji-data', () => ({
  loadEmojiGrid: vi.fn().mockResolvedValue([]),
  loadEmojiData: vi.fn().mockResolvedValue([]),
  searchEmojis: vi.fn().mockReturnValue([]),
  groupEmojisByCategory: vi.fn().mockReturnValue(new Map()),
  CURATED_CALLOUT_EMOJIS: [],
}));

const createMockAPI = (): API => ({
  styles: { block: 'ce-block', inlineToolbar: '', inlineToolButton: '', inlineToolButtonActive: '', settingsButton: '', settingsButtonActive: '', selected: '' },
  i18n: { t: (k: string) => k, has: vi.fn().mockReturnValue(false), getLocale: vi.fn().mockReturnValue('en'), getEnglishTranslation: vi.fn().mockReturnValue('') },
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  blocks: {
    insertInsideParent: vi.fn().mockReturnValue({ id: 'child-id', holder: document.createElement('div') }),
    convert: vi.fn(),
    getBlockIndex: vi.fn().mockReturnValue(0),
    getChildren: vi.fn().mockReturnValue([]),
    update: vi.fn(),
    delete: vi.fn(),
  },
  caret: { setToBlock: vi.fn(), isAtStart: vi.fn().mockReturnValue(false) },
  toolbar: { toggleBlockSettings: vi.fn() },
} as unknown as API);

const createOptions = (
  data: Partial<CalloutData> = {},
  overrides: { readOnly?: boolean } = {}
): BlockToolConstructorOptions<CalloutData, CalloutConfig> => ({
  data: { emoji: '💡', textColor: null, backgroundColor: null, ...data },
  config: {},
  api: createMockAPI(),
  readOnly: overrides.readOnly ?? false,
  block: { id: 'callout-block-id' } as never,
});

// With the code there, a click opens the picker at once.
beforeAll(async () => {
  await readyPicker.load();
});

describe('CalloutTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // JSDOM doesn't implement matchMedia — stub it for EmojiPicker theme detection
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  describe('render()', () => {
    it('returns an HTMLElement', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const el = tool.render();
      expect(el).toBeInstanceOf(HTMLElement);
    });

    it('contains an emoji button', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({ emoji: '💡' }));
      const el = tool.render();
      const btn = el.querySelector('button');
      expect(btn).not.toBeNull();
      expect(btn!.textContent).toBe('💡');
    });

    it('does NOT contain a contentEditable text element owned by the tool', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const el = tool.render();
      const editables = el.querySelectorAll('[contenteditable="true"]');
      expect(editables).toHaveLength(0);
    });

    it('contains a child container', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const el = tool.render();
      const childContainer = el.querySelector('[data-blok-toggle-children]');
      expect(childContainer).not.toBeNull();
    });
  });

  describe('getToolbarAnchorElement()', () => {
    it('anchors the handle on the card, as Notion puts a callout\'s handle on its top row', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const el = tool.render();

      expect(tool.getToolbarAnchorElement()).toBe(el);
      expect(el.hasAttribute('data-blok-frame-spans')).toBe(true);
    });
  });

  describe('rendered()', () => {
    it('mounts the children of a slotless child inside the callout body, right after their parent', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const opts = createOptions();
      const line = { id: 'line', name: 'paragraph', holder: document.createElement('div') };
      const nested = { id: 'nested', name: 'paragraph', holder: document.createElement('div') };
      const outside = document.createElement('div');
      const tree: Record<string, typeof line[]> = { 'callout-block-id': [line], line: [nested] };

      outside.append(line.holder, nested.holder);
      (opts.api.blocks.getChildren as ReturnType<typeof vi.fn>).mockImplementation((id: string) => tree[id] ?? []);
      const tool = new CalloutTool(opts);
      const wrapper = tool.render();

      tool.rendered();

      const container = wrapper.querySelector('[data-blok-toggle-children]');

      expect(nested.holder.parentElement).toBe(container);
      expect(line.holder.nextElementSibling).toBe(nested.holder);
    });

    it('creates an initial child block and appends its holder when no children exist', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const opts = createOptions();
      const tool = new CalloutTool(opts);
      const wrapper = tool.render();

      tool.rendered();

      expect(opts.api.blocks.insertInsideParent).toHaveBeenCalledWith('callout-block-id', expect.any(Number), undefined);
      expect(opts.api.caret.setToBlock).toHaveBeenCalledWith('child-id', 'start');

      // Verify the new child's holder was appended to the childContainer
      const container = wrapper.querySelector('[data-blok-toggle-children]')!;
      const newChildHolder = (opts.api.blocks.insertInsideParent as ReturnType<typeof vi.fn>).mock.results[0].value.holder as HTMLElement;
      expect(container.contains(newChildHolder)).toBe(true);
    });

    it('seeds the initial child paragraph with imported text when converting from another tool', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const opts = createOptions({ __importedText: 'Converted paragraph text' });
      const tool = new CalloutTool(opts);

      tool.render();
      tool.rendered();

      expect(opts.api.blocks.insertInsideParent).toHaveBeenCalledWith(
        'callout-block-id',
        expect.any(Number),
        { text: 'Converted paragraph text' }
      );
      // Caret should land at the END of the seeded content so the user can keep typing.
      expect(opts.api.caret.setToBlock).toHaveBeenCalledWith('child-id', 'end');
    });

    it('clears pending child text after the first seed so re-renders do not duplicate it', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const opts = createOptions({ __importedText: 'Once only' });
      const tool = new CalloutTool(opts);

      tool.render();
      tool.rendered();

      // Simulate a second rendered() call after a round-trip where no children exist yet.
      (opts.api.blocks.getChildren as ReturnType<typeof vi.fn>).mockReturnValue([]);
      (opts.api.blocks.insertInsideParent as ReturnType<typeof vi.fn>).mockClear();
      tool.rendered();

      expect(opts.api.blocks.insertInsideParent).toHaveBeenCalledWith(
        'callout-block-id',
        expect.any(Number),
        undefined
      );
    });

    it('does NOT persist __importedText to saved data', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const opts = createOptions({ __importedText: 'transient' });
      const tool = new CalloutTool(opts);

      const saved = tool.save();

      expect(saved).not.toHaveProperty('__importedText');
      expect(saved).toEqual({
        emoji: '💡',
        textColor: null,
        backgroundColor: null,
      });
    });

    it('does NOT create a child block when children already exist', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const opts = createOptions();
      const mockChild = { id: 'existing-child', holder: document.createElement('div') };
      (opts.api.blocks.getChildren as ReturnType<typeof vi.fn>).mockReturnValue([mockChild]);

      const tool = new CalloutTool(opts);
      tool.render();
      tool.rendered();

      expect(opts.api.blocks.insertInsideParent).not.toHaveBeenCalled();
    });

    it('appends existing children to childContainer', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const opts = createOptions();
      const childHolder = document.createElement('div');
      const mockChild = { id: 'existing-child', holder: childHolder };
      (opts.api.blocks.getChildren as ReturnType<typeof vi.fn>).mockReturnValue([mockChild]);

      const tool = new CalloutTool(opts);
      const wrapper = tool.render();
      tool.rendered();

      const container = wrapper.querySelector('[data-blok-toggle-children]')!;
      expect(container.contains(childHolder)).toBe(true);
    });
  });

  describe('cross-parent block stealing', () => {
    it('should not steal a child holder that is already inside another parent container', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');

      // Create a child holder that is already placed inside another parent's child container
      const otherParentContainer = document.createElement('div');
      otherParentContainer.setAttribute(TOGGLE_ATTR.toggleChildren, '');
      otherParentContainer.setAttribute('data-blok-nested-blocks', '');

      const childHolder = document.createElement('div');
      otherParentContainer.appendChild(childHolder);

      // Create options with a mock API that returns this pre-placed child
      const opts = createOptions();
      const mockChild = { id: 'stolen-child', holder: childHolder };
      (opts.api.blocks.getChildren as ReturnType<typeof vi.fn>).mockReturnValue([mockChild]);

      const tool = new CalloutTool(opts);
      const wrapper = tool.render();
      tool.rendered();

      const ownChildContainer = wrapper.querySelector(`[${TOGGLE_ATTR.toggleChildren}]`)!;

      // The child holder should remain in its original parent container
      expect(otherParentContainer.contains(childHolder)).toBe(true);
      // The callout's own child container should NOT contain the stolen holder
      expect(ownChildContainer.contains(childHolder)).toBe(false);
    });
  });

  describe('save()', () => {
    it('returns emoji, textColor, and backgroundColor', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({ emoji: '✅', textColor: 'green', backgroundColor: 'green' }));
      tool.render();
      const saved = tool.save();
      expect(saved).toEqual({ emoji: '✅', textColor: 'green', backgroundColor: 'green' });
    });

    it('returns null colors for defaults', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const saved = tool.save();
      expect(saved).toEqual({ emoji: '💡', textColor: null, backgroundColor: null });
    });
  });

  describe('validate()', () => {
    it('always returns true', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      expect(tool.validate({ emoji: '', textColor: null, backgroundColor: null })).toBe(true);
      expect(tool.validate({ emoji: '💡', textColor: 'blue', backgroundColor: 'blue' })).toBe(true);
    });
  });

  describe('renderSettings()', () => {
    it('returns an array of two items', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const settings = tool.renderSettings();
      expect(Array.isArray(settings)).toBe(true);
      expect(settings).toHaveLength(2);
    });

    it('first item is the "Edit icon" button with smile icon and correct title', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const settings = tool.renderSettings() as Array<{ title: string; icon: string; name: string }>;
      expect(settings[1].title).toBe('tools.callout.editIcon');
      expect(settings[1].name).toBe('callout-edit-icon');
      const { IconEmojiSmile20 } = await import('../../../../src/components/icons');
      expect(settings[1].icon).toBe(IconEmojiSmile20);
    });

    it('"Edit icon" button closes the settings popover on activate', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const settings = tool.renderSettings() as Array<{ closeOnActivate: boolean }>;
      expect(settings[1].closeOnActivate).toBe(true);
    });

    it('"Edit icon" onActivate opens the emoji picker', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const settings = tool.renderSettings() as Array<{ onActivate: () => void }>;

      settings[1].onActivate();

      // The emoji picker element should have been appended to document.body
      const pickerEl = document.body.querySelector('[data-blok-emoji-picker]');
      expect(pickerEl).not.toBeNull();
    });

    it('second item is the color picker with paint roller icon and name', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const settings = tool.renderSettings() as Array<{ title: string; icon: string; name: string }>;
      expect(settings[0].title).toBe('tools.callout.color');
      expect(settings[0].name).toBe('callout-color');
      const { IconPaintRoller20 } = await import('../../../../src/components/icons');
      expect(settings[0].icon).toBe(IconPaintRoller20);
    });

    it('color picker children contain a single Html item with the shared color picker', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ type: PopoverItemType; element: HTMLElement }> };
      }>;
      expect(settings[0].children.items).toHaveLength(1);
      expect(settings[0].children.items[0].type).toBe(PopoverItemType.Html);
      expect(settings[0].children.items[0].element.getAttribute('data-blok-testid')).toBe('callout-color-picker');
    });

    it('color picker shows chevron on children (submenu arrow)', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();
      const settings = tool.renderSettings() as Array<{ children: { hideChevron?: boolean } }>;
      expect(settings[0].children.hideChevron).toBeUndefined();
    });

    it('a reopened color menu shows recent colors picked elsewhere since the last open', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      type Settings = Array<{ children: { items: Array<{ element: HTMLElement }> } }>;
      const pickerOf = (): HTMLElement => (tool.renderSettings() as Settings)[0].children.items[0].element;

      tool.render();
      localStorage.removeItem('blok-recent-colors');
      pickerOf();

      try {
        localStorage.setItem('blok-recent-colors', JSON.stringify([{ name: 'red', field: 'text' }]));
        window.dispatchEvent(new StorageEvent('storage', { key: 'blok-recent-colors', storageArea: localStorage }));

        expect(pickerOf().querySelector('[data-blok-testid="callout-color-swatch-recent-text-red"]')).not.toBeNull();
      } finally {
        localStorage.removeItem('blok-recent-colors');
      }
    });
  });

  describe('block menu', () => {
    it('is titled "Callout" with Turn into first, like Notion\'s', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');

      expect(CalloutTool.blockMenu).toEqual({ titled: true });
    });

    it('lists Color before Edit icon, in Notion\'s order', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());

      tool.render();
      const names = (tool.renderSettings() as Array<{ name?: string }>).map((item) => item.name);

      expect(names).toEqual(['callout-color', 'callout-edit-icon']);
    });
  });

  describe('color change via picker', () => {
    it('marks the callout\'s own background and text color as current when the menu opens', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({ backgroundColor: 'blue', textColor: 'red' }));

      tool.render();
      const settings = tool.renderSettings() as Array<{ name?: string; children: { items: Array<{ element: HTMLElement }> } }>;
      const picker = settings.find((item) => item.name === 'callout-color')?.children.items[0].element;
      const row = (testId: string): string | null | undefined =>
        picker?.querySelector(`[data-blok-testid="${testId}"]`)?.getAttribute('aria-pressed');

      expect(row('callout-color-swatch-background-color-blue')).toBe('true');
      expect(row('callout-color-swatch-background-color-default')).toBe('false');
      expect(row('callout-color-swatch-color-red')).toBe('true');
      expect(row('callout-color-swatch-color-default')).toBe('false');
    });

    it('clicking a background swatch applies backgroundColor to wrapper', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const wrapper = tool.render();

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const pickerEl = settings[0].children.items[0].element;
      const blueBgSwatch = pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-background-color-blue"]'
      );

      blueBgSwatch!.click();

      expect(wrapper.style.backgroundColor).toBe('var(--blok-blue-fill-soft)');
      expect(wrapper.style.border).toBe('1px solid transparent');
    });

    it('closes the block menu after a pick, as Notion does (U140)', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const options = createOptions();
      const tool = new CalloutTool(options);

      tool.render();

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const swatch = settings[0].children.items[0].element.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-background-color-blue"]'
      );

      swatch?.click();

      expect(options.api.toolbar.toggleBlockSettings).toHaveBeenCalledWith(false);
    });

    it('sets --_blok-search-input-bg to color-mix variant when background color is applied', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const wrapper = tool.render();

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const pickerEl = settings[0].children.items[0].element;

      pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-background-color-blue"]'
      )!.click();

      expect(wrapper.style.getPropertyValue('--_blok-search-input-bg')).toBe('light-dark(color-mix(in srgb, var(--blok-blue-fill-soft) 70%, white), color-mix(in srgb, var(--blok-blue-fill-soft) 85%, white))');
    });

    it('removes --_blok-search-input-bg when background color is cleared', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({ backgroundColor: 'blue' }));
      const wrapper = tool.render();

      expect(wrapper.style.getPropertyValue('--_blok-search-input-bg')).toBe('light-dark(color-mix(in srgb, var(--blok-blue-fill-soft) 70%, white), color-mix(in srgb, var(--blok-blue-fill-soft) 85%, white))');

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const pickerEl = settings[0].children.items[0].element;

      pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-background-color-default"]'
      )!.click();

      expect(wrapper.style.getPropertyValue('--_blok-search-input-bg')).toBe('');
    });

    it('clicking a text swatch applies text color to wrapper', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const wrapper = tool.render();

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const pickerEl = settings[0].children.items[0].element;
      const blueTextSwatch = pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-color-blue"]'
      );

      blueTextSwatch!.click();

      expect(wrapper.style.color).toBe('var(--blok-blue-text-soft)');
    });

    it('text on a filled callout uses the deep callout ink', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({ textColor: 'pink', backgroundColor: 'orange' }));
      const wrapper = tool.render();

      expect(wrapper.style.color).toBe('var(--blok-pink-text-deep)');
    });

    it('text switches back to the marker color when the fill is removed', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({ textColor: 'pink', backgroundColor: 'orange' }));
      const wrapper = tool.render();

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const pickerEl = settings[0].children.items[0].element;

      pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-background-color-default"]'
      )?.click();

      expect(wrapper.style.color).toBe('var(--blok-pink-text-soft)');
    });

    it('clicking default background swatch removes bg and adds border', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({ backgroundColor: 'blue' }));
      const wrapper = tool.render();

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const pickerEl = settings[0].children.items[0].element;
      const defaultBgSwatch = pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-background-color-default"]'
      );

      defaultBgSwatch!.click();

      expect(wrapper.style.backgroundColor).toBe('');
      expect(wrapper.style.border).toBe('1px solid var(--blok-line-overlay)');
    });

    it('save reflects picker selections', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      tool.render();

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;
      const pickerEl = settings[0].children.items[0].element;

      pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-color-blue"]'
      )!.click();
      pickerEl.querySelector<HTMLButtonElement>(
        '[data-blok-testid="callout-color-swatch-background-color-green"]'
      )!.click();

      const saved = tool.save();
      expect(saved.textColor).toBe('blue');
      expect(saved.backgroundColor).toBe('green');
    });
  });

  describe('normalizeData handles legacy fields', () => {
    it('maps variant to backgroundColor when no backgroundColor present', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'note',
        backgroundColor: undefined,
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBe('blue');
    });

    it('maps isEmojiVisible false to empty emoji', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        isEmojiVisible: false,
        emoji: '💡',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.emoji).toBe('');
    });

    it('maps isEmojiVisible true with null emoji to default emoji', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        isEmojiVisible: true,
        emoji: null,
      } as unknown as Partial<CalloutData>);

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.emoji).toBe('💡');
    });

    it('preserves new-format data when no legacy fields present', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        emoji: '🔥',
        textColor: 'red',
        backgroundColor: 'blue',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.emoji).toBe('🔥');
      expect(saved.textColor).toBe('red');
      expect(saved.backgroundColor).toBe('blue');
    });

    it('maps variant "general" to backgroundColor null', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'general',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBeNull();
    });

    it('maps variant "important" to backgroundColor "purple"', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'important',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBe('purple');
    });

    it('maps variant "warning" to backgroundColor "orange"', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'warning',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBe('orange');
    });

    it('maps variant "additional" to backgroundColor "yellow"', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'additional',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBe('yellow');
    });

    it('maps variant "recommendation" to backgroundColor "green"', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'recommendation',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBe('green');
    });

    it('maps variant "caution" to backgroundColor "red"', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'caution',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBe('red');
    });

    it('maps unknown variant to backgroundColor null', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'unknown_variant',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBeNull();
    });

    it('uses legacy path when both variant and backgroundColor are present', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        variant: 'warning',
        backgroundColor: 'blue',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.backgroundColor).toBe('orange');
    });

    it('maps isEmojiVisible true with empty string emoji to default emoji', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout/index');
      const options = createOptions({
        isEmojiVisible: true,
        emoji: '',
      });

      const tool = new CalloutTool(options);
      const saved = tool.save();

      expect(saved.emoji).toBe('💡');
    });
  });

  describe('static getters', () => {
    it('toolbox returns icon and titleKey for i18n lookup', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const toolbox = CalloutTool.toolbox;
      expect(toolbox).toMatchObject({ titleKey: 'callout' });
      const entry = Array.isArray(toolbox) ? toolbox[0] : toolbox;
      expect(typeof entry.icon).toBe('string');
    });

    it('isReadOnlySupported returns true', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      expect(CalloutTool.isReadOnlySupported).toBe(true);
    });

    it('sanitize does NOT have a text property', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      expect(CalloutTool.sanitize).not.toHaveProperty('text');
    });

    it('conversionConfig imports with default emoji and null colors, capturing source text as transient __importedText', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const cfg = CalloutTool.conversionConfig;
      const imported = (cfg.import as (text: string) => CalloutData)('hello');

      expect(imported).toEqual({
        emoji: '💡',
        textColor: null,
        backgroundColor: null,
        __importedText: 'hello',
      });
    });

    it('conversionConfig.import captures empty strings so constructor skips seeding', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const cfg = CalloutTool.conversionConfig;
      const imported = (cfg.import as (text: string) => CalloutData)('');

      expect(imported).toMatchObject({ __importedText: '' });
    });
  });

  describe('setReadOnly()', () => {
    it('disables emoji button when entering readonly', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const el = tool.render();
      const btn = el.querySelector<HTMLButtonElement>('[data-blok-testid="callout-emoji-btn"]');

      expect(btn).not.toBeNull();
      expect(btn!.disabled).toBe(false);

      tool.setReadOnly(true);

      expect(btn!.disabled).toBe(true);
    });

    it('enables emoji button when exiting readonly', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions({}, { readOnly: true }));
      const el = tool.render();
      const btn = el.querySelector<HTMLButtonElement>('[data-blok-testid="callout-emoji-btn"]');

      expect(btn).not.toBeNull();
      expect(btn!.disabled).toBe(true);

      tool.setReadOnly(false);

      expect(btn!.disabled).toBe(false);
    });

    it('preserves DOM element reference across toggle', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const el = tool.render();

      tool.setReadOnly(true);
      tool.setReadOnly(false);

      expect(tool.render()).toBe(el);
    });
  });

  describe('custom emojiPicker config', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('calls config.emojiPicker instead of opening built-in picker when provided', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const customPicker = vi.fn();
      const options = createOptions({}, {});
      // Override config with custom picker
      (options as unknown as { config: { emojiPicker: typeof customPicker } }).config = {
        emojiPicker: customPicker,
      };
      const tool = new CalloutTool(options);
      const wrapper = tool.render();
      const emojiBtn = wrapper.querySelector('[data-blok-testid="callout-emoji-btn"]') as HTMLButtonElement;

      emojiBtn.click();

      expect(customPicker).toHaveBeenCalledOnce();
      // The callback passed to customPicker should set the emoji when called
      const [onSelect] = customPicker.mock.calls[0] as [(emoji: string) => void];

      onSelect('🎉');
      // The displayed emoji lives in the face span; a transient knock-out
      // ghost of the previous emoji may coexist in the button while animating
      const face = emojiBtn.querySelector('[data-blok-testid="callout-emoji-face"]');

      expect(face!.textContent).toBe('🎉');
    });

    it('opens built-in picker when config.emojiPicker is not provided', async () => {
      const emojiPickerOpenSpy = vi.fn().mockResolvedValue(undefined);
      vi.resetModules();
      vi.doMock('../../../../src/tools/callout/emoji-data', () => ({
        loadEmojiData: vi.fn().mockResolvedValue([]),
        searchEmojis: vi.fn().mockReturnValue([]),
        groupEmojisByCategory: vi.fn().mockReturnValue(new Map()),
        CURATED_CALLOUT_EMOJIS: [],
      }));
      vi.doMock('../../../../src/tools/callout/emoji-picker', () => {
        class MockEmojiPicker {
          getElement() { return document.createElement('div'); }
          isOpen() { return false; }
          close() {}
          open(...args: unknown[]) { emojiPickerOpenSpy(...args); }
        }
        return { EmojiPicker: MockEmojiPicker };
      });
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const tool = new CalloutTool(createOptions());
      const wrapper = tool.render();
      const emojiBtn = wrapper.querySelector('[data-blok-testid="callout-emoji-btn"]') as HTMLButtonElement;

      document.body.append(wrapper);
      emojiBtn.click();

      await vi.waitFor(() => expect(emojiPickerOpenSpy).toHaveBeenCalledOnce());
      wrapper.remove();
      vi.doUnmock('../../../../src/tools/callout/emoji-picker');
      vi.doUnmock('../../../../src/tools/callout/emoji-data');
    });

    it('clears emoji when onSelect is called with empty string', async () => {
      const { CalloutTool } = await import('../../../../src/tools/callout');
      const customPicker = vi.fn();
      const options = createOptions({}, {});
      (options as unknown as { config: { emojiPicker: typeof customPicker } }).config = {
        emojiPicker: customPicker,
      };
      const tool = new CalloutTool(options);
      const wrapper = tool.render();
      const emojiBtn = wrapper.querySelector('[data-blok-testid="callout-emoji-btn"]') as HTMLButtonElement;

      emojiBtn.click();
      const [onSelect] = customPicker.mock.calls[0] as [(emoji: string) => void];
      onSelect('');

      const face = emojiBtn.querySelector('[data-blok-testid="callout-emoji-face"]');

      expect(face!.textContent).toBe('');
    });
  });
});
