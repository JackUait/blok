import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';


import { SelectionManager } from '../../../../src/components/block/selection-manager';
import { StyleManager } from '../../../../src/components/block/style-manager';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../src/components/events';
import { DATA_ATTR } from '../../../../src/components/constants';
import { SelectionUtils } from '../../../../src/components/selection';
import { FakeCursorAboutToBeToggled, FakeCursorHaveBeenSet } from '../../../../src/components/events';

// Mock SelectionUtils
vi.mock('../../../../src/components/selection', () => ({
  SelectionUtils: {
    isRangeInsideContainer: vi.fn(() => false),
    isFakeCursorInsideContainer: vi.fn(() => false),
    addFakeCursor: vi.fn(),
    removeFakeCursor: vi.fn(),
  },
}));

describe('SelectionManager', () => {
  let holder: HTMLDivElement;
  let contentElement: HTMLDivElement;
  let styleManager: StyleManager;
  let eventBus: EventsDispatcher<BlokEventMap>;
  let selectionManager: SelectionManager;

  beforeEach(() => {
    holder = document.createElement('div');
    contentElement = document.createElement('div');
    holder.appendChild(contentElement);
    styleManager = new StyleManager(holder, contentElement);
    eventBus = new EventsDispatcher<BlokEventMap>();
    selectionManager = new SelectionManager(
      holder,
      () => contentElement,
      () => styleManager.stretched,
      eventBus,
      styleManager
    );
  });

  afterEach(() => {
    holder.remove();
    vi.clearAllMocks();
  });

  describe('Constructor', () => {
    it('creates instance with required dependencies', () => {
      expect(selectionManager).toBeInstanceOf(SelectionManager);
    });
  });

  describe('selected getter', () => {
    it('returns false when selected attribute is not set', () => {
      expect(selectionManager.selected).toBe(false);
    });

    it('returns true once selected, without reading the DOM', () => {
      selectionManager.selected = true;
      const read = vi.spyOn(holder, 'getAttribute');

      expect(selectionManager.selected).toBe(true);
      expect(read).not.toHaveBeenCalled();
    });
  });

  describe('plate fade-out', () => {
    const LEAVING = 'data-blok-plate-leaving';
    const motion = (reduce: boolean): void => {
      vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: reduce && query.includes('reduce'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    };

    beforeEach(() => {
      vi.useFakeTimers();
      motion(false);
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('keeps a just-deselected block marked for 200ms while its plate fades out', () => {
      selectionManager.selected = true;
      selectionManager.selected = false;

      expect(holder.hasAttribute(LEAVING)).toBe(true);
      vi.advanceTimersByTime(199);
      expect(holder.hasAttribute(LEAVING)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(holder.hasAttribute(LEAVING)).toBe(false);
    });

    it('drops the mark at once when the block is selected again', () => {
      selectionManager.selected = true;
      selectionManager.selected = false;
      selectionManager.selected = true;

      expect(holder.hasAttribute(LEAVING)).toBe(false);
      vi.advanceTimersByTime(300);
      expect(holder.getAttribute(DATA_ATTR.selected)).toBe('true');
      expect(holder.hasAttribute(LEAVING)).toBe(false);
    });

    it('marks the content element "in" while selected and "out" while fading, then clears it', () => {
      selectionManager.selected = true;
      expect(contentElement.getAttribute('data-blok-plate')).toBe('in');

      selectionManager.selected = false;
      expect(contentElement.getAttribute('data-blok-plate')).toBe('out');

      vi.advanceTimersByTime(200);
      expect(contentElement.hasAttribute('data-blok-plate')).toBe(false);
    });

    it('lets a fade finish when the block is cleared again mid-fade', () => {
      selectionManager.selected = true;
      selectionManager.selected = false;
      vi.advanceTimersByTime(100);
      selectionManager.selected = false;

      expect(contentElement.getAttribute('data-blok-plate')).toBe('out');
      expect(holder.hasAttribute(LEAVING)).toBe(true);
      vi.advanceTimersByTime(100);
      expect(contentElement.hasAttribute('data-blok-plate')).toBe(false);
      expect(holder.hasAttribute(LEAVING)).toBe(false);
    });

    it('ends the fade of blocks deselected together in one task, so their watcher works once', async () => {
      const list = document.createElement('div');
      const blocks = Array.from({ length: 30 }, () => {
        const own = document.createElement('div');
        const content = document.createElement('div');

        own.appendChild(content);
        list.appendChild(own);

        return new SelectionManager(own, () => content, () => false, null, new StyleManager(own, content));
      });

      blocks.forEach((block) => Object.assign(block, { selected: true }));
      blocks.forEach((block) => Object.assign(block, { selected: false }));
      blocks[3].selected = true;
      await Promise.resolve();

      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(199);
      expect(list.querySelectorAll(`[${LEAVING}]`)).toHaveLength(29);
      vi.advanceTimersByTime(1);
      expect(list.querySelectorAll(`[${LEAVING}]`)).toHaveLength(0);
      expect(blocks[3].selected).toBe(true);
      expect(list.children[3].firstElementChild?.getAttribute('data-blok-plate')).toBe('in');
    });

    it('does not mark a block that was never selected', () => {
      selectionManager.selected = false;

      expect(holder.hasAttribute(LEAVING)).toBe(false);
    });

    it('does not mark anything under reduced motion', () => {
      motion(true);
      selectionManager.selected = true;
      selectionManager.selected = false;

      expect(holder.hasAttribute(LEAVING)).toBe(false);
      expect(contentElement.hasAttribute('data-blok-plate')).toBe(false);
    });
  });

  describe('selected setter', () => {
    it('sets data-blok-selected attribute when state is true', () => {
      selectionManager.selected = true;

      expect(holder.getAttribute(DATA_ATTR.selected)).toBe('true');
    });

    it('removes data-blok-selected attribute when state is false', () => {
      holder.setAttribute(DATA_ATTR.selected, 'true');
      selectionManager.selected = false;

      expect(holder.getAttribute(DATA_ATTR.selected)).toBeNull();
    });

    it('updates content element via StyleManager', () => {
      selectionManager.selected = true;

      expect(contentElement.className).toBe(styleManager.getContentClasses(true, false));
    });

    it('handles null content element gracefully', () => {
      const manager = new SelectionManager(
        holder,
        () => null,
        () => false,
        eventBus,
        styleManager
      );

      expect(() => manager.selected = true).not.toThrow();
    });
  });

  describe('Fake cursor interaction', () => {
    it('does not trigger fake cursor when range is not inside container', () => {
      const emitSpy = vi.spyOn(eventBus, 'emit');
      vi.mocked(SelectionUtils.isRangeInsideContainer).mockReturnValue(false);

      selectionManager.selected = true;

      expect(emitSpy).not.toHaveBeenCalled();
      expect(SelectionUtils.addFakeCursor).not.toHaveBeenCalled();
    });

    it('triggers fake cursor add when range is inside container', () => {
      const emitSpy = vi.spyOn(eventBus, 'emit');
      vi.mocked(SelectionUtils.isRangeInsideContainer).mockReturnValue(true);

      selectionManager.selected = true;

      // Verify actual observable behavior: DOM state change
      expect(selectionManager.selected).toBe(true);
      expect(holder.getAttribute(DATA_ATTR.selected)).toBe('true');

      // Verify content styling was updated via StyleManager
      expect(contentElement.className).toBe(styleManager.getContentClasses(true, false));

      // Verify specific events with correct payloads
      expect(emitSpy).toHaveBeenCalledWith(FakeCursorAboutToBeToggled, { state: true });
      expect(emitSpy).toHaveBeenCalledWith(FakeCursorHaveBeenSet, { state: true });
    });

    it('triggers fake cursor remove when fake cursor is inside', () => {
      const emitSpy = vi.spyOn(eventBus, 'emit');
      vi.mocked(SelectionUtils.isFakeCursorInsideContainer).mockReturnValue(true);

      selectionManager.selected = false;

      expect(emitSpy).toHaveBeenCalled();
      expect(SelectionUtils.removeFakeCursor).toHaveBeenCalledWith(holder);
    });

    it('emits mutex events around fake cursor operations', () => {
      const emitSpy = vi.spyOn(eventBus, 'emit');
      vi.mocked(SelectionUtils.isRangeInsideContainer).mockReturnValue(true);

      selectionManager.selected = true;

      // Check that emit was called with the mutex event
      const calls = emitSpy.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
    });
  });

  describe('Stretched state integration', () => {
    it('uses stretched state from StyleManager', () => {
      styleManager.setStretchState(true, false);
      selectionManager.selected = true;

      // Should update content state with current stretched state
      // Selection takes precedence over stretched
      expect(contentElement.className).toBe(styleManager.getContentClasses(true, true));
    });
  });
});
