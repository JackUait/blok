import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavigationMode } from '../../../../../../src/components/modules/blockEvents/composers/navigationMode';
import { markEscapeConsumed } from '../../../../../../src/components/utils/consumed-escape';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';

const createKeyboardEvent = (options: Partial<KeyboardEvent> = {}): KeyboardEvent => {
  return {
    keyCode: 0,
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    ...options,
  } as KeyboardEvent;
};

const createBlokModules = (overrides: Partial<BlokModules> = {}): BlokModules => {
  const defaults: Partial<BlokModules> = {
    BlockSelection: {
      navigationModeEnabled: false,
      anyBlockSelected: false,
      enableNavigationMode: vi.fn(),
      disableNavigationMode: vi.fn(),
      navigateNext: vi.fn(),
      navigatePrevious: vi.fn(),
      adoptSelectionIntoNavigationMode: vi.fn(() => false),
      selectedBlocks: [],
    } as unknown as BlokModules['BlockSelection'],
    BlockSettings: {
      opened: false,
    } as unknown as BlokModules['BlockSettings'],
    BlockManager: {
      currentBlock: undefined,
      getBlockById: vi.fn(() => undefined),
    } as unknown as BlokModules['BlockManager'],
    InlineToolbar: {
      opened: false,
    } as unknown as BlokModules['InlineToolbar'],
    Toolbar: {
      opened: false,
      close: vi.fn(),
      toolbox: {
        opened: false,
      },
    } as unknown as BlokModules['Toolbar'],
  };

  const mergedState: Partial<BlokModules> = { ...defaults };

  for (const [moduleName, moduleOverrides] of Object.entries(overrides) as Array<[keyof BlokModules, unknown]>) {
    const defaultModule = defaults[moduleName];

    if (
      defaultModule !== undefined &&
      defaultModule !== null &&
      typeof defaultModule === 'object' &&
      moduleOverrides !== null &&
      typeof moduleOverrides === 'object'
    ) {
      (mergedState as unknown as Record<keyof BlokModules, BlokModules[keyof BlokModules]>)[moduleName] = {
        ...(defaultModule as unknown as Record<string, unknown>),
        ...(moduleOverrides as Record<string, unknown>),
      } as unknown as BlokModules[typeof moduleName];
    } else if (moduleOverrides !== undefined) {
      (mergedState as Record<keyof BlokModules, BlokModules[keyof BlokModules]>)[moduleName] =
        moduleOverrides as BlokModules[typeof moduleName];
    }
  }

  return mergedState as BlokModules;
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('NavigationMode', () => {
  describe('handleEscape', () => {
    it('returns false when key is not Escape', () => {
      const blok = createBlokModules();
      const navigationMode = new NavigationMode(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const result = navigationMode.handleEscape(event);

      expect(result).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns false when BlockSettings is opened', () => {
      const blok = createBlokModules({
        BlockSettings: {
          opened: true,
        } as unknown as BlokModules['BlockSettings'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = createKeyboardEvent({ key: 'Escape' });

      const result = navigationMode.handleEscape(event);

      expect(result).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns false when InlineToolbar is opened', () => {
      const blok = createBlokModules({
        InlineToolbar: {
          opened: true,
        } as unknown as BlokModules['InlineToolbar'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = createKeyboardEvent({ key: 'Escape' });

      const result = navigationMode.handleEscape(event);

      expect(result).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns false when Toolbox is opened', () => {
      const blok = createBlokModules({
        Toolbar: {
          toolbox: {
            opened: true,
          },
        } as unknown as BlokModules['Toolbar'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = createKeyboardEvent({ key: 'Escape' });

      const result = navigationMode.handleEscape(event);

      expect(result).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns false when blocks are selected', () => {
      const blok = createBlokModules({
        BlockSelection: {
          anyBlockSelected: true,
        } as unknown as BlokModules['BlockSelection'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = createKeyboardEvent({ key: 'Escape' });

      const result = navigationMode.handleEscape(event);

      expect(result).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('enables navigation mode when conditions are met', () => {
      const close = vi.fn();
      const enableNavigationMode = vi.fn();
      const blok = createBlokModules({
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
        BlockSelection: {
          enableNavigationMode,
          anyBlockSelected: false,
        } as unknown as BlokModules['BlockSelection'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = createKeyboardEvent({ key: 'Escape' });

      const result = navigationMode.handleEscape(event);

      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
      expect(enableNavigationMode).toHaveBeenCalledTimes(1);
    });

    // RULES C6: a container may own the first Escape from a caret inside it (a table cell).
    it('lets an ancestor of the caret block claim the Escape', () => {
      const enableNavigationMode = vi.fn();
      const onNavigationEscape = vi.fn(() => true);
      const table = { id: 'tbl', parentId: null, onNavigationEscape };
      const line = { id: 'line', parentId: 'tbl', onNavigationEscape: vi.fn(() => false) };
      const blok = createBlokModules({
        BlockSelection: {
          enableNavigationMode,
          anyBlockSelected: false,
        } as unknown as BlokModules['BlockSelection'],
        BlockManager: {
          currentBlock: line,
          getBlockById: vi.fn((id: string) => (id === 'tbl' ? table : undefined)),
        } as unknown as BlokModules['BlockManager'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = createKeyboardEvent({ key: 'Escape' });

      const result = navigationMode.handleEscape(event);

      expect(enableNavigationMode).not.toHaveBeenCalled();
      expect(onNavigationEscape).toHaveBeenCalledWith(event);
      expect(line.onNavigationEscape).not.toHaveBeenCalled();
      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });

    it('selects the caret block when no ancestor claims the Escape', () => {
      const enableNavigationMode = vi.fn();
      const table = { id: 'tbl', parentId: null, onNavigationEscape: vi.fn(() => false) };
      const line = { id: 'line', parentId: 'tbl', onNavigationEscape: vi.fn(() => false) };
      const blok = createBlokModules({
        BlockSelection: {
          enableNavigationMode,
          anyBlockSelected: false,
        } as unknown as BlokModules['BlockSelection'],
        BlockManager: {
          currentBlock: line,
          getBlockById: vi.fn((id: string) => (id === 'tbl' ? table : undefined)),
        } as unknown as BlokModules['BlockManager'],
      });
      const navigationMode = new NavigationMode(blok);

      expect(navigationMode.handleEscape(createKeyboardEvent({ key: 'Escape' }))).toBe(true);
      expect(table.onNavigationEscape).toHaveBeenCalledTimes(1);
      expect(enableNavigationMode).toHaveBeenCalledTimes(1);
    });

    // A popover closed on this Escape already; one press peels one layer.
    it('does not enable navigation mode for an Escape a popover already consumed', () => {
      const enableNavigationMode = vi.fn();
      const blok = createBlokModules({
        BlockSelection: {
          enableNavigationMode,
          anyBlockSelected: false,
        } as unknown as BlokModules['BlockSelection'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

      markEscapeConsumed(event);
      const result = navigationMode.handleEscape(event);

      expect(enableNavigationMode).not.toHaveBeenCalled();
      expect(result).toBe(false);
    });

    // A third-party tool may preventDefault Escape; Blok still enters navigation mode, as before.
    it('enables navigation mode for an Escape a third party preventDefaulted', () => {
      const enableNavigationMode = vi.fn();
      const blok = createBlokModules({
        BlockSelection: {
          enableNavigationMode,
          anyBlockSelected: false,
        } as unknown as BlokModules['BlockSelection'],
      });
      const navigationMode = new NavigationMode(blok);
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

      event.preventDefault();
      const result = navigationMode.handleEscape(event);

      expect(enableNavigationMode).toHaveBeenCalledTimes(1);
      expect(result).toBe(true);
    });
  });

});
