import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  EnvironmentInjector,
  ErrorHandler,
  inject,
  Injector,
  signal,
  type WritableSignal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { BLOK_BLOCK_CONTEXT, type AngularBlockRenderContext } from '../../../packages/angular/src/block-context';
import { createBlockPortalRegistry } from '../../../packages/angular/src/block-portal-registry';

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<span class="view">{{ ctx.data().count }}</span>`,
})
class CounterProbe {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ count: number }>;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<span>boom</span>`,
})
class ThrowingProbe {
  constructor() {
    throw new Error('render boom');
  }
}

const countOrThrow = (count: number): number => {
  if (count < 0) {
    throw new Error('bad count');
  }

  return count;
};

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<span class="view">{{ ctx.data().count }}</span>`,
})
class FragileConstructorProbe {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ count: number }>;

  constructor() {
    countOrThrow(this.ctx.data().count);
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<span class="view">{{ count() }}</span>`,
})
class FragileTemplateProbe {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ count: number }>;

  count(): number {
    return countOrThrow(this.ctx.data().count);
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  selector: 'app-fragile-child',
  standalone: true,
  template: '',
})
class FragileChildProbe {
  constructor() {
    countOrThrow((inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ count: number }>).data().count);
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [FragileChildProbe],
  template: `<span class="view">{{ ctx.data().count }}</span><app-fragile-child />`,
})
class FragileParentProbe {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ count: number }>;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [FragileChildProbe],
  template: `<span class="view">{{ ctx.data().count }}</span>@if (shown) {<app-fragile-child />}`,
})
class FragileBranchProbe {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ count: number }>;
  readonly shown = true;
}

const makeCtx = (
  count: WritableSignal<{ count: number }>
): AngularBlockRenderContext<{ count: number }> =>
  ({
    data: count,
    commit: vi.fn(),
    block: { id: 'b1' },
    readOnly: signal(false),
    mountChildren: vi.fn(),
  } as unknown as AngularBlockRenderContext<{ count: number }>);

describe('createBlockPortalRegistry', () => {
  let envInjector: EnvironmentInjector;
  let appRef: ApplicationRef;
  let errorHandler: ErrorHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({});
    envInjector = TestBed.inject(EnvironmentInjector);
    appRef = TestBed.inject(ApplicationRef);
    errorHandler = TestBed.inject(ErrorHandler);
  });

  afterEach(() => vi.restoreAllMocks());

  it('register mounts the component into the host element and renders initial data', () => {
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const host = document.createElement('div');
    const data = signal({ count: 7 });

    registry.register('b1', { hostEl: host, component: CounterProbe, context: makeCtx(data) });

    expect(host.querySelector('.view')?.textContent).toBe('7');
  });

  it('flush re-runs change detection to reflect new signal data in place', () => {
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const host = document.createElement('div');
    const data = signal({ count: 1 });

    registry.register('b1', { hostEl: host, component: CounterProbe, context: makeCtx(data) });
    data.set({ count: 2 });
    registry.flush('b1');

    expect(host.querySelector('.view')?.textContent).toBe('2');
  });

  it('unregister tears the component out of the host', () => {
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const host = document.createElement('div');

    registry.register('b1', { hostEl: host, component: CounterProbe, context: makeCtx(signal({ count: 1 })) });
    registry.unregister('b1');

    expect(host.querySelector('.view')).toBeNull();
  });

  /**
   * C2: core composes the REPLACEMENT block (which registers under the same id)
   * BEFORE it destroys the old one, so the superseded tool's
   * `removed()`/`destroy()` teardown arrives AFTER the new mount exists. An
   * unconditional teardown there destroys the LIVE componentRef and clears the
   * live host, leaving a permanently blank block.
   */
  it('a late teardown from a superseded owner cannot destroy a same-id re-mount', () => {
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const first = document.createElement('div');
    const second = document.createElement('div');

    registry.register('b1', { hostEl: first, component: CounterProbe, context: makeCtx(signal({ count: 1 })) });
    registry.register('b1', { hostEl: second, component: CounterProbe, context: makeCtx(signal({ count: 2 })) });
    // The superseded owner tears itself down, twice (removed() + destroy()).
    registry.unregister('b1', first);
    registry.unregister('b1', first);

    expect(second.querySelector('.view')?.textContent).toBe('2');
  });

  it('the live owner can still unregister itself', () => {
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const host = document.createElement('div');

    registry.register('b1', { hostEl: host, component: CounterProbe, context: makeCtx(signal({ count: 1 })) });
    registry.unregister('b1', host);

    expect(host.querySelector('.view')).toBeNull();
  });

  it('routes a throwing component render to the ErrorHandler instead of propagating', () => {
    const spy = vi.spyOn(errorHandler, 'handleError').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);

    expect(() =>
      registry.register('b1', {
        hostEl: document.createElement('div'),
        component: ThrowingProbe,
        context: makeCtx(signal({ count: 1 })),
      })
    ).not.toThrow();
    expect(spy).toHaveBeenCalled();
  });

  it.each([
    ['the constructor', FragileConstructorProbe],
    ['the template', FragileTemplateProbe],
    ['a child component', FragileParentProbe],
    ['a child component in an @if', FragileBranchProbe],
  ])('shows a block again once its data is fixed after %s threw', (_name, component) => {
    vi.spyOn(errorHandler, 'handleError').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const page = document.createElement('div');
    const host = document.createElement('div');
    const after = document.createElement('div');
    const data = signal({ count: -1 });

    page.append(host, after);
    registry.register('b1', { hostEl: host, component, context: makeCtx(data) });
    data.set({ count: 2 });
    registry.flush('b1');
    expect(Array.from(page.children)).toEqual([host, after]);
    expect(Array.from(host.querySelectorAll('.view'), (el) => el.textContent)).toEqual(['2']);

    data.set({ count: 3 });
    registry.flush('b1');
    expect(Array.from(host.querySelectorAll('.view'), (el) => el.textContent)).toEqual(['3']);
  });

  it('keeps a component whose first render failed on a binding', () => {
    vi.spyOn(errorHandler, 'handleError').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const host = document.createElement('div');
    const data = signal({ count: -1 });

    registry.register('b1', { hostEl: host, component: FragileTemplateProbe, context: makeCtx(data) });
    const view = host.querySelector('.view');

    data.set({ count: 2 });
    registry.flush('b1');

    expect(view).not.toBeNull();
    expect(host.querySelector('.view')).toBe(view);
  });

  it('keeps the mounted component when one later update throws', () => {
    vi.spyOn(errorHandler, 'handleError').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const host = document.createElement('div');
    const data = signal({ count: 1 });

    registry.register('b1', { hostEl: host, component: FragileTemplateProbe, context: makeCtx(data) });
    const view = host.querySelector('.view');

    data.set({ count: -1 });
    registry.flush('b1');
    data.set({ count: 2 });
    registry.flush('b1');

    expect(host.querySelector('.view')).toBe(view);
    expect(view?.textContent).toBe('2');
  });

  it('destroyAll unmounts every registered block', () => {
    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    const a = document.createElement('div');
    const b = document.createElement('div');

    registry.register('a', { hostEl: a, component: CounterProbe, context: makeCtx(signal({ count: 1 })) });
    registry.register('b', { hostEl: b, component: CounterProbe, context: makeCtx(signal({ count: 1 })) });
    registry.destroyAll();

    expect(a.querySelector('.view')).toBeNull();
    expect(b.querySelector('.view')).toBeNull();
  });

  it('unregister destroys the per-block element injector to prevent leaks', () => {
    const realCreate = Injector.create.bind(Injector);
    const destroySpies: Array<ReturnType<typeof vi.fn>> = [];

    vi.spyOn(Injector, 'create').mockImplementation((opts) => {
      const inj = realCreate(opts);
      // Capture the original destroy BEFORE replacing it, so the spy delegates
      // to the real implementation without causing infinite recursion.
      const originalDestroy = (inj as Injector & { destroy?: () => void }).destroy?.bind(inj);
      const spy = vi.fn(() => originalDestroy?.());
      (inj as unknown as { destroy: () => void }).destroy = spy;
      destroySpies.push(spy);
      return inj;
    });

    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    registry.register('b1', {
      hostEl: document.createElement('div'),
      component: CounterProbe,
      context: makeCtx(signal({ count: 1 })),
    });

    expect(destroySpies).toHaveLength(1);
    registry.unregister('b1');
    expect(destroySpies[0]).toHaveBeenCalledTimes(1);
  });

  it('destroyAll destroys the element injector for every registered block', () => {
    const realCreate = Injector.create.bind(Injector);
    const destroySpies: Array<ReturnType<typeof vi.fn>> = [];

    vi.spyOn(Injector, 'create').mockImplementation((opts) => {
      const inj = realCreate(opts);
      // Capture the original destroy BEFORE replacing it, so the spy delegates
      // to the real implementation without causing infinite recursion.
      const originalDestroy = (inj as Injector & { destroy?: () => void }).destroy?.bind(inj);
      const spy = vi.fn(() => originalDestroy?.());
      (inj as unknown as { destroy: () => void }).destroy = spy;
      destroySpies.push(spy);
      return inj;
    });

    const registry = createBlockPortalRegistry(envInjector, appRef, errorHandler);
    registry.register('a', {
      hostEl: document.createElement('div'),
      component: CounterProbe,
      context: makeCtx(signal({ count: 1 })),
    });
    registry.register('b', {
      hostEl: document.createElement('div'),
      component: CounterProbe,
      context: makeCtx(signal({ count: 2 })),
    });

    expect(destroySpies).toHaveLength(2);
    registry.destroyAll();
    expect(destroySpies[0]).toHaveBeenCalledTimes(1);
    expect(destroySpies[1]).toHaveBeenCalledTimes(1);
  });
});
