import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlockHoverController } from '../../../../../../src/components/modules/uiControllers/controllers/blockHover';
import { SelectionController } from '../../../../../../src/components/modules/uiControllers/controllers/selection';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import type { ModuleConfig } from '../../../../../../src/types-internal/module-config';

// A timer left running after disable fires on a destroyed editor, or after a test's page is gone.
describe('a disabled UI controller leaves no timer behind', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const options = { config: {}, eventsDispatcher: { emit: vi.fn() } } as unknown as ModuleConfig;

  it('SelectionController drops a queued selectionchange', () => {
    const controller = new SelectionController(options);

    controller.state = {} as BlokModules;
    controller.enable();
    document.dispatchEvent(new Event('selectionchange'));
    expect(vi.getTimerCount()).toBe(1);

    controller.disable();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('BlockHoverController drops a queued trailing mousemove', () => {
    const controller = new BlockHoverController(options);
    const toolbar = document.createElement('div');
    const icon = document.createElement('span');

    toolbar.setAttribute('data-blok-testid', 'toolbar');
    toolbar.appendChild(icon);
    document.body.appendChild(toolbar);
    controller.state = {} as BlokModules;
    controller.enable();
    icon.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    icon.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(vi.getTimerCount()).toBe(1);

    controller.disable();

    expect(vi.getTimerCount()).toBe(0);
  });
});
