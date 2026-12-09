import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { API, BlockToolConstructorOptions } from '../../../../types';
import type { CalloutData, CalloutConfig } from '../../../../src/tools/callout/types';
import { CalloutTool } from '../../../../src/tools/callout';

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

type Origin = BlockToolConstructorOptions<CalloutData, CalloutConfig>['origin'];

const createTool = (origin: Origin, data: Partial<CalloutData> = {}): CalloutTool => new CalloutTool({
  data: data as CalloutData,
  config: {},
  api: createMockAPI(),
  readOnly: false,
  block: { id: 'callout-block-id', contentIds: [] } as never,
  origin,
});

type Settings = Array<{ children: { items: Array<{ element: HTMLElement }> } }>;

const pickSwatch = (tool: CalloutTool, testId: string): void => {
  const picker = (tool.renderSettings() as Settings)[1].children.items[0].element;
  const swatch = picker.querySelector<HTMLButtonElement>(`[data-blok-testid="${testId}"]`);

  if (swatch === null) {
    throw new Error(`No swatch ${testId}`);
  }

  swatch.click();
};

describe('a new callout takes the colors picked last', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    });
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('starts with no colors when none were ever picked', () => {
    const saved = createTool('user').save();

    expect(saved.textColor).toBeNull();
    expect(saved.backgroundColor).toBeNull();
  });

  it('gives a callout made from the toolbox the last picked text and background', () => {
    const first = createTool('user');

    pickSwatch(first, 'callout-color-swatch-background-color-blue');
    pickSwatch(first, 'callout-color-swatch-color-red');

    const saved = createTool('user').save();

    expect(saved.backgroundColor).toBe('blue');
    expect(saved.textColor).toBe('red');
  });

  it('paints the new callout with the remembered colors', () => {
    pickSwatch(createTool('user'), 'callout-color-swatch-background-color-green');

    const wrapper = createTool('user').render();

    expect(wrapper.style.backgroundColor).toContain('green');
  });

  it('remembers a reset to default as no color', () => {
    const first = createTool('user');

    pickSwatch(first, 'callout-color-swatch-background-color-blue');
    pickSwatch(first, 'callout-color-swatch-background-color-default');

    expect(createTool('user').save().backgroundColor).toBeNull();
  });

  it('gives a callout made by turning a block into one the last picked colors', () => {
    pickSwatch(createTool('user'), 'callout-color-swatch-background-color-purple');

    const saved = createTool('convert', { emoji: '💡', textColor: null, backgroundColor: null }).save();

    expect(saved.backgroundColor).toBe('purple');
  });

  it('keeps colors a toolbox entry sets on purpose', () => {
    pickSwatch(createTool('user'), 'callout-color-swatch-background-color-blue');

    expect(createTool('user', { backgroundColor: 'yellow' }).save().backgroundColor).toBe('yellow');
  });

  it.each(['load', 'replay', 'paste', 'probe', 'api'] as const)(
    'leaves a callout made with origin «%s» as its data says',
    (origin) => {
      pickSwatch(createTool('user'), 'callout-color-swatch-background-color-blue');
      pickSwatch(createTool('user'), 'callout-color-swatch-color-red');

      const saved = createTool(origin, { emoji: '💡', textColor: null, backgroundColor: null }).save();

      expect(saved.backgroundColor).toBeNull();
      expect(saved.textColor).toBeNull();
    }
  );

  it('ignores broken stored data', () => {
    localStorage.setItem('blok-callout-colors', '{not json');

    const saved = createTool('user').save();

    expect(saved.backgroundColor).toBeNull();
    expect(saved.textColor).toBeNull();
  });
});
