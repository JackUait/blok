import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Header, type HeaderConfig, type HeaderData } from '../../../src/tools/header';
import { IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620 } from '../../../src/components/icons';
import { TOGGLE_ATTR } from '../../../src/tools/toggle/constants';
import { clean } from '../../../src/components/utils/sanitizer';
import { show as tooltipShow } from '../../../src/components/utils/tooltip';
import type { API, BlockToolConstructorOptions, SanitizerConfig } from '../../../types';
import type { MenuConfig } from '../../../types/tools/menu-config';
import { createMemoryViewState } from '../../helpers/view-state';
import '../helpers/editor-color-picker';

vi.mock('../../../src/components/utils/tooltip', () => ({
  show: vi.fn(),
  hide: vi.fn(),
  onHover: vi.fn(),
  destroy: vi.fn(),
}));

const createMockAPI = (): API => ({
  styles: {
    block: 'blok-block',
    inlineToolbar: 'blok-inline-toolbar',
    inlineToolButton: 'blok-inline-tool-button',
    inlineToolButtonActive: 'blok-inline-tool-button--active',
    input: 'blok-input',
    loader: 'blok-loader',
    button: 'blok-button',
    settingsButton: 'blok-settings-button',
    settingsButtonActive: 'blok-settings-button--active',
  },
  i18n: {
    t: (key: string) => key,
    has: () => false,
  },
  blocks: {
    getChildren: vi.fn().mockReturnValue([]),
    setBlockParent: vi.fn(),
  },
  events: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
  viewState: createMemoryViewState(),
} as unknown as API);

const createHeaderOptions = (
  data: Partial<HeaderData> = {},
  config: HeaderConfig = {}
): BlockToolConstructorOptions<HeaderData, HeaderConfig> => ({
  data: { text: '', level: 2, ...data },
  config,
  api: createMockAPI(),
  readOnly: false,
  block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
});

/**
 * Seed this browser's personal state so the toggle heading renders open.
 */
const storeOpen = (api: API): void => {
  api.viewState.set('test-block-id', 'open', true);
};

/**
 * Helper to convert MenuConfig to array for easier testing
 */
const toMenuArray = (config: MenuConfig): Array<Record<string, unknown>> => {
  return (Array.isArray(config) ? config : [config]) as Array<Record<string, unknown>>;
};

const levelEntries = (config: MenuConfig): Array<Record<string, unknown>> => {
  return toMenuArray(config).filter(
    setting => (setting.dataset as Record<string, string> | undefined)?.['blok-header-level'] !== undefined
  );
};

describe('Header Tool - heading level entries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('offers no level controls: a level change goes through Turn into', () => {
    const header = new Header(createHeaderOptions({ text: 'Hi', level: 2 }));
    const settings = toMenuArray(header.renderSettings());

    expect(levelEntries(header.renderSettings())).toEqual([]);
    expect(settings.map(setting => setting.name)).toEqual(['block-color']);
  });
});

describe('Header Tool - Custom Configurations', () => {
  describe('placeholder configuration', () => {
    it('uses custom placeholder when provided', () => {
      const options = createHeaderOptions({}, { placeholder: 'Enter heading...' });
      const header = new Header(options);
      const element = header.render();

      expect(element).toHaveAttribute('data-placeholder', 'Enter heading...');
    });

    it('uses level name as placeholder when not provided', () => {
      const options = createHeaderOptions({}, {});
      const header = new Header(options);
      const element = header.render();

      expect(element).toHaveAttribute('data-placeholder', 'Heading 2');
    });

    it('does not render a placeholder in read-only mode', () => {
      const options = { ...createHeaderOptions({}, {}), readOnly: true };
      const header = new Header(options);
      const element = header.render();

      expect(element).not.toHaveAttribute('data-placeholder');
    });
  });


  describe('levels configuration', () => {
    it('renders a level the config does not allow as the nearest allowed one', () => {
      const header = new Header(createHeaderOptions({ text: 'Test', level: 5 }, { levels: [1, 2, 3] }));

      expect(header.render().tagName).toBe('H3');
    });

    it('allows all levels (1-6) when levels config is not provided', () => {
      const header = new Header(createHeaderOptions({ text: 'Test', level: 6 }, {}));

      expect(header.render().tagName).toBe('H6');
    });

    it('keeps a level the config allows', () => {
      const header = new Header(createHeaderOptions({ text: 'Test', level: 4 }, { levels: [2, 4, 6] }));

      expect(header.render().tagName).toBe('H4');
    });
  });

  describe('defaultLevel configuration', () => {
    it('uses custom default level when no level is provided in data', () => {
      const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
        data: { text: 'Test' } as HeaderData,
        config: { defaultLevel: 3 },
        api: createMockAPI(),
        readOnly: false,
        block: { dispatchChange: vi.fn() } as never,
      };
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('H3');
    });

    it('uses H2 as default when defaultLevel is not provided', () => {
      const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
        data: { text: 'Test' } as HeaderData,
        config: {},
        api: createMockAPI(),
        readOnly: false,
        block: { dispatchChange: vi.fn() } as never,
      };
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('H2');
    });

    it('falls back to H2 when specified defaultLevel is not in available levels', () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
        data: { text: 'Test' } as HeaderData,
        config: { levels: [1, 2], defaultLevel: 5 },
        api: createMockAPI(),
        readOnly: false,
        block: { dispatchChange: vi.fn() } as never,
      };
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('H2');
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('respects level from data even when defaultLevel is configured', () => {
      const options = createHeaderOptions({ text: 'Test', level: 4 }, { defaultLevel: 1 });
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('H4');
    });
  });


  describe('levelOverrides configuration', () => {
    it('applies custom tag override', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 1 },
        { levelOverrides: { 1: { tag: 'div' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('DIV');
    });

    it('applies custom name override to the placeholder', () => {
      const header = new Header(createHeaderOptions({ level: 1 }, { levelOverrides: { 1: { name: 'Title' } } }));

      expect(header.render()).toHaveAttribute('data-placeholder', 'Title');
    });

    it('applies custom font size via inline styles', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 1 },
        { levelOverrides: { 1: { size: '48px' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element.style.fontSize).toBe('48px');
    });

    it('applies custom margin top via inline styles', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 2 },
        { levelOverrides: { 2: { marginTop: '2rem' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element.style.marginTop).toBe('2rem');
    });

    it('applies custom margin bottom via inline styles', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 3 },
        { levelOverrides: { 3: { marginBottom: '1.5rem' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element.style.marginBottom).toBe('1.5rem');
    });

    it('applies multiple style overrides together', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 1 },
        {
          levelOverrides: {
            1: { tag: 'p', size: '3em', marginTop: '20px', marginBottom: '10px' },
          },
        }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('P');
      expect(element.style.fontSize).toBe('3em');
      expect(element.style.marginTop).toBe('20px');
      expect(element.style.marginBottom).toBe('10px');
    });

    it('preserves default values when override is not provided', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 1 },
        { levelOverrides: { 2: { size: '24px' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('H1');
      expect(element.style.fontSize).toBe('');
    });
  });


  describe('combined configurations', () => {
    it('works with levels and levelOverrides together', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 2 },
        {
          levels: [1, 2],
          levelOverrides: {
            1: { name: 'Main Title', size: '3rem' },
            2: { name: 'Section Title', size: '2rem' },
          },
        }
      );
      const element = new Header(options).render();

      expect(element.tagName).toBe('H2');
      expect(element.style.fontSize).toBe('2rem');
    });

    it('works with defaultLevel and levelOverrides together', () => {
      const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
        data: { text: 'Test' } as HeaderData,
        config: {
          defaultLevel: 3,
          levelOverrides: { 3: { tag: 'div', size: '1.5rem' } },
        },
        api: createMockAPI(),
        readOnly: false,
        block: { dispatchChange: vi.fn() } as never,
      };
      const header = new Header(options);
      const element = header.render();

      expect(element.tagName).toBe('DIV');
      expect(element.style.fontSize).toBe('1.5rem');
    });
  });

  describe('data handling', () => {
    it('preserves text content with custom configuration', () => {
      const options = createHeaderOptions(
        { text: '<b>Bold</b> text', level: 1 },
        { levelOverrides: { 1: { tag: 'div' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element.innerHTML).toBe('<b>Bold</b> text');
    });

    it('saves data correctly with custom tag', () => {
      const options = createHeaderOptions(
        { text: 'Test content', level: 1 },
        { levelOverrides: { 1: { tag: 'div' } } }
      );
      const header = new Header(options);
      const element = header.render();
      const savedData = header.save(element);

      expect(savedData.text).toBe('Test content');
      expect(savedData.level).toBe(1);
    });
  });

  it('does not save the slash-menu pill', () => {
    const header = new Header(createHeaderOptions({ text: 'Title ', level: 2 }));
    const element = header.render();
    const pill = document.createElement('span');

    pill.setAttribute('data-blok-slash-search', 'Type to search');
    pill.textContent = '/he';
    element.appendChild(pill);

    expect(header.save(element).text).toBe('Title /he');
  });

  describe('read-only mode', () => {
    it('respects read-only mode with custom configuration', () => {
      const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
        ...createHeaderOptions({ text: 'Test', level: 1 }, { levelOverrides: { 1: { tag: 'div' } } }),
        readOnly: true,
      };
      const header = new Header(options);
      const element = header.render();

      expect(element.contentEditable).toBe('false');
    });
  });

  describe('data-blok-tool attribute', () => {
    it('sets data-blok-tool attribute regardless of custom tag', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 1 },
        { levelOverrides: { 1: { tag: 'div' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element).toHaveAttribute('data-blok-tool', 'header');
    });
  });

  describe('data-blok-heading-level attribute', () => {
    it('stamps the level regardless of a custom tag override', () => {
      const options = createHeaderOptions(
        { text: 'Test', level: 1 },
        { levelOverrides: { 1: { tag: 'div' } } }
      );
      const header = new Header(options);
      const element = header.render();

      expect(element).toHaveAttribute('data-blok-heading-level', '1');
    });

    it('updates the level attribute after a level change', () => {
      const options = createHeaderOptions({ text: 'Test', level: 2 });
      const header = new Header(options);
      const element = header.render();

      const container = document.createElement('div');
      container.appendChild(element);

      header.data = { text: 'Test', level: 4 };

      const newElement = container.querySelector('[data-blok-tool="header"]');

      expect(newElement).toHaveAttribute('data-blok-heading-level', '4');
    });
  });

  describe('toggle heading (isToggleable)', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    describe('rendering', () => {
      it('renders a toggle arrow when isToggleable is true', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();
        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

        expect(arrow).not.toBeNull();
      });

      it('marks the heading row as the hover group for the arrow reveal', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();
        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

        expect(arrow?.parentElement?.className).toContain('group/toggle-row');
      });

      it.each([
        [1, 16, '[&>svg]:size-4', '0 0 16 16'],
        [2, 16, '[&>svg]:size-4', '0 0 16 16'],
        [3, 16, '[&>svg]:size-4', '0 0 16 16'],
        [4, 16, '[&>svg]:size-4', '0 0 16 16'],
        [5, 16, '[&>svg]:size-4', '0 0 16 16'],
        [6, 16, '[&>svg]:size-4', '0 0 16 16'],
      ])('shows the level %i triangle at %i px, the same as a toggle, as in Notion', (level, _size, sizeClass, viewBox) => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level, isToggleable: true });
        const element = new Header(options).render();
        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);
        const sizeClasses = (arrow?.className ?? '').split(' ').filter((name) => name.startsWith('[&>svg]:size-'));

        expect(sizeClasses).toEqual([sizeClass]);
        expect(arrow?.querySelector('svg')?.getAttribute('viewBox')).toBe(viewBox);
        expect(arrow?.className).not.toContain('clamp(');
        expect(arrow?.className).toMatch(/\btext-(?:xs|sm|base|lg|xl|\dxl)\b/);
      });

      it('gives the arrow a name and no hint', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();
        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

        if (!(arrow instanceof HTMLElement)) {
          throw new Error('arrow not rendered');
        }

        arrow.dispatchEvent(new MouseEvent('mouseenter'));

        expect(arrow.getAttribute('aria-label')).not.toBeNull();
        expect(tooltipShow).not.toHaveBeenCalled();
      });

      it('re-adds its OWN missing arrow even when a nested toggle child has one', () => {
        const header = new Header(createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true }));
        const element = header.render();
        const ownArrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);
        const headerRow = ownArrow?.parentElement;
        const slot = element.querySelector(`[${TOGGLE_ATTR.toggleChildren}]`);
        const nestedHolder = document.createElement('div');
        const nestedArrow = document.createElement('span');

        if (!(ownArrow instanceof HTMLElement) || !headerRow || !slot) {
          throw new Error('toggle heading not rendered');
        }

        nestedArrow.setAttribute(TOGGLE_ATTR.toggleArrow, '');
        nestedHolder.setAttribute('data-blok-element', '');
        nestedHolder.appendChild(nestedArrow);
        slot.appendChild(nestedHolder);
        ownArrow.remove();

        header.data = { text: 'Toggle Heading', level: 2, isToggleable: true };

        expect(headerRow.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`)).not.toBeNull();
      });

      it('does NOT render a toggle arrow when isToggleable is false', () => {
        const options = createHeaderOptions({ text: 'Normal Heading', level: 2, isToggleable: false });
        const header = new Header(options);
        const element = header.render();
        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

        expect(arrow).toBeNull();
      });

      it('does NOT render a toggle arrow when isToggleable is undefined', () => {
        const options = createHeaderOptions({ text: 'Normal Heading', level: 2 });
        const header = new Header(options);
        const element = header.render();
        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

        expect(arrow).toBeNull();
      });

      it('starts collapsed when nothing is stored, in editing mode', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const wrapper = header.render();
        // data-blok-toggle-open is on the heading element inside the wrapper
        const heading = wrapper.querySelector(`[${TOGGLE_ATTR.toggleOpen}]`);

        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
      });

      it('starts collapsed when nothing is stored, in readOnly mode', () => {
        const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
          data: { text: 'Toggle Heading', level: 2, isToggleable: true },
          config: {},
          api: createMockAPI(),
          readOnly: true,
          block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
        };
        const header = new Header(options);
        const wrapper = header.render();
        const heading = wrapper.querySelector(`[${TOGGLE_ATTR.toggleOpen}]`);

        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
      });

      it('stores expand/collapse personally, without block.dispatchChange or saved isOpen', () => {
        const dispatchChange = vi.fn();
        const options = createHeaderOptions({ text: 'Toggle', level: 2, isToggleable: true });

        options.block = { id: 'test-block-id', dispatchChange } as never;

        const header = new Header(options);

        const element = header.render();

        header.expand();
        expect(options.api.viewState.get('test-block-id', 'open')).toBe(true);
        expect(header.save(element)).not.toHaveProperty('isOpen');

        header.collapse();
        expect(options.api.viewState.get('test-block-id', 'open')).toBe(false);
        expect(header.save(element)).not.toHaveProperty('isOpen');

        expect(dispatchChange).not.toHaveBeenCalled();
      });

      it('arrow element is outside the contenteditable heading (wrapper sibling)', () => {
        const options = createHeaderOptions({ text: 'Test', level: 2, isToggleable: true });
        const header = new Header(options);
        const wrapper = header.render();

        const arrow = wrapper.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`) as HTMLElement;
        const heading = wrapper.querySelector('h2') as HTMLElement;

        expect(arrow).not.toBeNull();
        expect(heading).not.toBeNull();
        // Arrow and heading must be siblings in the inner header row, not inside each other.
        // The outer wrapper's first child is the inner row (positioning context for the arrow).
        const headerRow = wrapper.children[0] as HTMLElement;
        expect(headerRow.children[0]).toBe(arrow);
        expect(headerRow.children[1]).toBe(heading);
        expect(heading.contains(arrow)).toBe(false);
      });

      it('anchors the arrow to the first line of a multi-line heading (not vertically centered)', () => {
        const options = createHeaderOptions({ text: 'Test', level: 2, isToggleable: true });
        const header = new Header(options);
        const wrapper = header.render();
        const arrow = wrapper.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`) as HTMLElement;

        // top-1/2 centres the arrow across the WHOLE heading, so on a multi-line toggle
        // heading it drifts to the middle line. Anchor its centre to the first line:
        // top-[calc(var(--blok-block-padding-top,7px)+0.65em)] = heading top padding
        // (token-driven so host padding overrides keep the arrow aligned) + half a
        // line, then -translate-y-1/2 pulls the fixed-size pill up so its own centre
        // lands there.
        expect(arrow.className).not.toContain('top-1/2');
        expect(arrow.className).toContain('top-[calc(var(--blok-block-padding-top,7px)_+_0.65em)]');
        expect(arrow.className).toContain('-translate-y-1/2');
        // The em in the calc must resolve against the heading font-size (arrow is a
        // sibling, not a child), so the level's text-size class is copied onto it.
        expect(arrow.className).toContain('text-2xl');
      });

      it('gives the arrow a fixed 24px square container that does not scale with heading level', () => {
        const level1 = new Header(createHeaderOptions({ text: 'A', level: 1, isToggleable: true })).render();
        const level6 = new Header(createHeaderOptions({ text: 'B', level: 6, isToggleable: true })).render();
        const arrow1 = level1.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`) as HTMLElement;
        const arrow6 = level6.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`) as HTMLElement;

        for (const arrow of [arrow1, arrow6]) {
          // Fixed pixel square — never an em-based height that would grow with the heading.
          expect(arrow.className.split(' ')).toContain('h-6');
          expect(arrow.className.split(' ')).toContain('w-6');
          expect(arrow.className).not.toContain('h-[1.3em]');
        }
      });

      it('marks wrapper data-blok-toggle-empty="true" when the toggle heading has no children', () => {
        const api = createMockAPI();
        const getChildren = api.blocks.getChildren as unknown as ReturnType<typeof vi.fn>;
        getChildren.mockReturnValue([]);
        const header = new Header({
          data: { text: 'Toggle Heading', level: 2, isToggleable: true },
          config: {},
          api,
          readOnly: false,
          block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
        });
        const wrapper = header.render();
        header.rendered();

        expect(wrapper.getAttribute(TOGGLE_ATTR.toggleEmpty)).toBe('true');
      });

      it('marks wrapper data-blok-toggle-empty="false" when a child block has text content', () => {
        const api = createMockAPI();
        const getChildren = api.blocks.getChildren as unknown as ReturnType<typeof vi.fn>;
        const childHolder = document.createElement('div');
        childHolder.textContent = 'Some body text';
        getChildren.mockReturnValue([{ holder: childHolder }]);
        const header = new Header({
          data: { text: 'Toggle Heading', level: 2, isToggleable: true },
          config: {},
          api,
          readOnly: false,
          block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
        });
        const wrapper = header.render();
        header.rendered();

        expect(wrapper.getAttribute(TOGGLE_ATTR.toggleEmpty)).toBe('false');
      });

      it('preserves heading text content when isToggleable is true', () => {
        const options = createHeaderOptions({ text: '<b>Bold</b> toggle heading', level: 1, isToggleable: true });
        const header = new Header(options);
        const element = header.render();

        expect(element.innerHTML).toContain('<b>Bold</b> toggle heading');
      });

      it('applies ps-7 padding to heading element when isToggleable is true', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const wrapper = header.render();
        const heading = wrapper.querySelector('h2') as HTMLElement;

        expect(heading).not.toBeNull();
        expect(heading.classList.contains('ps-7')).toBe(true);
        expect(heading.classList.contains('ps-8')).toBe(false);
      });

      it('does not apply ps-7 padding to heading element when isToggleable is false', () => {
        const options = createHeaderOptions({ text: 'Normal Heading', level: 2, isToggleable: false });
        const header = new Header(options);
        const element = header.render();

        expect(element.classList.contains('ps-7')).toBe(false);
      });

      it('applies ps-8 to the children container', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const wrapper = header.render();
        const childContainer = wrapper.querySelector('[data-blok-toggle-children]') as HTMLElement;

        expect(childContainer).not.toBeNull();
        expect(childContainer.classList.contains('ps-8')).toBe(true);
      });

      it('indents body placeholder by margin so its hover fill starts at the heading text (ms-6.5 + px-1.5 = 32px)', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const wrapper = header.render();
        const bodyPlaceholder = wrapper.querySelector('[data-blok-toggle-body-placeholder]') as HTMLElement;

        expect(bodyPlaceholder).not.toBeNull();
        expect(bodyPlaceholder.classList.contains('ms-6.5')).toBe(true);
        expect(bodyPlaceholder.classList.contains('px-1.5')).toBe(true);
        expect(bodyPlaceholder.classList.contains('ps-8')).toBe(false);
        expect(bodyPlaceholder.classList.contains('ms-5.5')).toBe(false);
        expect(bodyPlaceholder.classList.contains('can-hover:hover:bg-fill-row-hover-overlay')).toBe(true);
      });
    });

    describe('toggle arrow click', () => {
      /**
       * Creates a header with isToggleable and a mock API that returns child block holders.
       */
      const setupToggleHeaderWithChildren = (childCount = 2) => {
        const childHolders = Array.from({ length: childCount }, (_, i) => {
          const holder = document.createElement('div');
          holder.setAttribute('data-blok-element', '');
          holder.textContent = `Child ${i + 1}`;

          return holder;
        });

        const childBlocks = childHolders.map((holder, i) => ({
          id: `child-${i}`,
          holder,
        }));

        const mockAPI = createMockAPI();
        (mockAPI.blocks as unknown as Record<string, unknown>).getChildren = vi.fn().mockReturnValue(childBlocks);
        storeOpen(mockAPI);

        const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
          data: { text: 'Toggle Heading', level: 2, isToggleable: true },
          config: {},
          api: mockAPI,
          readOnly: false,
          block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
        };

        const header = new Header(options);

        return { header, mockAPI, childHolders };
      };

      it('collapses children when arrow is clicked (stored open), then re-expands on second click', () => {
        const { header, childHolders } = setupToggleHeaderWithChildren();
        const element = header.render();

        // Call rendered() to apply initial state
        header.rendered();

        // Verify children are visible initially (stored open)
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(false);
        }

        // Click arrow to collapse
        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`) as HTMLElement;
        arrow.click();

        // Children should now be hidden
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(true);
        }

        // Click arrow again to re-expand
        arrow.click();

        // Children should be visible again
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(false);
        }
      });

      it('collapses children on first click (stored open)', () => {
        const { header, childHolders } = setupToggleHeaderWithChildren();
        const element = header.render();
        header.rendered();

        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`) as HTMLElement;

        // First click: collapse (stored open)
        arrow.click();
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(true);
        }
      });

      it('rotates arrow SVG 90deg when expanded and resets when collapsed', () => {
        const { header } = setupToggleHeaderWithChildren();
        const element = header.render();
        header.rendered();

        const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`) as HTMLElement;
        const svg = arrow.querySelector('svg') as SVGElement;

        // Stored open - SVG rotated 90deg
        expect(svg.style.transform).toBe('rotate(90deg)');

        // Click to collapse
        arrow.click();
        expect(svg.style.transform).toBe('');

        // Click to expand again
        arrow.click();
        expect(svg.style.transform).toBe('rotate(90deg)');
      });

      it('shows children on rendered() when stored open', () => {
        const { header, childHolders } = setupToggleHeaderWithChildren();
        header.render();
        header.rendered();

        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(false);
        }
      });
    });

    describe('save()', () => {
      it('preserves isToggleable: true in saved data', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();
        const savedData = header.save(element);

        expect(savedData.isToggleable).toBe(true);
      });

      it('does not include isToggleable when it is false', () => {
        const options = createHeaderOptions({ text: 'Normal Heading', level: 2, isToggleable: false });
        const header = new Header(options);
        const element = header.render();
        const savedData = header.save(element);

        expect(savedData.isToggleable).toBeUndefined();
      });

      it('does not include isToggleable when it is undefined', () => {
        const options = createHeaderOptions({ text: 'Normal Heading', level: 2 });
        const header = new Header(options);
        const element = header.render();
        const savedData = header.save(element);

        expect(savedData.isToggleable).toBeUndefined();
      });

      it('does not include arrow HTML in saved text when isToggleable is true', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();
        const savedData = header.save(element);

        expect(savedData.text).not.toContain(TOGGLE_ATTR.toggleArrow);
        expect(savedData.text).toBe('Toggle Heading');
      });

      it('does not mutate the live DOM during save (uses clone to strip arrow)', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();

        const arrowBefore = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

        // Arrow should exist before save
        expect(arrowBefore).not.toBeNull();

        // Spy on the live element to ensure remove() is never called on the arrow
        const removeSpy = vi.spyOn(arrowBefore!, 'remove');

        header.save(element);

        // Arrow should still exist after save — never removed from live DOM
        expect(element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`)).toBe(arrowBefore);
        expect(removeSpy).not.toHaveBeenCalled();
      });
    });

    describe('data getter does not include arrow HTML', () => {
      it('returns text without arrow HTML when isToggleable is true', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        header.render();

        const { text } = header.data;

        expect(text).not.toContain(TOGGLE_ATTR.toggleArrow);
        expect(text).toBe('Toggle Heading');
      });

      it('re-adds arrow element after reading data getter', () => {
        const options = createHeaderOptions({ text: 'Toggle Heading', level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();

        // Arrow should exist before data access
        expect(element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`)).not.toBeNull();

        header.data;

        // Arrow should still exist after data access
        expect(element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`)).not.toBeNull();
      });
    });

    describe('normalizeData strips arrow HTML from corrupted data', () => {
      it('strips previously saved arrow HTML from text', () => {
        const corruptedText = `<div ${TOGGLE_ATTR.toggleArrow}="" role="button">arrow</div>Clean text`;
        const options = createHeaderOptions({ text: corruptedText, level: 2, isToggleable: true });
        const header = new Header(options);
        const element = header.render();
        const savedData = header.save(element);

        expect(savedData.text).not.toContain(TOGGLE_ATTR.toggleArrow);
        expect(savedData.text).toBe('Clean text');
      });
    });

    describe('expand() and collapse() public methods', () => {
      /**
       * Creates a toggle heading with child blocks for testing expand/collapse.
       */
      const setupToggleHeaderForExpandCollapse = (childCount = 2, storedOpen = false) => {
        const childHolders = Array.from({ length: childCount }, (_, i) => {
          const holder = document.createElement('div');
          holder.textContent = `Child ${i + 1}`;

          return holder;
        });

        const childBlocks = childHolders.map((holder, i) => ({
          id: `child-${i}`,
          holder,
        }));

        const mockAPI = createMockAPI();
        (mockAPI.blocks as unknown as Record<string, unknown>).getChildren = vi.fn().mockReturnValue(childBlocks);

        if (storedOpen) {
          storeOpen(mockAPI);
        }

        const options: BlockToolConstructorOptions<HeaderData, HeaderConfig> = {
          data: { text: 'Toggle Heading', level: 2, isToggleable: true },
          config: {},
          api: mockAPI,
          readOnly: false,
          block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
        };

        const header = new Header(options);

        return { header, childHolders };
      };

      it('expand() is a no-op if already expanded (stored open)', () => {
        const { header, childHolders } = setupToggleHeaderForExpandCollapse(2, true);
        const wrapper = header.render();
        const heading = wrapper.querySelector(`[${TOGGLE_ATTR.toggleOpen}]`);
        header.rendered();

        // Stored open
        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(false);
        }

        // Expand again - should remain expanded (no-op)
        header.expand();

        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(false);
        }
      });

      it('expand() is a no-op if already expanded', () => {
        const { header, childHolders } = setupToggleHeaderForExpandCollapse();
        const wrapper = header.render();
        const heading = wrapper.querySelector(`[${TOGGLE_ATTR.toggleOpen}]`);
        header.rendered();

        header.expand();
        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');

        // Expand again - should remain expanded
        header.expand();
        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(false);
        }
      });

      it('collapse() collapses an expanded toggle heading', () => {
        const { header, childHolders } = setupToggleHeaderForExpandCollapse();
        const wrapper = header.render();
        const heading = wrapper.querySelector(`[${TOGGLE_ATTR.toggleOpen}]`);
        header.rendered();

        // Expand first
        header.expand();
        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');

        // Collapse via public method
        header.collapse();

        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(true);
        }
      });

      it('collapse() collapses toggle heading from a stored open state', () => {
        const { header, childHolders } = setupToggleHeaderForExpandCollapse(2, true);
        const wrapper = header.render();
        const heading = wrapper.querySelector(`[${TOGGLE_ATTR.toggleOpen}]`);
        header.rendered();

        // Stored open
        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');

        // Collapse via public method
        header.collapse();
        expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
        for (const holder of childHolders) {
          expect(holder.classList.contains('hidden')).toBe(true);
        }
      });

      it('expand() is a no-op on a non-toggleable header', () => {
        const options = createHeaderOptions({ text: 'Normal Heading', level: 2 });
        const header = new Header(options);
        header.render();

        // Should not throw and should be a no-op
        expect(() => header.expand()).not.toThrow();
      });

      it('collapse() is a no-op on a non-toggleable header', () => {
        const options = createHeaderOptions({ text: 'Normal Heading', level: 2 });
        const header = new Header(options);
        header.render();

        // Should not throw and should be a no-op
        expect(() => header.collapse()).not.toThrow();
      });
    });

    describe('data setter preserves isToggleable', () => {
      it('preserves isToggleable when the level changes', () => {
        const options = createHeaderOptions({ text: 'Test', level: 2, isToggleable: true });
        const header = new Header(options);
        header.render();

        header.data = { ...header.data, level: 3 };

        const savedData = header.save(header.render());

        expect(savedData.level).toBe(3);
        expect(savedData.isToggleable).toBe(true);
      });
    });
  });

  describe('merge()', () => {
    it('does not inject arrow HTML from merged data text', () => {
      const options = createHeaderOptions({ text: 'Hello', level: 2, isToggleable: true });
      const header = new Header(options);
      header.render();

      // Simulate merging data that has corrupted arrow HTML
      const corruptedText = `<div ${TOGGLE_ATTR.toggleArrow}="" role="button">arrow</div> World`;
      header.merge({ text: corruptedText, level: 2 });

      const saved = header.save(header.render());

      expect(saved.text).not.toContain(TOGGLE_ATTR.toggleArrow);
      expect(saved.text).toContain('Hello');
      expect(saved.text).toContain('World');
    });

    it('appends text after existing content, not after arrow element', () => {
      const options = createHeaderOptions({ text: 'Hello', level: 2, isToggleable: true });
      const header = new Header(options);
      const wrapper = header.render();

      header.merge({ text: ' World', level: 2 });

      // Arrow is in the wrapper (sibling of heading), not inside the heading
      const heading = wrapper.querySelector('h2') as HTMLElement;
      expect(heading.innerHTML).toBe('Hello World');
    });
  });

  describe('static toolbox', () => {
    it('includes a toggle heading entry for every heading level (counts stay in sync)', () => {
      const toolbox = Header.toolbox;

      expect(Array.isArray(toolbox)).toBe(true);

      const entries = toolbox as Array<{ name: string; data: Record<string, unknown>; title: string }>;

      const headingEntries = entries.filter(e => /^header-\d$/.test(e.name));
      const toggleEntries = entries.filter(e => e.name.startsWith('toggle-header-'));

      // The whole point: there is exactly one toggle heading per plain heading.
      expect(toggleEntries).toHaveLength(headingEntries.length);
      expect(toggleEntries).toHaveLength(6);

      for (let level = 1; level <= 6; level++) {
        const entry = toggleEntries[level - 1];

        expect(entry.name).toBe(`toggle-header-${level}`);
        expect(entry.data).toEqual({ level, isToggleable: true });
      }
    });

    it('offers levels 5 and 6 only to a search', () => {
      const entries = [Header.toolbox].flat();

      expect(entries.filter((entry) => entry.searchOnly === true).map((entry) => entry.name))
        .toEqual(['header-5', 'header-6', 'toggle-header-5', 'toggle-header-6']);
    });

    it('includes search terms for toggle heading entries', () => {
      const toolbox = Header.toolbox;
      const entries = toolbox as Array<{ name: string; searchTerms?: string[] }>;
      const toggleEntry = entries.find(e => e.name === 'toggle-header-1');

      expect(toggleEntry?.searchTerms).toContain('toggle');
      expect(toggleEntry?.searchTerms).toContain('collapsible');
    });

    it('uses dedicated icon constants for toggle heading entries', () => {
      const toolbox = Header.toolbox;
      const entries = toolbox as Array<{ name: string; icon: string }>;

      const iconByLevel = [IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620];

      for (let level = 1; level <= 6; level++) {
        const entry = entries.find(e => e.name === `toggle-header-${level}`);

        expect(entry?.icon).toBe(iconByLevel[level - 1]);
      }
    });

    it('toggle heading icons do not contain scale transforms', () => {
      const toolbox = Header.toolbox;
      const entries = toolbox as Array<{ name: string; icon: string }>;
      const toggleEntries = entries.filter(e => e.name.startsWith('toggle-header-'));

      for (const entry of toggleEntries) {
        expect(entry.icon).not.toContain('scale(');
        expect(entry.icon).not.toContain('<g transform');
      }
    });
  });
});

describe('Header Tool - Toggle heading body placeholder click', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('clicking body placeholder inserts a child paragraph at the correct index', () => {
    const mockNewBlock = { id: 'new-child-block' };
    const mockSetToBlock = vi.fn();
    const mockInsertInsideParent = vi.fn().mockReturnValue(mockNewBlock);
    const mockAPI = (() => {
      const api: API = {
        styles: {
          block: 'blok-block',
          inlineToolbar: 'blok-inline-toolbar',
          inlineToolButton: 'blok-inline-tool-button',
          inlineToolButtonActive: 'blok-inline-tool-button--active',
          input: 'blok-input',
          loader: 'blok-loader',
          button: 'blok-button',
          settingsButton: 'blok-settings-button',
          settingsButtonActive: 'blok-settings-button--active',
        },
        i18n: { t: (key: string) => key, has: () => false },
        blocks: {
          getChildren: vi.fn().mockReturnValue([]),
          getBlockIndex: vi.fn().mockReturnValue(2),
          insertInsideParent: mockInsertInsideParent,
        },
        events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
        viewState: createMemoryViewState(),
      } as unknown as API;
      (api as unknown as Record<string, unknown>).caret = { setToBlock: mockSetToBlock };
      return api;
    })();

    const header = new Header({
      data: { text: 'My Toggle', level: 2, isToggleable: true },
      config: {},
      api: mockAPI,
      readOnly: false,
      block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
    });
    const wrapper = header.render();
    header.rendered();

    const bodyPlaceholder = wrapper.querySelector('[data-blok-toggle-body-placeholder]') as HTMLElement;

    expect(bodyPlaceholder).not.toBeNull();

    bodyPlaceholder.click();

    // insertInsideParent(parentId, insertIndex) — index is getBlockIndex(2) + 1 = 3
    expect(mockInsertInsideParent).toHaveBeenCalledWith('test-block-id', 3);
    expect(mockSetToBlock).toHaveBeenCalledWith('new-child-block', 'start');
  });

  it('clicking body placeholder hides the placeholder', () => {
    const mockNewBlock = { id: 'new-child-block' };
    const mockSetToBlock = vi.fn();
    const mockAPI = (() => {
      const api: API = {
        styles: {
          block: 'blok-block',
          inlineToolbar: 'blok-inline-toolbar',
          inlineToolButton: 'blok-inline-tool-button',
          inlineToolButtonActive: 'blok-inline-tool-button--active',
          input: 'blok-input',
          loader: 'blok-loader',
          button: 'blok-button',
          settingsButton: 'blok-settings-button',
          settingsButtonActive: 'blok-settings-button--active',
        },
        i18n: { t: (key: string) => key, has: () => false },
        blocks: {
          getChildren: vi.fn().mockReturnValue([]),
          getBlockIndex: vi.fn().mockReturnValue(0),
          insertInsideParent: vi.fn().mockReturnValue(mockNewBlock),
        },
        events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
        viewState: createMemoryViewState(),
      } as unknown as API;
      (api as unknown as Record<string, unknown>).caret = { setToBlock: mockSetToBlock };
      return api;
    })();

    const header = new Header({
      data: { text: 'My Toggle', level: 2, isToggleable: true },
      config: {},
      api: mockAPI,
      readOnly: false,
      block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
    });
    const wrapper = header.render();
    header.rendered();

    const bodyPlaceholder = wrapper.querySelector('[data-blok-toggle-body-placeholder]') as HTMLElement;

    expect(bodyPlaceholder).not.toBeNull();
    bodyPlaceholder.click();

    expect(bodyPlaceholder.classList.contains('hidden')).toBe(true);
  });

  it('does not insert a block in read-only mode', () => {
    const mockInsertInsideParent = vi.fn();
    const mockAPI: API = {
      styles: {
        block: 'blok-block',
        inlineToolbar: 'blok-inline-toolbar',
        inlineToolButton: 'blok-inline-tool-button',
        inlineToolButtonActive: 'blok-inline-tool-button--active',
        input: 'blok-input',
        loader: 'blok-loader',
        button: 'blok-button',
        settingsButton: 'blok-settings-button',
        settingsButtonActive: 'blok-settings-button--active',
      },
      i18n: { t: (key: string) => key, has: () => false },
      blocks: {
        getChildren: vi.fn().mockReturnValue([]),
        insertInsideParent: mockInsertInsideParent,
      },
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
      viewState: createMemoryViewState(),
    } as unknown as API;

    const header = new Header({
      data: { text: 'My Toggle', level: 2, isToggleable: true },
      config: {},
      api: mockAPI,
      readOnly: true,
      block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
    });
    const wrapper = header.render();
    header.rendered();

    const bodyPlaceholder = wrapper.querySelector('[data-blok-toggle-body-placeholder]') as HTMLElement;

    expect(bodyPlaceholder).not.toBeNull();
    bodyPlaceholder.click();

    expect(mockInsertInsideParent).not.toHaveBeenCalled();
  });

  it('does not insert a block when blockId is undefined', () => {
    const mockInsertInsideParent = vi.fn();
    const mockAPI: API = {
      styles: {
        block: 'blok-block',
        inlineToolbar: 'blok-inline-toolbar',
        inlineToolButton: 'blok-inline-tool-button',
        inlineToolButtonActive: 'blok-inline-tool-button--active',
        input: 'blok-input',
        loader: 'blok-loader',
        button: 'blok-button',
        settingsButton: 'blok-settings-button',
        settingsButtonActive: 'blok-settings-button--active',
      },
      i18n: { t: (key: string) => key, has: () => false },
      blocks: {
        getChildren: vi.fn().mockReturnValue([]),
        insertInsideParent: mockInsertInsideParent,
      },
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
      viewState: createMemoryViewState(),
    } as unknown as API;

    // No block id passed — use undefined cast to simulate missing block
    const header = new Header({
      data: { text: 'My Toggle', level: 2, isToggleable: true },
      config: {},
      api: mockAPI,
      readOnly: false,
      block: undefined as never,
    });
    const wrapper = header.render();
    header.rendered();

    const bodyPlaceholder = wrapper.querySelector('[data-blok-toggle-body-placeholder]') as HTMLElement;

    expect(bodyPlaceholder).not.toBeNull();
    bodyPlaceholder.click();

    expect(mockInsertInsideParent).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// BUG 1: Header has no setData() method — undo/redo on toggle headings
// triggers full DOM destruction instead of in-place update.
// ---------------------------------------------------------------------------
describe('Header Tool - setData() for undo/redo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createToggleHeader = (
    data: Partial<HeaderData> = {},
    overrides: { children?: Array<{ id: string; holder: HTMLElement }>; storedOpen?: boolean } = {}
  ): { header: Header; api: API; wrapper: HTMLElement } => {
    const children = overrides.children ?? [];
    const api: API = {
      styles: {
        block: 'blok-block',
        inlineToolbar: 'blok-inline-toolbar',
        inlineToolButton: 'blok-inline-tool-button',
        inlineToolButtonActive: 'blok-inline-tool-button--active',
        input: 'blok-input',
        loader: 'blok-loader',
        button: 'blok-button',
        settingsButton: 'blok-settings-button',
        settingsButtonActive: 'blok-settings-button--active',
      },
      i18n: { t: (key: string) => key, has: () => false },
      blocks: {
        getChildren: vi.fn().mockReturnValue(children),
      },
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
      viewState: createMemoryViewState(),
    } as unknown as API;

    if (overrides.storedOpen === true) {
      storeOpen(api);
    }

    const header = new Header({
      data: { text: 'Hello', level: 2, isToggleable: true, ...data },
      config: {},
      api,
      readOnly: false,
      block: { id: 'test-block-id', dispatchChange: vi.fn() } as never,
    });

    const wrapper = header.render();
    header.rendered();

    return { header, api, wrapper };
  };

  it('setData updates heading text content', () => {
    const { header, wrapper } = createToggleHeader({ text: 'Original' });

    const result = header.setData({ text: 'Updated', level: 2, isToggleable: true });

    const heading = wrapper.querySelector('h2') as HTMLElement;
    expect(heading.innerHTML).toBe('Updated');
    expect(result).toBe(true);
  });

  // Undo/redo replays data; it must not touch the personal open state.
  it('setData ignores isOpen=false on an open toggle heading', () => {
    const { header } = createToggleHeader({}, { storedOpen: true });

    header.setData({ text: 'Hello', level: 2, isToggleable: true, isOpen: false });

    expect(header.save(document.createElement('div'))).not.toHaveProperty('isOpen');
  });

  it('setData ignores isOpen=true on a collapsed toggle heading', () => {
    const { header, wrapper } = createToggleHeader();

    header.setData({ text: 'Hello', level: 2, isToggleable: true, isOpen: true });

    expect(wrapper.querySelector('h2')?.getAttribute('data-blok-toggle-open')).toBe('false');
    expect(header.save(document.createElement('div'))).not.toHaveProperty('isOpen');
  });

  it('setData keeps the data-blok-toggle-open attribute on the personal state', () => {
    const { header, wrapper } = createToggleHeader({}, { storedOpen: true });

    const heading = wrapper.querySelector('h2') as HTMLElement;
    expect(heading.getAttribute('data-blok-toggle-open')).toBe('true');

    header.setData({ text: 'Hello', level: 2, isToggleable: true, isOpen: false });

    expect(heading.getAttribute('data-blok-toggle-open')).toBe('true');
  });

  it('setData keeps arrow aria-expanded on the personal state', () => {
    const { header, wrapper } = createToggleHeader({}, { storedOpen: true });

    const arrow = wrapper.querySelector('[data-blok-toggle-arrow]') as HTMLElement;
    expect(arrow.getAttribute('aria-expanded')).toBe('true');

    header.setData({ text: 'Hello', level: 2, isToggleable: true, isOpen: false });

    expect(arrow.getAttribute('aria-expanded')).toBe('true');
  });

  it('setData returns true for successful in-place update', () => {
    const { header } = createToggleHeader();

    const result = header.setData({ text: 'New text', level: 2, isToggleable: true });

    expect(result).toBe(true);
  });
});

describe('Header Tool - setReadOnly', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('setReadOnly', () => {
    it('sets contentEditable to false when entering readonly', () => {
      const options = createHeaderOptions({ text: 'Hello', level: 2 });
      const header = new Header(options);
      const element = header.render();

      header.setReadOnly(true);

      const heading = element.querySelector('h2') ?? element;

      expect(heading.contentEditable).toBe('false');
    });

    it('sets contentEditable to true when exiting readonly', () => {
      const options = createHeaderOptions({ text: 'Hello', level: 2 });

      (options as { readOnly: boolean }).readOnly = true;

      const header = new Header(options);
      const element = header.render();

      header.setReadOnly(false);

      const heading = element.querySelector('h2') ?? element;

      expect(heading.contentEditable).toBe('true');
    });

    it('preserves DOM element reference across toggle', () => {
      const options = createHeaderOptions({ text: 'Hello', level: 2 });
      const header = new Header(options);
      const element = header.render();

      header.setReadOnly(true);
      header.setReadOnly(false);

      expect(header.render()).toBe(element);
    });
  });
});

// ---------------------------------------------------------------------------
// FIX D3-header: Turn-into / save round-trip must NOT strip inline formatting.
// Conversion re-sanitizes the source HTML with the TARGET tool's `text` config
// (block-mutation.ts). With text:{} the header stripped bold/italic/link/code/
// color marks on conversion. Spreading INLINE_TEXT_SANITIZE keeps them.
// ---------------------------------------------------------------------------
describe('Header Tool - sanitize preserves inline formatting (D3)', () => {
  it('preserves bold/italic/link/code and a colored mark through the text sanitize config', () => {
    const config = Header.sanitize.text as SanitizerConfig;
    const dirty =
      '<strong>b</strong><em>i</em><a href="https://x.test">l</a><code>c</code>' +
      '<mark style="color: red; position: fixed;">m</mark>';
    const result = clean(dirty, config);

    expect(result).toContain('<strong>b</strong>');
    expect(result).toContain('<em>i</em>');
    expect(result).toContain('href="https://x.test"');
    expect(result).toContain('<code>c</code>');
    expect(result).toContain('<mark');
    expect(result).toContain('color: red');
    // style-injection vector dropped
    expect(result).not.toContain('position: fixed');
  });

  it('still strips block-level junk and scripts from the text field', () => {
    const result = clean('<div>x</div><script>bad()</script>y', Header.sanitize.text as SanitizerConfig);

    expect(result).not.toContain('<div>');
    expect(result).not.toContain('<script>');
    expect(result).toContain('x');
    expect(result).toContain('y');
  });

  it('declares block color fields in sanitize so they round-trip', () => {
    expect(Header.sanitize.textColor).toBe(false);
    expect(Header.sanitize.backgroundColor).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// FIX D1-header: Notion-style block-level text/background color.
// ---------------------------------------------------------------------------
describe('Header Tool - block-level color (D1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies textColor as a CSS var on render', () => {
    const options = createHeaderOptions({ text: 'Hi', level: 2, textColor: 'red' });
    const header = new Header(options);
    const element = header.render();

    expect(element.style.color).toBe('var(--blok-red-text-soft)');
  });

  it('applies backgroundColor as a CSS var on render', () => {
    const options = createHeaderOptions({ text: 'Hi', level: 2, backgroundColor: 'blue' });
    const header = new Header(options);
    const element = header.render();

    expect(element.style.backgroundColor).toBe('var(--blok-blue-fill-soft)');
  });

  it('persists textColor and backgroundColor in save()', () => {
    const options = createHeaderOptions({ text: 'Hi', level: 2, textColor: 'red', backgroundColor: 'blue' });
    const header = new Header(options);
    const element = header.render();
    const saved = header.save(element);

    expect(saved.textColor).toBe('red');
    expect(saved.backgroundColor).toBe('blue');
  });

  it('does not include color fields in save() when absent', () => {
    const options = createHeaderOptions({ text: 'Hi', level: 2 });
    const header = new Header(options);
    const element = header.render();
    const saved = header.save(element);

    expect(saved.textColor).toBeUndefined();
    expect(saved.backgroundColor).toBeUndefined();
  });

  it('renderSettings includes a single Color submenu (no separate text/background)', () => {
    const options = createHeaderOptions({ text: 'Hi', level: 2 });
    const header = new Header(options);
    const settings = toMenuArray(header.renderSettings());

    expect(settings.find(s => s.name === 'block-color')).toBeDefined();
    expect(settings.find(s => s.name === 'block-text-color')).toBeUndefined();
    expect(settings.find(s => s.name === 'block-background-color')).toBeUndefined();
  });

  it('picking a swatch updates the element and persists in save()', () => {
    const dispatchChange = vi.fn();
    const options = createHeaderOptions({ text: 'Hi', level: 2 });

    options.block = { id: 'test-block-id', dispatchChange } as never;

    const header = new Header(options);
    const element = header.render();

    const settings = toMenuArray(header.renderSettings());
    const colorEntry = settings.find(s => s.name === 'block-color') as Record<string, unknown>;
    const items = (colorEntry.children as { items: Array<{ element: HTMLElement }> }).items;
    const redSwatch = items[0].element.querySelector('[data-blok-testid="block-color-swatch-textColor-red"]') as HTMLElement;

    redSwatch.click();

    expect(element.style.color).toBe('var(--blok-red-text-soft)');
    expect(header.save(element).textColor).toBe('red');
  });
});

describe('Header Tool - Notion-matching typography', () => {
  it('H1 uses text-3xl font size (30px) matching Notion heading 1', () => {
    const options = createHeaderOptions({ text: 'Test', level: 1 });
    const header = new Header(options);
    const element = header.render();

    expect(element.className).toContain('text-3xl');
  });

  it('H2 uses text-2xl font size (24px) matching Notion heading 2', () => {
    const options = createHeaderOptions({ text: 'Test', level: 2 });
    const header = new Header(options);
    const element = header.render();

    expect(element.className).toContain('text-2xl');
  });

  it('H3 uses text-xl font size (20px) matching Notion heading 3', () => {
    const options = createHeaderOptions({ text: 'Test', level: 3 });
    const header = new Header(options);
    const element = header.render();

    expect(element.className).toContain('text-xl');
  });

  it('H4 uses text-lg font size (18px) to maintain hierarchy below H3', () => {
    const options = createHeaderOptions({ text: 'Test', level: 4 });
    const header = new Header(options);
    const element = header.render();

    expect(element.className).toContain('text-lg');
  });

  // The holder carries the gap around a heading (block-gaps.css). A margin on the
  // heading itself would add to that gap.
  it.each([1, 2, 3, 4, 5, 6])('H%i has no vertical margin class', (level) => {
    const options = createHeaderOptions({ text: 'Test', level });
    const header = new Header(options);
    const element = header.render();
    const classes = element.className.split(/\s+/);

    expect(classes.filter((name) => /^-?m[tby]-/.test(name))).toStrictEqual([]);
    expect(classes).toContain('m-0');
  });

  it('H1 uses font-semibold (600) to match Notion heading font-weight: 600', () => {
    const options = createHeaderOptions({ text: 'Test', level: 1 });
    const header = new Header(options);
    const element = header.render();
    const classes = element.className.split(/\s+/);

    expect(classes).toContain('font-semibold');
    expect(classes).not.toContain('font-bold');
  });
});

describe('Toggle heading read-only title click', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.getSelection()?.removeAllRanges();
    document.body.innerHTML = '';
  });

  const renderHeading = (readOnly: boolean, data: Partial<HeaderData> = {}): { header: Header; heading: HTMLElement } => {
    const header = new Header({ ...createHeaderOptions({ text: 'Title', isToggleable: true, ...data }), readOnly });
    const element = header.render();
    const heading = element.querySelector<HTMLElement>('[data-blok-tool="header"]');

    if (heading === null) {
      throw new Error('No heading');
    }

    document.body.appendChild(element);

    return { header, heading };
  };

  it('opens and closes when the title is clicked in read-only mode', () => {
    const { heading } = renderHeading(true);

    heading.click();
    expect(heading.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');

    heading.click();
    expect(heading.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
  });

  it('shows a pointer over the title in read-only mode only', () => {
    expect(renderHeading(true).heading.classList.contains('cursor-pointer')).toBe(true);
    expect(renderHeading(false).heading.classList.contains('cursor-pointer')).toBe(false);
  });

  it('does not toggle on a title click while editable', () => {
    const { heading } = renderHeading(false);

    heading.click();

    expect(heading.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
  });

  it('does not toggle when a link in the title is clicked', () => {
    const { heading } = renderHeading(true, { text: 'See <a href="https://example.com">the page</a>' });
    const link = heading.querySelector('a');

    link?.addEventListener('click', (event) => event.preventDefault());
    link?.click();

    expect(link).not.toBeNull();
    expect(heading.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
  });

  it('does not toggle when the click ends a text selection', () => {
    const { heading } = renderHeading(true);
    const range = document.createRange();

    range.selectNodeContents(heading);
    window.getSelection()?.addRange(range);
    heading.click();

    expect(heading.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
  });

  it('a plain heading gets no pointer and does nothing on click in read-only mode', () => {
    const header = new Header({ ...createHeaderOptions({ text: 'Title' }), readOnly: true });
    const heading = header.render();

    heading.click();

    expect(heading.classList.contains('cursor-pointer')).toBe(false);
    expect(heading.hasAttribute(TOGGLE_ATTR.toggleOpen)).toBe(false);
  });

  it('a heading that becomes a toggle in read-only mode gets the pointer and toggles on click', () => {
    const header = new Header({ ...createHeaderOptions({ text: 'Title' }), readOnly: true });

    document.body.appendChild(header.render());
    header.data = { text: 'Title', level: 2, isToggleable: true };

    const heading = document.body.querySelector<HTMLElement>('[data-blok-tool="header"]');

    heading?.click();

    expect(heading?.classList.contains('cursor-pointer')).toBe(true);
    expect(heading?.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');
  });

  it('follows setReadOnly: the title toggles only while read-only', () => {
    const { header, heading } = renderHeading(false);

    header.setReadOnly(true);
    heading.click();

    expect(heading.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');
    expect(heading.classList.contains('cursor-pointer')).toBe(true);

    header.setReadOnly(false);
    heading.click();

    expect(heading.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');
    expect(heading.classList.contains('cursor-pointer')).toBe(false);
  });
});
