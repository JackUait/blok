import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ContrastAPI } from '../../../../../src/components/modules/api/contrast';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import type { ModuleConfig } from '../../../../../src/types-internal/module-config';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';

function createContrastAPI() {
  const contrastManager = {
    getMode: vi.fn().mockReturnValue('auto'),
    setMode: vi.fn(),
    getResolved: vi.fn().mockReturnValue('normal'),
  };

  const moduleConfig: ModuleConfig = {
    config: {},
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  };

  const api = new ContrastAPI(moduleConfig);

  api.state = {
    ContrastManager: contrastManager,
  } as unknown as BlokModules;

  return { api, contrastManager };
}

describe('ContrastAPI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should expose get() that delegates to ContrastManager.getMode()', () => {
    const { api, contrastManager } = createContrastAPI();
    const result = api.methods.get();
    expect(contrastManager.getMode).toHaveBeenCalled();
    expect(result).toBe('auto');
  });

  it('should expose set() that delegates to ContrastManager.setMode()', () => {
    const { api, contrastManager } = createContrastAPI();
    api.methods.set('high');
    expect(contrastManager.setMode).toHaveBeenCalledWith('high');
  });

  it('should expose getResolved() that delegates to ContrastManager.getResolved()', () => {
    const { api, contrastManager } = createContrastAPI();
    const result = api.methods.getResolved();
    expect(contrastManager.getResolved).toHaveBeenCalled();
    expect(result).toBe('normal');
  });
});
