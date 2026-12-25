/**
 * Reactive callback PRESENCE (Angular adapter).
 *
 * The component wires the core callbacks opt-in (an observed output, a
 * registered forms hook, a provided transform) and `buildConfig()` is read once,
 * at construction. Since callback presence IS the semantics in core — an
 * `onSubmit` turns Enter from "split the block" into "serialize and submit", an
 * `onSave` arms the change-observation pipeline — a `[config]` swap or a
 * `*ngIf`-gated output that appears after mount could only take effect by
 * recreating the editor.
 *
 * These tests pin the runtime path: presence flips go through
 * `editor.handlers.set(...)` on the SAME instance, in both directions.
 */
import { ChangeDetectionStrategy, Component, ViewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { config as rxjsConfig } from 'rxjs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { LiveHandlers, OutputData } from '@/types';

vi.mock('@bloklabs/core', async () => ({ Blok: (await import('./_mock-blok')).MockBlok }));

import { blokRegistry } from './_mock-blok';
import { BlokContentDirective } from '../../../packages/angular/src/blok-content.directive';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import type { BlokAngularConfig, SavedWithKey } from '../../../packages/angular/src/types';

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  // onEnter/onSubmit are routed through the `config` escape hatch (no dedicated
  // @Input), matching how onEnter is exposed on this adapter.
  template: `<blok-editor [config]="config"></blok-editor>`,
})
class ConfigHost {
  submitted: unknown[] = [];
  submit = (data: unknown): void => {
    this.submitted.push(data);
  };

  config: Record<string, unknown> = {};
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [config]="config" (save)="calls.push('save')"></blok-editor>`,
})
class SaveHost {
  calls: string[] = [];
  config = { onSave: (): void => void this.calls.push('onSave') };
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [config]="config" (saveWithKey)="calls.push('saveWithKey')"></blok-editor>`,
})
class SaveWithKeyHost extends SaveHost {}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `<div blokContent [config]="config" [recreateKey]="'doc-1'"></div>`,
})
class DirectiveHost {
  @ViewChild(BlokContentDirective) content: BlokContentDirective | undefined;
  config: Partial<BlokAngularConfig> = {};
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `<div blokContent [config]="config" (saveWithKey)="calls.push('saveWithKey')"></div>`,
})
class DirectiveSaveHost extends SaveHost {}

async function mountReady<T>(type: { new (): T }): Promise<ComponentFixture<T>> {
  const fixture = TestBed.createComponent(type);

  fixture.detectChanges();
  await fixture.whenStable();
  blokRegistry.last.resolveReady();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();

  return fixture;
}

const saveError = new Error('save failed');

/** Merge of every `handlers.set` payload pushed so far (last write wins). */
function appliedHandlers(): LiveHandlers {
  return blokRegistry.last.handlers.set.mock.calls.reduce<LiveHandlers>(
    (merged, [payload]) => ({ ...merged, ...(payload as LiveHandlers) }),
    {}
  );
}

describe('BlokEditorComponent reactive handler presence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    blokRegistry.reset();
  });

  afterEach(() => {
    rxjsConfig.onUnhandledError = null;
    vi.restoreAllMocks();
  });

  it('arms onSubmit on the SAME instance when the config gains it', async () => {
    const fixture = await mountReady(ConfigHost);

    expect(blokRegistry.instances).toHaveLength(1);
    expect(blokRegistry.last.config.onSubmit).toBeUndefined();

    fixture.componentInstance.config = { onSubmit: fixture.componentInstance.submit };
    fixture.detectChanges();
    await fixture.whenStable();

    expect(blokRegistry.instances).toHaveLength(1);

    const applied = appliedHandlers();

    expect(typeof applied.onSubmit).toBe('function');

    const data = { blocks: [] } as OutputData;

    applied.onSubmit?.(data, {} as never);
    expect(fixture.componentInstance.submitted).toEqual([data]);
  });

  it('clears onSubmit on the SAME instance when the config drops it', async () => {
    const fixture = TestBed.createComponent(ConfigHost);

    fixture.componentInstance.config = { onSubmit: fixture.componentInstance.submit };
    fixture.detectChanges();
    await fixture.whenStable();
    blokRegistry.last.resolveReady();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(typeof blokRegistry.last.config.onSubmit).toBe('function');

    fixture.componentInstance.config = {};
    fixture.detectChanges();
    await fixture.whenStable();

    expect(blokRegistry.instances).toHaveLength(1);
    expect(appliedHandlers()).toHaveProperty('onSubmit', undefined);
  });

  it('arms onSave when only (saveWithKey) is observed after mount, and clears it again', async () => {
    const fixture = TestBed.createComponent(BlokEditorComponent);
    const settle = async (): Promise<void> => {
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      await fixture.whenStable();
    };

    fixture.componentRef.setInput('recreateKey', 'doc-1');
    await settle();
    blokRegistry.last.resolveReady();
    await settle();
    expect(blokRegistry.last.config.onSave).toBeUndefined();

    const saved: SavedWithKey[] = [];
    const subscription = fixture.componentInstance.saveWithKey.subscribe((value) => saved.push(value));
    const data: OutputData = { blocks: [] };

    fixture.componentInstance.ngDoCheck();
    appliedHandlers().onSave?.(data, {} as never);
    expect(saved).toEqual([{ data, recreateKey: 'doc-1' }]);

    subscription.unsubscribe();
    fixture.componentInstance.ngDoCheck();
    expect(appliedHandlers()).toHaveProperty('onSave', undefined);
  });

  it.each([
    ['(save)', SaveHost, ['save']],
    ['(saveWithKey)', SaveWithKeyHost, ['saveWithKey']],
  ])('%s takes the place of onSave in [config]', async (_name, type, expected) => {
    const fixture = await mountReady<SaveHost>(type);

    (blokRegistry.last.config as LiveHandlers).onSave?.({ blocks: [] }, {} as never);

    expect(fixture.componentInstance.calls).toEqual(expected);
  });

  it('a throwing (save) listener does not cost (saveWithKey) the last save after unmount', async () => {
    const reported = vi.fn();
    const saved: SavedWithKey[] = [];
    const data: OutputData = { blocks: [] };
    const fixture = TestBed.createComponent(BlokEditorComponent);

    rxjsConfig.onUnhandledError = reported;
    fixture.componentRef.setInput('recreateKey', 'doc-1');
    fixture.componentInstance.save.subscribe(() => {
      throw saveError;
    });
    fixture.componentInstance.saveWithKey.subscribe((value) => saved.push(value));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.destroy();
    (blokRegistry.last.config as LiveHandlers).onSave?.(data, {} as never);

    expect(saved).toEqual([{ data, recreateKey: 'doc-1' }]);
    await vi.waitFor(() => expect(reported).toHaveBeenCalledWith(saveError));
  });

  it('does not re-push when presence is unchanged', async () => {
    const fixture = await mountReady(ConfigHost);

    fixture.componentInstance.config = { onSubmit: fixture.componentInstance.submit };
    fixture.detectChanges();
    await fixture.whenStable();

    const callsAfterArm = blokRegistry.last.handlers.set.mock.calls.length;

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(blokRegistry.last.handlers.set.mock.calls.length).toBe(callsAfterArm);
  });
});

describe('(saveWithKey) of [blokContent]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    blokRegistry.reset();
  });

  afterEach(() => {
    rxjsConfig.onUnhandledError = null;
    vi.restoreAllMocks();
  });

  it('alone turns saving on after mount, and off again', async () => {
    const fixture = await mountReady(DirectiveHost);
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
    };

    expect(blokRegistry.last.config.onSave).toBeUndefined();
    expect(blokRegistry.last.handlers.set).not.toHaveBeenCalled();

    const saved: SavedWithKey[] = [];
    const subscription = fixture.componentInstance.content?.saveWithKey.subscribe((value) => saved.push(value));
    const data: OutputData = { blocks: [] };

    await settle();
    appliedHandlers().onSave?.(data, {} as never);
    expect(saved).toEqual([{ data, recreateKey: 'doc-1' }]);

    subscription?.unsubscribe();
    await settle();
    expect(appliedHandlers()).toHaveProperty('onSave', undefined);
    expect(blokRegistry.last.handlers.set).toHaveBeenCalledTimes(2);
  });

  it('runs after onSave when both are given, and uses the latest onSave', async () => {
    const fixture = await mountReady(DirectiveSaveHost);
    const { calls } = fixture.componentInstance;
    const { onSave } = blokRegistry.last.config as LiveHandlers;

    onSave?.({ blocks: [] }, {} as never);
    expect(calls).toEqual(['onSave', 'saveWithKey']);

    fixture.componentInstance.config = { onSave: (): void => void calls.push('new onSave') };
    fixture.detectChanges();
    await fixture.whenStable();
    calls.length = 0;
    onSave?.({ blocks: [] }, {} as never);

    expect(calls).toEqual(['new onSave', 'saveWithKey']);
    expect(blokRegistry.last.handlers.set).not.toHaveBeenCalled();
  });

  it('still gets the save when onSave throws, and the error still reaches core', async () => {
    const fixture = await mountReady(DirectiveSaveHost);
    const { calls } = fixture.componentInstance;

    fixture.componentInstance.config = {
      onSave: (): void => {
        throw saveError;
      },
    };
    fixture.detectChanges();
    await fixture.whenStable();

    expect(() => (blokRegistry.last.config as LiveHandlers).onSave?.({ blocks: [] }, {} as never)).toThrow(saveError);
    expect(calls).toEqual(['saveWithKey']);
  });

  it('a throwing listener does not cost the next one the last save after unmount', async () => {
    const reported = vi.fn();
    const saved: SavedWithKey[] = [];
    const data: OutputData = { blocks: [] };
    const fixture = await mountReady(DirectiveHost);
    const output = fixture.componentInstance.content?.saveWithKey;

    rxjsConfig.onUnhandledError = reported;
    output?.subscribe(() => {
      throw saveError;
    });
    output?.subscribe((value) => saved.push(value));
    fixture.detectChanges();
    await fixture.whenStable();
    const { onSave } = appliedHandlers();

    fixture.destroy();
    onSave?.(data, {} as never);

    expect(saved).toEqual([{ data, recreateKey: 'doc-1' }]);
    await vi.waitFor(() => expect(reported).toHaveBeenCalledWith(saveError));
  });
});
