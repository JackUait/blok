import type { ModuleConfig } from '../../../types-internal/module-config';
import type { BlokModules } from '../../../types-internal/blok-modules';
import { Module } from '../../__module';
import { onDemand } from '../../utils/on-demand';
import type * as EditingKit from './kit';

/** Shared by every editor on the page. ReadOnly waits for it before editing turns on. */
export const editingKit = /* @__PURE__ */ onDemand(() => import('./kit'));

/** What a shell calls on the module it stands for. */
interface Body {
  state: BlokModules;
  prepare?: () => unknown;
  toggleReadOnly?: (readOnly: boolean) => void;
  markDestroyed: () => void;
  destroy?: () => void;
}

/**
 * Stands in for a module whose code is in the editing kit. The shell keeps the
 * module's name and place in the module list; the real one is built when
 * editing first turns on, and stays.
 */
export abstract class EditingModule<Real extends Body> extends Module {
  /** The real module, or null while the page was only read. */
  protected real: Real | null = null;

  constructor(private readonly options: ModuleConfig) {
    super(options);
  }

  protected abstract build(kit: typeof EditingKit, options: ModuleConfig): Real;

  public toggleReadOnly(readOnly: boolean): void {
    const { loaded } = editingKit;

    if (!readOnly && this.real === null && loaded !== null && !this.isDestroyed) {
      this.real = this.build(loaded, this.options);
      this.real.state = this.Blok;
      void this.real.prepare?.();
    }

    this.real?.toggleReadOnly?.(readOnly);
  }

  public markDestroyed(): void {
    super.markDestroyed();
    this.real?.markDestroyed();
  }

  public destroy(): void {
    this.real?.destroy?.();
    (this.real as { listeners?: { removeAll: () => void } } | null)?.listeners?.removeAll();
  }
}
