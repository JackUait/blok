import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ContrastManager, resetActiveInstances } from '../../../../src/components/modules/contrastManager';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { BlokConfig } from '../../../../types';
import type { BlokEventMap } from '../../../../src/components/events';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';

/**
 * Stub for matchMedia — defaults to normal (matches = false).
 * Call `trigger(true)` to simulate OS switching to high.
 */
function createMatchMediaStub(initialHigh = false) {
  let listener: ((e: MediaQueryListEvent) => void) | null = null;
  let currentMatches = initialHigh;
  const mql = {
    get matches() { return currentMatches; },
    media: '(prefers-contrast: more)',
    addEventListener: vi.fn((_event: string, cb: (e: MediaQueryListEvent) => void) => {
      listener = cb;
    }),
    removeEventListener: vi.fn((_event: string, cb: (e: MediaQueryListEvent) => void) => {
      if (listener === cb) {
        listener = null;
      }
    }),
    // Not used but required by the type
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;

  return {
    mql,
    matchMedia: vi.fn().mockReturnValue(mql),
    trigger(high: boolean) {
      currentMatches = high;
      if (listener) {
        listener({ matches: high } as MediaQueryListEvent);
      }
    },
  };
}

function createContrastManager(
  config: Partial<BlokConfig> = {},
  initialHigh = false
): {
  manager: ContrastManager;
  stub: ReturnType<typeof createMatchMediaStub>;
} {
  const stub = createMatchMediaStub(initialHigh);

  vi.stubGlobal('matchMedia', stub.matchMedia);

  const eventsDispatcher = new EventsDispatcher<BlokEventMap>();
  const manager = new ContrastManager({
    config: config,
    eventsDispatcher,
  });

  // Wire state (simulate Core.configureModules) — ContrastManager has no module dependencies
  manager.state = {} as unknown as BlokModules;

  return { manager, stub };
}

describe('ContrastManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetActiveInstances();
    document.documentElement.removeAttribute('data-blok-contrast');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-blok-contrast');
  });

  describe('prepare()', () => {
    it('should default to auto mode when config.contrast is not set', () => {
      const { manager } = createContrastManager({});
      manager.prepare();
      expect(manager.getMode()).toBe('auto');
    });

    it('should remove data-blok-contrast attribute in auto mode', () => {
      document.documentElement.setAttribute('data-blok-contrast', 'high');
      const { manager } = createContrastManager({});
      manager.prepare();
      expect(document.documentElement.hasAttribute('data-blok-contrast')).toBe(false);
    });

    it('should set data-blok-contrast="normal" when config.contrast is normal', () => {
      const { manager } = createContrastManager({ contrast: 'normal' });
      manager.prepare();
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('normal');
    });

    it('should set data-blok-contrast="high" when config.contrast is high', () => {
      const { manager } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');
    });

    it('should set up matchMedia listener in auto mode', () => {
      const { manager, stub } = createContrastManager({});
      manager.prepare();
      expect(stub.mql.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });

    it('should resolve auto mode through the prefers-contrast: more query', () => {
      const { manager, stub } = createContrastManager({});
      manager.prepare();
      expect(stub.matchMedia).toHaveBeenCalledWith('(prefers-contrast: more)');
    });

    it('should leave data-blok-theme alone', () => {
      document.documentElement.setAttribute('data-blok-theme', 'dark');
      const { manager } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      manager.setMode('auto');
      manager.destroy();
      expect(document.documentElement.getAttribute('data-blok-theme')).toBe('dark');
      document.documentElement.removeAttribute('data-blok-theme');
    });

    it('should not set up matchMedia listener in explicit mode', () => {
      const { manager, stub } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      expect(stub.mql.addEventListener).not.toHaveBeenCalled();
    });

    it('should not fire onContrastChange on initialization', () => {
      const onContrastChange = vi.fn();
      const { manager } = createContrastManager({ onContrastChange });
      manager.prepare();
      expect(onContrastChange).not.toHaveBeenCalled();
    });

    it('should NOT remove attribute when another instance is already active', () => {
      const { manager: first } = createContrastManager({ contrast: 'high' });
      first.prepare();
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      const { manager: second } = createContrastManager({});
      second.prepare();
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      first.destroy();
      second.destroy();
    });

    it('should NOT override attribute when a second instance is prepared with a different explicit contrast', () => {
      const { manager: first } = createContrastManager({ contrast: 'high' });
      first.prepare();
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      const { manager: second } = createContrastManager({ contrast: 'normal' });
      second.prepare();
      // Second instance should NOT override the first instance's contrast
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      first.destroy();
      second.destroy();
    });
  });

  describe('getMode()', () => {
    it('should return the current mode', () => {
      const { manager } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      expect(manager.getMode()).toBe('high');
    });
  });

  describe('getResolved()', () => {
    it('should return "normal" in auto mode when OS prefers normal', () => {
      const { manager } = createContrastManager({}, false);
      manager.prepare();
      expect(manager.getResolved()).toBe('normal');
    });

    it('should return "high" in auto mode when OS prefers high', () => {
      const { manager } = createContrastManager({}, true);
      manager.prepare();
      expect(manager.getResolved()).toBe('high');
    });

    it('should return "high" when mode is explicitly high', () => {
      const { manager } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      expect(manager.getResolved()).toBe('high');
    });

    it('should return "normal" when mode is explicitly normal', () => {
      const { manager } = createContrastManager({ contrast: 'normal' });
      manager.prepare();
      expect(manager.getResolved()).toBe('normal');
    });
  });

  describe('setMode()', () => {
    it('should update the attribute when switching from auto to high', () => {
      const { manager } = createContrastManager({});
      manager.prepare();
      manager.setMode('high');
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');
    });

    it('should remove the attribute when switching to auto', () => {
      const { manager } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      manager.setMode('auto');
      expect(document.documentElement.hasAttribute('data-blok-contrast')).toBe(false);
    });

    it('should fire onContrastChange when resolved contrast changes', () => {
      const onContrastChange = vi.fn();
      const { manager } = createContrastManager({ onContrastChange }, false);
      manager.prepare();
      manager.setMode('high');
      expect(onContrastChange).toHaveBeenCalledWith('high');
    });

    it('should not fire onContrastChange when resolved contrast stays the same', () => {
      const onContrastChange = vi.fn();
      const { manager } = createContrastManager({ contrast: 'high', onContrastChange });
      manager.prepare();
      manager.setMode('high');
      expect(onContrastChange).not.toHaveBeenCalled();
    });

    it('should not fire onContrastChange when switching normal to auto with OS preferring normal', () => {
      const onContrastChange = vi.fn();
      const { manager } = createContrastManager({ contrast: 'normal', onContrastChange }, false);
      manager.prepare();
      manager.setMode('auto');
      expect(onContrastChange).not.toHaveBeenCalled();
    });

    it('should NOT remove attribute when switching to auto while another instance is active', () => {
      const { manager: first } = createContrastManager({ contrast: 'high' });
      first.prepare();

      const { manager: second } = createContrastManager({ contrast: 'normal' });
      second.prepare();

      second.setMode('auto');
      // First instance's 'high' was preserved (second.prepare() didn't override it)
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      first.destroy();
      second.destroy();
    });

    it('clears the page once no open editor has a mode of its own', () => {
      const { manager: first } = createContrastManager({ contrast: 'high' });
      const { manager: second } = createContrastManager({ contrast: 'high' });
      const { manager: third } = createContrastManager({});

      first.prepare();
      second.prepare();
      third.prepare();

      first.setMode('auto');
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      second.setMode('auto');
      expect(document.documentElement.hasAttribute('data-blok-contrast')).toBe(false);

      [first, second, third].forEach((manager) => manager.destroy());
    });

    it('gives the page back the mode another open editor asked for last', () => {
      const { manager: first } = createContrastManager({ contrast: 'high' });
      const { manager: nested } = createContrastManager({ contrast: 'normal' });
      const { manager: last } = createContrastManager({});

      first.prepare();
      nested.prepare();
      last.prepare();

      last.setMode('normal');
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('normal');

      last.setMode('auto');
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      first.destroy();
      nested.setMode('auto');
      expect(document.documentElement.hasAttribute('data-blok-contrast')).toBe(false);

      [nested, last].forEach((manager) => manager.destroy());
    });

    it('should add matchMedia listener when switching to auto', () => {
      const { manager, stub } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      manager.setMode('auto');
      expect(stub.mql.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });

    it('should remove matchMedia listener when switching away from auto', () => {
      const { manager, stub } = createContrastManager({});
      manager.prepare();
      manager.setMode('high');
      expect(stub.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });
  });

  describe('matchMedia listener in auto mode', () => {
    it('should fire onContrastChange when OS preference changes', () => {
      const onContrastChange = vi.fn();
      const { manager, stub } = createContrastManager({ onContrastChange }, false);
      manager.prepare();
      stub.trigger(true);
      expect(onContrastChange).toHaveBeenCalledWith('high');
    });

    it('should update getResolved() when OS preference changes', () => {
      const { manager, stub } = createContrastManager({}, false);
      manager.prepare();
      expect(manager.getResolved()).toBe('normal');
      stub.trigger(true);
      expect(manager.getResolved()).toBe('high');
    });
  });

  describe('destroy()', () => {
    it('should remove matchMedia listener', () => {
      const { manager, stub } = createContrastManager({});
      manager.prepare();
      manager.destroy();
      expect(stub.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });

    it('should remove data-blok-contrast attribute when last instance is destroyed', () => {
      const { manager } = createContrastManager({ contrast: 'high' });
      manager.prepare();
      manager.destroy();
      expect(document.documentElement.hasAttribute('data-blok-contrast')).toBe(false);
    });

    it('should NOT remove attribute when other instances are still active', () => {
      const { manager: managerA } = createContrastManager({ contrast: 'high' });
      managerA.prepare();
      const { manager: managerB } = createContrastManager({ contrast: 'high' });
      managerB.prepare();

      managerA.destroy();
      // managerB is still active — attribute should remain
      expect(document.documentElement.getAttribute('data-blok-contrast')).toBe('high');

      managerB.destroy();
      // Both destroyed — attribute should be removed
      expect(document.documentElement.hasAttribute('data-blok-contrast')).toBe(false);
    });
  });

  it('keeps one OS listener when set to auto before prepare, and none after destroy', () => {
    const { manager, stub } = createContrastManager();

    manager.setMode('auto');
    manager.prepare();
    manager.setMode('auto');
    manager.destroy();

    const added = vi.mocked(stub.mql.addEventListener).mock.calls.length;
    const removed = vi.mocked(stub.mql.removeEventListener).mock.calls.length;

    expect(added - removed).toBe(0);
  });
});
