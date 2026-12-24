import {
  Directive,
  ElementRef,
  EventEmitter,
  NgZone,
  Output,
  PLATFORM_ID,
  Input,
  ApplicationRef,
  EnvironmentInjector,
  ErrorHandler,
  InjectionToken,
  Injector,
  afterNextRender,
  effect,
  inject,
  signal,
  type OnChanges,
  type OnDestroy,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
// Imported via the package's public specifier so ng-packagr externalizes the
// core as a peer dependency (consumers share a single Blok instance + CSS).
import { Blok as BlokRuntime, type Blok, type LiveHandlers } from '@bloklabs/core';
import { bindLatestHooks, diffLiveHandlers, LIVE_OPTION_KEYS, LiveOptionSync, readLiveOptions } from './live-options';
import { BLOK_DEFAULT_CONFIG, mergeBlokDefaults } from './provide-blok';
import type { BlokAngularConfig } from './types';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  createBlockPortalRegistry,
  type BlockPortalRegistry,
} from './block-portal-registry';
import { removeRegistry, setRegistry } from './registry-map';

/**
 * Set by `BlokEditorComponent` for the directive in its own template: the
 * component merges the defaults and updates the live editor itself.
 */
export const BLOK_CONFIG_OWNED = new InjectionToken<true>('BLOK_CONFIG_OWNED');

/** The config each live editor was built from. A later `[config]` cannot change it. */
const constructedConfigs = new WeakMap<WeakKey, Partial<BlokAngularConfig>>();

/**
 * The config the given editor was constructed with.
 * @param editor - a Blok instance built by `BlokContentDirective`
 */
export function getConstructedConfig(editor: WeakKey): Partial<BlokAngularConfig> {
  return constructedConfigs.get(editor) ?? {};
}

/**
 * Escape-hatch directive and lifecycle engine for Blok (mirrors React's
 * `useBlok` + `BlokContent`). Constructs a Blok instance into its own host
 * element and tears it down on destroy.
 *
 * The editor renders directly into the directive's host element — so the host
 * IS the holder. This sidesteps the fact that Blok core exposes no public
 * `holder` accessor: the adapter never has to read it back, it owns it.
 *
 * `BlokEditorComponent` applies this directive to its internal `<div>` and reads
 * the instance back; consumers can also use it directly for full control:
 * `<div blokContent [config]="cfg" (ready)="onReady($event)"></div>`.
 *
 * Implementation note: classic `@Input()`/`@Output()` are used (not signal
 * `input()`/`output()`) because the repo's Vitest+Analog harness compiles the
 * adapter via JIT, which does not register signal-based members. `instance`
 * remains a plain `signal` (runtime API, JIT-safe) for reactive consumption.
 */
@Directive({
  selector: '[blokContent]',
  standalone: true,
})
export class BlokContentDirective implements OnChanges, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly ngZone = inject(NgZone);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  /**
   * App-wide defaults from `provideBlok()`, merged UNDER the bound `[config]` so
   * the escape-hatch path honors them just like `<blok-editor>` (which also
   * merges, idempotently). Mirrors React's `useBlok` merging context defaults.
   */
  private readonly defaults = inject(BLOK_DEFAULT_CONFIG, { optional: true }) ?? {};
  // Captured in the injection context (field initializers) so the registry can
  // mount author components via createComponent — core constructs tools outside
  // Angular DI and cannot inject these itself.
  private readonly envInjector = inject(EnvironmentInjector);
  private readonly appRef = inject(ApplicationRef);
  private readonly errorHandler = inject(ErrorHandler);
  /** Parent of every block's injector, so a block sees what the host component provides. */
  private readonly injector = inject(Injector);
  // `host` keeps an editor nested inside a block from inheriting the flag.
  private readonly owned = inject(BLOK_CONFIG_OWNED, { optional: true, host: true }) === true;

  private readonly config$ = signal<Partial<BlokAngularConfig>>({});

  /**
   * Blok config (everything except `holder`, which the directive owns). A new
   * object updates the live editor where core can: `readOnly`, `theme`,
   * `contrast`, `width`, `placeholder`, `hideToolbar`, `toolbarPosition`,
   * `inlineToolbar`, `style.tokens`, `i18n` and the callbacks. Every other key,
   * `data` included, is read when the editor is built.
   */
  @Input() set config(value: Partial<BlokAngularConfig>) {
    this.config$.set(value);
  }
  get config(): Partial<BlokAngularConfig> {
    return this.config$();
  }

  /** Changing this input's identity (after the first build) destroys + recreates the editor. */
  @Input() set recreateKey(value: unknown) {
    this.rebuildDue = this.rebuildDue || (this.built && !Object.is(value, this.currentKey));
    this.currentKey = value;

    // A template rebuilds in ngOnChanges, once [config] is set too. Code that
    // assigns the property gets no ngOnChanges.
    if (this.rebuildDue) {
      queueMicrotask(() => this.rebuildIfDue());
    }
  }

  /** Emits the live Blok instance once it is ready, after `instance` is populated. */
  @Output() readonly ready = new EventEmitter<Blok>();

  /** The live Blok instance, or null before `isReady` resolves / after destroy. */
  readonly instance = signal<Blok | null>(null);

  /** The editor created by the most recent construction; used as the staleness key. */
  private current: Blok | null = null;
  private destroyed = false;
  private built = false;
  private currentKey: unknown;
  private rebuildDue = false;
  /** The config the current editor's hooks read. A replaced editor keeps its last one. */
  private live: { config: Partial<BlokAngularConfig> } = { config: {} };

  /** The `recreateKey` the current editor was built for. */
  readonly builtKey = signal<unknown>(undefined);
  /** The portal registry for the current editor (Angular-block mounting). */
  private registry: BlockPortalRegistry | undefined;

  constructor() {
    // afterNextRender is browser-only (skipped during SSR) and runs after the
    // host element exists and inputs are bound.
    afterNextRender(() => {
      // afterNextRender is browser-only by contract, but guard explicitly so the
      // editor is never constructed during SSR / on a non-browser platform.
      if (this.destroyed || !this.isBrowser) {
        return;
      }

      this.build();
      this.built = true;
    });

    if (!this.owned) {
      this.syncLiveConfig();
    }
  }

  ngOnChanges(): void {
    if (this.rebuildDue) {
      this.rebuildIfDue();

      return;
    }
    this.live.config = this.mergedConfig();
  }

  private rebuildIfDue(): void {
    if (!this.rebuildDue || this.destroyed) {
      return;
    }
    this.rebuildDue = false;
    this.current?.destroy();
    this.build();
  }

  private mergedConfig(): Partial<BlokAngularConfig> {
    return this.owned ? { ...this.config } : mergeBlokDefaults(this.defaults, this.config ?? {});
  }

  /** Sends a changed `[config]` to the live editor. */
  private syncLiveConfig(): void {
    const state: { editor: Blok | null; options: LiveOptionSync | null; handlers: LiveHandlers } = {
      editor: null,
      options: null,
      handlers: {},
    };

    effect(() => {
      const editor = this.instance();
      const config = this.mergedConfig();

      if (editor === null || this.rebuildDue) {
        return;
      }

      this.live.config = config;

      if (state.editor !== editor) {
        state.editor = editor;
        state.options = new LiveOptionSync(editor, getConstructedConfig(editor));
        state.handlers = getConstructedConfig(editor);
      }

      const options = readLiveOptions(config);

      LIVE_OPTION_KEYS.forEach((key) => state.options?.sync(key, options[key]));

      const handlers = diffLiveHandlers(config, state.handlers);

      state.handlers = config;
      if (handlers !== null) {
        editor.handlers.set(handlers);
      }
    });
  }

  /** Construct a Blok into the host element and publish it once ready. */
  private build(): void {
    this.destroyed = false;
    this.instance.set(null);

    // Tear down any registry from a superseded editor (recreate path) before
    // building a new one.
    this.registry?.destroyAll();

    const merged = this.mergedConfig();
    const live = { config: merged };

    this.live = live;
    this.builtKey.set(this.currentKey);

    // Create the editor-scoped portal registry and thread it into every
    // Angular-block tool's config (vanilla tools pass through untouched).
    // `this.instance` is handed over at creation: it is a SIGNAL, so blocks
    // mounted during boot read null and re-read the real editor once isReady
    // resolves — no ordering problem, and `injectBlokInstance()` inside a block
    // component tracks the swap.
    const registry = createBlockPortalRegistry(
      this.envInjector,
      this.appRef,
      this.errorHandler,
      this.instance,
      this.injector
    );

    this.registry = registry;
    const constructed: Partial<BlokAngularConfig> = {
      ...merged,
      ...bindLatestHooks(merged, () => live.config),
      tools: injectPortalRegistry(merged.tools, registry),
    };

    // Construct outside Angular's zone so the editor's internal DOM churn never
    // schedules change detection.
    const blok = this.ngZone.runOutsideAngular(
      () =>
        new BlokRuntime({
          ...constructed,
          holder: this.host.nativeElement,
        }) as unknown as Blok
    );

    this.current = blok;
    constructedConfigs.set(blok, merged);
    setRegistry(blok, registry);

    void blok.isReady.then(() =>
      this.ngZone.run(() => {
        // Guard on the constructor-returned reference (not isReady's resolved
        // value): a superseded or torn-down editor must not publish itself.
        if (this.current !== blok || this.destroyed) {
          return;
        }

        this.instance.set(blok); // assign FIRST…
        this.ready.emit(blok); // …THEN emit, so consumers see a populated instance.
      })
    ).catch(() => {
      // A failed boot: tear the editor down, as React and Vue do.
      if (this.current !== blok || this.destroyed) {
        return;
      }

      this.registry?.destroyAll();
      removeRegistry(blok);
      try {
        blok.destroy();
      } catch {
        // destroy may throw too; the state below is still reset
      }
      this.current = null;
      this.registry = undefined;
      this.instance.set(null);
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.registry?.destroyAll();

    if (this.current !== null) {
      removeRegistry(this.current);
    }

    this.current?.destroy();
    this.current = null;
    this.registry = undefined;
    this.instance.set(null);
  }
}

/**
 * Return a NEW tools map (never mutate the consumer's config) where each
 * Angular-block tool carries the portal registry under
 * BLOK_PORTAL_REGISTRY_CONFIG_KEY in its `config`. Vanilla tools are returned
 * unchanged. Handles both entry shapes: a bare constructor and `{ class, config }`.
 */
function injectPortalRegistry(
  tools: BlokAngularConfig['tools'],
  registry: BlockPortalRegistry
): BlokAngularConfig['tools'] {
  if (tools === undefined) {
    return tools;
  }

  const result: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(tools)) {
    const asObject = entry as { class?: unknown; config?: Record<string, unknown> } | undefined;
    const toolClass = (typeof entry === 'function' ? entry : asObject?.class) as
      | { __isBlokAngularBlock?: boolean }
      | undefined;

    if (toolClass?.__isBlokAngularBlock === true) {
      const base = typeof entry === 'function' ? { class: entry } : { ...asObject };

      result[name] = {
        ...base,
        config: { ...(base.config ?? {}), [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry },
      };
    } else {
      result[name] = entry;
    }
  }

  return result as BlokAngularConfig['tools'];
}
