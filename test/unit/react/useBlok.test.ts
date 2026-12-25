import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { UseBlokConfig } from '../../../packages/react/src/types';

/**
 * Mock shape matching the real Blok public API used by useBlok
 */
function createMockBlokInstance(): {
  isReady: Promise<void>;
  destroy: ReturnType<typeof vi.fn>;
  readOnly: { set: ReturnType<typeof vi.fn> };
  focus: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  theme: { set: ReturnType<typeof vi.fn> };
  width: { set: ReturnType<typeof vi.fn> };
  placeholder: { set: ReturnType<typeof vi.fn> };
} {
  return {
    isReady: Promise.resolve(),
    destroy: vi.fn(),
    readOnly: { set: vi.fn().mockResolvedValue(false) },
    focus: vi.fn().mockReturnValue(true),
    save: vi.fn().mockResolvedValue({ time: 0, blocks: [], version: '0' }),
    theme: { set: vi.fn() },
    width: { set: vi.fn() },
    placeholder: { set: vi.fn() },
  };
}

type MockBlokInstance = ReturnType<typeof createMockBlokInstance>;

let mockBlokInstances: MockBlokInstance[] = [];
const MockBlokConstructor = vi.fn();

/**
 * Per-test override for isReady. When set, the next Blok constructor
 * will use this promise instead of the default resolved one.
 */
let nextIsReadyOverride: Promise<void> | null = null;

/**
 * Per-test override for destroy. When set, the next Blok constructor
 * will use this function instead of the default vi.fn().
 */
let nextDestroyOverride: ReturnType<typeof vi.fn> | null = null;

vi.mock('../../../src/blok', () => {
  return {
    Blok: class MockBlok {
      public isReady: Promise<void>;
      public destroy: ReturnType<typeof vi.fn>;
      public readOnly: { set: ReturnType<typeof vi.fn> };
      public focus: ReturnType<typeof vi.fn>;
      public save: ReturnType<typeof vi.fn>;
      public theme: { set: ReturnType<typeof vi.fn> };
      public width: { set: ReturnType<typeof vi.fn> };
      public placeholder: { set: ReturnType<typeof vi.fn> };

      constructor(config?: unknown) {
        MockBlokConstructor(config);
        const instance = createMockBlokInstance();

        if (nextIsReadyOverride !== null) {
          instance.isReady = nextIsReadyOverride;
          nextIsReadyOverride = null;
        }
        if (nextDestroyOverride !== null) {
          instance.destroy = nextDestroyOverride;
          nextDestroyOverride = null;
        }

        this.isReady = instance.isReady;
        this.destroy = instance.destroy;
        this.readOnly = instance.readOnly;
        this.focus = instance.focus;
        this.save = instance.save;
        this.theme = instance.theme;
        this.width = instance.width;
        this.placeholder = instance.placeholder;
        mockBlokInstances.push(instance);
      }
    },
  };
});

vi.mock('../../../packages/react/src/holder-map', () => ({
  setHolder: vi.fn(),
  getHolder: vi.fn(),
  removeHolder: vi.fn(),
}));

import { useBlok } from '../../../packages/react/src/useBlok';
import { setHolder, removeHolder } from '../../../packages/react/src/holder-map';

/**
 * Helper: flush microtasks and advance fake timers to settle React state updates.
 */
async function flushAll(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('useBlok', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBlokInstances = [];
    nextIsReadyOverride = null;
    nextDestroyOverride = null;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should return null initially and then the editor after isReady', async () => {
    const config: UseBlokConfig = {};

    const { result } = renderHook(() => useBlok(config));

    // Initially null (before isReady resolves)
    expect(result.current).toBeNull();

    // Flush isReady promise and React state updates
    await flushAll();

    expect(result.current).not.toBeNull();
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);

    // Verify holder was a div element
    const passedConfig = MockBlokConstructor.mock.calls[0][0] as { holder: HTMLElement };

    expect(passedConfig.holder).toBeInstanceOf(HTMLDivElement);
  });

  it('should destroy editor on unmount after deferred timeout', async () => {
    const config: UseBlokConfig = {};

    const { result, unmount } = renderHook(() => useBlok(config));

    await flushAll();
    expect(result.current).not.toBeNull();

    const instance = mockBlokInstances[0];

    unmount();

    // destroy should NOT have been called yet (deferred via setTimeout(0))
    expect(instance.destroy).not.toHaveBeenCalled();

    // Advance timers to flush the deferred destroy
    act(() => {
      vi.runAllTimers();
    });

    // Verify the editor was cleaned up: destroy called, holder removed
    expect(instance.destroy).toHaveBeenCalledTimes(1);
    expect(removeHolder).toHaveBeenCalled();

    // No additional editor instances were created during cleanup
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('should short-circuit deferDestroy when editor is already null before timer fires', async () => {
    // J2: deferDestroy queues a setTimeout(0), but before the timer fires the
    // editor has already been cleaned up by another path (deps change).
    // The timer body must see state.editor === null and do nothing.
    //
    // Scenario:
    //   1. Render with dep1 → editor A created
    //   2. Change to dep2 → cleanup runs (deferDestroy queued for A) → new effect
    //      runs synchronously, cancels the timer, destroys A directly, creates B
    //   3. Run all timers → the deferred timer for A was already cancelled, so no
    //      extra destroy call on A
    const config: UseBlokConfig = {};

    const { result, rerender } = renderHook(
      ({ d }: { d: string[] }) => useBlok(config, d),
      { initialProps: { d: ['dep1'] } }
    );

    await flushAll();
    // First editor is active
    expect(mockBlokInstances).toHaveLength(1);
    const firstInstance = mockBlokInstances[0];

    // Change deps — synchronous cleanup queues deferDestroy; then the new effect
    // immediately cancels that timer, destroys A directly, and creates B.
    rerender({ d: ['dep2'] });
    await flushAll();

    // Second editor created; first was destroyed by the sync path (not the timer)
    expect(mockBlokInstances).toHaveLength(2);
    expect(firstInstance.destroy).toHaveBeenCalledTimes(1);

    // Run all remaining timers — the deferDestroy for A was cancelled, so no
    // additional destroy calls occur. The hook returns the second editor.
    act(() => {
      vi.runAllTimers();
    });

    // First editor was destroyed exactly once (by sync path, not by timer)
    expect(firstInstance.destroy).toHaveBeenCalledTimes(1);
    // Hook still returns the second (live) editor
    expect(result.current).toBeDefined();
  });

  it('should recreate editor when deps change', async () => {
    const config: UseBlokConfig = {};

    const { result, rerender } = renderHook(
      ({ d }: { d: string[] }) => useBlok(config, d),
      { initialProps: { d: ['dep1'] } }
    );

    await flushAll();

    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(result.current).not.toBeNull();
    const firstInstance = mockBlokInstances[0];

    // Change deps — triggers effect cleanup + re-run
    rerender({ d: ['dep2'] });

    // Flush the deferred destroy of the first instance and isReady of second
    await flushAll();

    // The deferred destroy timer should have fired, but since the new effect
    // also runs synchronously before the timer fires, the old one's destroy
    // gets deferred. Let's flush all timers:
    act(() => {
      vi.runAllTimers();
    });

    expect(firstInstance.destroy).toHaveBeenCalledTimes(1);

    // A second constructor call was made
    expect(MockBlokConstructor).toHaveBeenCalledTimes(2);
    expect(mockBlokInstances).toHaveLength(2);
  });

  it('should not recreate editor when callbacks change', async () => {
    let onReady = vi.fn();
    let onChange = vi.fn();

    const { result, rerender } = renderHook(
      ({ onReady: onReadyCb, onChange: onChangeCb }: { onReady: () => void; onChange: () => void }) =>
        useBlok({ onReady: onReadyCb, onChange: onChangeCb }),
      { initialProps: { onReady, onChange } }
    );

    await flushAll();
    expect(result.current).not.toBeNull();

    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);

    // Change callbacks
    onReady = vi.fn();
    onChange = vi.fn();
    rerender({ onReady, onChange });

    // Still only one Blok instance (deps didn't change — default [])
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('should sync readOnly prop changes', async () => {
    const { result, rerender } = renderHook(
      ({ readOnly }: { readOnly: boolean }) => useBlok({ readOnly }),
      { initialProps: { readOnly: false } }
    );

    await flushAll();
    expect(result.current).not.toBeNull();

    const instance = mockBlokInstances[0];

    // Initially set to false
    expect(instance.readOnly.set).toHaveBeenCalledWith(false);

    instance.readOnly.set.mockClear();

    // Change to true
    rerender({ readOnly: true });

    expect(instance.readOnly.set).toHaveBeenCalledWith(true);
  });

  it('should call focus when autofocus changes to true', async () => {
    const { result, rerender } = renderHook(
      ({ autofocus }: { autofocus: boolean }) => useBlok({ autofocus }),
      { initialProps: { autofocus: false } }
    );

    await flushAll();
    expect(result.current).not.toBeNull();

    const instance = mockBlokInstances[0];

    // Initially not focused (autofocus was false)
    expect(instance.focus).not.toHaveBeenCalled();

    // Change to true
    rerender({ autofocus: true });

    expect(instance.focus).toHaveBeenCalledTimes(1);

    // Verify the editor is still the same instance (focus didn't recreate)
    expect(result.current).not.toBeNull();
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('should return null on initial render before useEffect runs', () => {
    // useEffect doesn't run during SSR; hook returns null from useState initial value
    const config: UseBlokConfig = {};

    const { result } = renderHook(() => useBlok(config));

    // Before any effects run (or timers advance), the result is null
    expect(result.current).toBeNull();
  });

  it('should call setHolder when creating editor', async () => {
    const config: UseBlokConfig = {};

    const { result } = renderHook(() => useBlok(config));

    await flushAll();
    expect(result.current).not.toBeNull();

    expect(setHolder).toHaveBeenCalledTimes(1);
    const [editorArg, holderArg] = (setHolder as ReturnType<typeof vi.fn>).mock.calls[0];

    expect(editorArg).toBeDefined();
    expect(holderArg).toBeInstanceOf(HTMLDivElement);
  });

  it('should pass config options through to Blok constructor', async () => {
    const config: UseBlokConfig = {
      placeholder: 'Type here...',
      readOnly: true,
      autofocus: true,
    };

    const { result } = renderHook(() => useBlok(config));

    await flushAll();
    expect(result.current).not.toBeNull();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as Record<string, unknown>;

    expect(passedConfig.placeholder).toBe('Type here...');
    expect(passedConfig.readOnly).toBe(true);
    expect(passedConfig.autofocus).toBe(true);
    expect(passedConfig.holder).toBeInstanceOf(HTMLDivElement);
  });

  it('should use latest callback refs without recreating editor', async () => {
    const onReady1 = vi.fn();
    const onReady2 = vi.fn();

    const { result, rerender } = renderHook(
      ({ onReady }: { onReady: () => void }) => useBlok({ onReady }),
      { initialProps: { onReady: onReady1 } }
    );

    await flushAll();
    expect(result.current).not.toBeNull();

    // The onReady wrapper in the config should call the current ref
    const passedConfig = MockBlokConstructor.mock.calls[0][0] as { onReady: () => void };

    // Update to new callback
    rerender({ onReady: onReady2 });

    // Call the wrapper — should call onReady2 (latest), not onReady1
    passedConfig.onReady();

    expect(onReady1).not.toHaveBeenCalled();
    expect(onReady2).toHaveBeenCalledTimes(1);

    // Verify no editor recreation occurred — still same instance
    expect(result.current).not.toBeNull();
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('should clean up when isReady rejects', async () => {
    const rejectFn: { current: ((err: Error) => void) | null } = { current: null };

    nextIsReadyOverride = new Promise<void>((_resolve, reject) => {
      rejectFn.current = reject;
    });

    const config: UseBlokConfig = {};

    const { result } = renderHook(() => useBlok(config));

    // Editor not ready yet — still null
    expect(result.current).toBeNull();
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);

    const instance = mockBlokInstances[0];

    // Reject isReady
    await act(async () => {
      rejectFn.current?.(new Error('init failed'));
      await vi.advanceTimersByTimeAsync(0);
    });

    // Editor should remain null (never exposed to consumer)
    expect(result.current).toBeNull();

    // destroy() should have been called for cleanup
    expect(instance.destroy).toHaveBeenCalledTimes(1);
    expect(removeHolder).toHaveBeenCalled();
  });

  it('should clean up state when destroy() throws', async () => {
    nextDestroyOverride = vi.fn().mockImplementation(() => {
      throw new Error('destroy crashed');
    });

    const config: UseBlokConfig = {};

    const { result, unmount } = renderHook(() => useBlok(config));

    await flushAll();

    // Hook returns the editor instance before unmount
    expect(result.current).not.toBeNull();

    // Unmount — triggers deferred destroy; destroy() will throw,
    // but the hook should swallow the error and still clean up.
    // The key behavior: this act() block completes without throwing.
    unmount();

    act(() => {
      vi.runAllTimers();
    });

    // No additional editor instances were created during cleanup (no accidental recreation)
    expect(mockBlokInstances).toHaveLength(1);

    // removeHolder should still have been called despite the throw
    expect(removeHolder).toHaveBeenCalled();
  });

  it('should clean up state when destroy() throws during deps change', async () => {
    const destroyError = new Error('destroy crashed');

    nextDestroyOverride = vi.fn().mockImplementation(() => {
      throw destroyError;
    });

    const config: UseBlokConfig = {};

    const { result, rerender } = renderHook(
      ({ d }: { d: string[] }) => useBlok(config, d),
      { initialProps: { d: ['dep1'] } }
    );

    await flushAll();
    expect(result.current).not.toBeNull();

    const firstInstance = mockBlokInstances[0];

    // Change deps — triggers synchronous destroy of old editor + create new one
    rerender({ d: ['dep2'] });

    await flushAll();

    // First instance's destroy was called (and threw)
    expect(firstInstance.destroy).toHaveBeenCalledTimes(1);

    // A second editor was still created despite the throw
    expect(MockBlokConstructor).toHaveBeenCalledTimes(2);
    expect(mockBlokInstances).toHaveLength(2);
  });

  it('should use latest onChange callback ref without recreating editor', async () => {
    const onChange1 = vi.fn();
    const onChange2 = vi.fn();

    const { result, rerender } = renderHook(
      ({ onChange }: { onChange: () => void }) => useBlok({ onChange }),
      { initialProps: { onChange: onChange1 } }
    );

    await flushAll();
    expect(result.current).not.toBeNull();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as {
      onChange: (...args: unknown[]) => void;
    };

    // Update to new callback
    rerender({ onChange: onChange2 });

    // Call the wrapper — should call onChange2 (latest), not onChange1
    passedConfig.onChange();

    expect(onChange1).not.toHaveBeenCalled();
    expect(onChange2).toHaveBeenCalledTimes(1);

    // Verify no editor recreation occurred
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('should use latest onSave callback ref without recreating editor', async () => {
    const onSave1 = vi.fn();
    const onSave2 = vi.fn();

    const { rerender } = renderHook(
      ({ onSave }: { onSave: () => void }) => useBlok({ onSave }),
      { initialProps: { onSave: onSave1 } }
    );

    await flushAll();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as {
      onSave: (...args: unknown[]) => void;
    };

    expect(typeof passedConfig.onSave).toBe('function');

    // Update to new callback
    rerender({ onSave: onSave2 });

    // Call the wrapper — should call onSave2 (latest), not onSave1
    passedConfig.onSave({ blocks: [] });

    expect(onSave1).not.toHaveBeenCalled();
    expect(onSave2).toHaveBeenCalledTimes(1);

    // Verify no editor recreation occurred
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('should use latest onEnter callback ref without recreating editor', async () => {
    const onEnter1 = vi.fn(() => true);
    const onEnter2 = vi.fn(() => true);

    const { rerender } = renderHook(
      ({ onEnter }: { onEnter: () => boolean }) => useBlok({ onEnter }),
      { initialProps: { onEnter: onEnter1 } }
    );

    await flushAll();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as {
      onEnter: (...args: unknown[]) => unknown;
    };

    expect(typeof passedConfig.onEnter).toBe('function');

    // Update to new callback
    rerender({ onEnter: onEnter2 });

    // Call the wrapper — should call onEnter2 (latest), not onEnter1,
    // and forward its return value (the "handled" signal) to the core
    expect(passedConfig.onEnter()).toBe(true);

    expect(onEnter1).not.toHaveBeenCalled();
    expect(onEnter2).toHaveBeenCalledTimes(1);

    // Verify no editor recreation occurred
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('does not pass an onSave callback to the editor config when the prop is omitted', async () => {
    renderHook(() => useBlok({}));

    await flushAll();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as { onSave?: unknown };

    expect(passedConfig.onSave).toBeUndefined();
  });

  it('forwards the onError callback into the editor config', async () => {
    const onError = vi.fn();

    renderHook(() => useBlok({ onError }));

    await flushAll();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as {
      onError?: NonNullable<UseBlokConfig['onError']>;
    };

    const error = new Error('save failed');

    passedConfig.onError?.(error, { source: 'save' });

    expect(onError).toHaveBeenCalledWith(error, { source: 'save' });
  });

  it('calls an onError added after mount', async () => {
    const onError = vi.fn();
    const props: { onError?: NonNullable<UseBlokConfig['onError']> } = {};
    const { rerender } = renderHook((config: typeof props) => useBlok(config), { initialProps: props });

    await flushAll();
    rerender({ onError });

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as typeof props;
    const error = new Error('save failed');

    passedConfig.onError?.(error, { source: 'save' });

    expect(onError).toHaveBeenCalledWith(error, { source: 'save' });
  });

  it('should use latest onBeforeRender callback ref without recreating editor', async () => {
    type OnBeforeRender = NonNullable<UseBlokConfig['onBeforeRender']>;
    const onBeforeRender1: OnBeforeRender = vi.fn((blocks: Parameters<OnBeforeRender>[0]) => blocks);
    const onBeforeRender2: OnBeforeRender = vi.fn((blocks: Parameters<OnBeforeRender>[0]) => blocks);

    const { rerender } = renderHook(
      ({ onBeforeRender }: { onBeforeRender: OnBeforeRender }) => useBlok({ onBeforeRender }),
      { initialProps: { onBeforeRender: onBeforeRender1 } }
    );

    await flushAll();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as {
      onBeforeRender: OnBeforeRender;
    };

    expect(typeof passedConfig.onBeforeRender).toBe('function');

    rerender({ onBeforeRender: onBeforeRender2 });

    const blocks: Parameters<OnBeforeRender>[0] = [{ type: 'paragraph', data: {} }];
    const result = passedConfig.onBeforeRender(blocks);

    expect(onBeforeRender1).not.toHaveBeenCalled();
    expect(onBeforeRender2).toHaveBeenCalledWith(blocks);
    expect(result).toBe(blocks);

    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('should use latest onAfterRender callback ref without recreating editor', async () => {
    const onAfterRender1 = vi.fn();
    const onAfterRender2 = vi.fn();

    const { rerender } = renderHook(
      ({ onAfterRender }: { onAfterRender: () => void }) => useBlok({ onAfterRender }),
      { initialProps: { onAfterRender: onAfterRender1 } }
    );

    await flushAll();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as {
      onAfterRender: (...args: unknown[]) => void;
    };

    expect(typeof passedConfig.onAfterRender).toBe('function');

    rerender({ onAfterRender: onAfterRender2 });

    passedConfig.onAfterRender();

    expect(onAfterRender1).not.toHaveBeenCalled();
    expect(onAfterRender2).toHaveBeenCalledTimes(1);

    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
  });

  it('does not pass onBeforeRender / onAfterRender to the editor config when omitted', async () => {
    renderHook(() => useBlok({}));

    await flushAll();

    const passedConfig = MockBlokConstructor.mock.calls[0][0] as {
      onBeforeRender?: unknown;
      onAfterRender?: unknown;
    };

    expect(passedConfig.onBeforeRender).toBeUndefined();
    expect(passedConfig.onAfterRender).toBeUndefined();
  });

  it('should not expose a stale editor when isReady resolves after deps change', async () => {
    // First editor: isReady is deferred so we can control when it resolves
    const resolveFn: { current: (() => void) | null } = { current: null };

    nextIsReadyOverride = new Promise<void>((resolve) => {
      resolveFn.current = resolve;
    });

    const config: UseBlokConfig = {};

    const { result, rerender } = renderHook(
      ({ d }: { d: string[] }) => useBlok(config, d),
      { initialProps: { d: ['dep1'] } }
    );

    await flushAll();

    // Editor is still null — isReady hasn't resolved yet
    expect(result.current).toBeNull();
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);

    // Change deps — this destroys old editor and creates a new one
    rerender({ d: ['dep2'] });

    // Flush to let the new editor's isReady (immediate) resolve
    await flushAll();
    act(() => {
      vi.runAllTimers();
    });

    // Second editor should be ready
    expect(MockBlokConstructor).toHaveBeenCalledTimes(2);
    expect(result.current).not.toBeNull();

    const secondInstance = mockBlokInstances[1];

    // Now resolve the OLD editor's isReady — this should be guarded
    await act(async () => {
      resolveFn.current?.();
      await vi.advanceTimersByTimeAsync(0);
    });

    // The returned editor should still be the second instance, not the stale first
    // We check by verifying the current editor's destroy is the second instance's destroy
    expect(result.current).not.toBeNull();
    expect((result.current as unknown as MockBlokInstance).destroy).toBe(secondInstance.destroy);
  });

  it('should ignore stale isReady rejection when editor has already been replaced by deps change', async () => {
    // G2: isReady rejects for the FIRST editor AFTER deps changed and the second
    // editor is already active.  The rejection handler checks `state.editor === blok`;
    // since state.editor now points to the second instance, it must do nothing
    // (no destroy of second editor, no setEditor(null)).
    const rejectFn: { current: ((err: Error) => void) | null } = { current: null };

    nextIsReadyOverride = new Promise<void>((_resolve, reject) => {
      rejectFn.current = reject;
    });

    const config: UseBlokConfig = {};

    const { result, rerender } = renderHook(
      ({ d }: { d: string[] }) => useBlok(config, d),
      { initialProps: { d: ['dep1'] } }
    );

    // isReady for first editor is pending — still null
    expect(result.current).toBeNull();
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);

    // Change deps — destroys first editor (state.editor now points to second),
    // creates second editor whose isReady resolves immediately.
    rerender({ d: ['dep2'] });

    await flushAll();
    act(() => {
      vi.runAllTimers();
    });

    // Second editor is active
    expect(MockBlokConstructor).toHaveBeenCalledTimes(2);
    expect(result.current).not.toBeNull();

    const secondInstance = mockBlokInstances[1];

    // Now reject the FIRST editor's isReady — the guard (state.editor === blok)
    // must prevent any side-effects on the second editor.
    await act(async () => {
      rejectFn.current?.(new Error('first editor init failed'));
      await vi.advanceTimersByTimeAsync(0);
    });

    // Second editor is still active — rejection handler was a no-op
    expect(result.current).not.toBeNull();
    expect((result.current as unknown as MockBlokInstance).destroy).toBe(secondInstance.destroy);

    // Second editor's destroy was NOT called by the stale rejection handler
    expect(secondInstance.destroy).not.toHaveBeenCalled();
  });

  it('should swallow destroy() error and still clean up state when isReady rejects', async () => {
    // G1: isReady rejects AND destroy() also throws during the catch handler.
    // The hook must swallow both errors and still clean up state.
    const rejectFn: { current: ((err: Error) => void) | null } = { current: null };

    nextIsReadyOverride = new Promise<void>((_resolve, reject) => {
      rejectFn.current = reject;
    });

    nextDestroyOverride = vi.fn().mockImplementation(() => {
      throw new Error('destroy crashed too');
    });

    const config: UseBlokConfig = {};

    const { result } = renderHook(() => useBlok(config));

    expect(result.current).toBeNull();
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);

    const instance = mockBlokInstances[0];

    // Reject isReady — destroy() will also throw inside the catch handler.
    // The act() must complete without throwing (errors are swallowed).
    await act(async () => {
      rejectFn.current?.(new Error('init failed'));
      await vi.advanceTimersByTimeAsync(0);
    });

    // Editor should be null — state was cleaned up despite destroy throwing
    expect(result.current).toBeNull();

    // destroy() was attempted
    expect(instance.destroy).toHaveBeenCalledTimes(1);

    // removeHolder was still called (before the destroy attempt)
    expect(removeHolder).toHaveBeenCalled();
  });

  it('should not create an editor during server-side rendering (SSR guard)', () => {
    // The hook has `if (typeof window === 'undefined') { return; }` inside useEffect.
    //
    // NOTE: Setting globalThis.window = undefined while using renderHook is not feasible:
    // React DOM reads window.event during rendering, so it would crash before our guard.
    // useEffect also runs synchronously inside renderHook's act(), leaving no timing window
    // in which to patch window between React DOM init and our effect executing.
    //
    // Instead we test the observable SSR contract using react-dom/server renderToString:
    // in a real SSR environment, useEffect never runs at all.  Therefore no Blok
    // constructor is called and the hook returns its useState initial value (null).
    // This is the real-world scenario the guard protects against.

    // Suppress the React "not wrapped in act()" warning that renderToString triggers
    // when a state update occurs during SSR. This is expected behaviour in this test.
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    let capturedResult: ReturnType<typeof useBlok> | undefined;

    function TestComponent(): React.ReactElement {
      capturedResult = useBlok({});
      return React.createElement(React.Fragment, null);
    }

    // renderToString is a synchronous SSR pass — useEffect does NOT run
    renderToString(React.createElement(TestComponent));

    consoleErrorSpy.mockRestore();

    // No Blok constructor was called during SSR
    expect(MockBlokConstructor).not.toHaveBeenCalled();
    // The hook returned the useState initial value: null
    expect(capturedResult).toBeNull();
  });

  it('should reuse editor in React.StrictMode (actual wrapper)', async () => {
    const config: UseBlokConfig = {};

    const StrictWrapper = ({ children }: { children: React.ReactNode }): React.ReactElement => {
      return React.createElement(React.StrictMode, null, children);
    };

    const { result } = renderHook(() => useBlok(config), {
      wrapper: StrictWrapper,
    });

    await flushAll();

    // In StrictMode, effect runs → cleanup → effect re-runs.
    // The deferred destroy is cancelled on remount, so only 1 constructor call.
    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(mockBlokInstances).toHaveLength(1);
    expect(result.current).not.toBeNull();
  });

  it('does not expose the editor before isReady resolves, even through the StrictMode remount', async () => {
    // Regression test for the /demo page crash: StrictMode's synchronous
    // cleanup+remount cycle used to call setEditor(state.editor) directly in
    // the "reuse" branch, publishing the freshly-constructed (not yet
    // exportAPI'd) instance into React state before its isReady promise had a
    // chance to resolve. Consumers (e.g. the reactive readOnly effect) would
    // then call methods like `editor.readOnly.set(...)` on an instance whose
    // API surface hadn't been attached yet, throwing "Cannot read properties
    // of undefined". Real isReady resolution always requires at least one
    // microtask, so the editor must still be null synchronously right after
    // the StrictMode double-invoke, regardless of how many constructor calls
    // happened, until isReady is actually awaited.
    //
    // Note: @testing-library/react's `renderHook` does not reproduce
    // StrictMode's synchronous mount→cleanup→mount effect replay (verified
    // empirically — it stays at a single mount). A full `render()` of a real
    // component tree does trigger it, so this test uses `render()` directly.
    const config: UseBlokConfig = {};

    let resolveIsReady = (): void => {};
    nextIsReadyOverride = new Promise<void>((resolve) => {
      resolveIsReady = resolve;
    });

    let latestEditor: unknown = 'never-rendered';
    const Probe = (): null => {
      latestEditor = useBlok(config);

      return null;
    };

    render(React.createElement(React.StrictMode, null, React.createElement(Probe)));

    expect(MockBlokConstructor).toHaveBeenCalledTimes(1);
    expect(latestEditor).toBeNull();

    resolveIsReady();
    await flushAll();

    expect(latestEditor).not.toBeNull();
  });
});
