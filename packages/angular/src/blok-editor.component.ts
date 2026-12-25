import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Injector,
  NgZone,
  Output,
  ViewChild,
  computed,
  effect,
  forwardRef,
  inject,
  signal,
  type AfterViewInit,
  type DoCheck,
  type OnDestroy,
} from '@angular/core';
import { NG_VALUE_ACCESSOR, NgControl, NgModel, type ControlValueAccessor } from '@angular/forms';
import { BLOK_CONFIG_OWNED, BlokContentDirective, getConstructedConfig } from './blok-content.directive';
import { BlokConfigInputs } from './config-inputs';
import { safeOff } from './editor-events';
import { diffLiveHandlers, LiveOptionSync, readLiveOptions, type LiveOptionKey, type LiveOptions } from './live-options';
import { BLOK_DEFAULT_CONFIG, mergeBlokDefaults } from './provide-blok';
import { createEmittedEchoWindow } from '@bloklabs/core/adapters';
import { EMPTY_OUTPUT_DATA } from '@bloklabs/core/adapters';
import { deepEqual } from '@bloklabs/core/adapters';
import { equalsOutputData } from '@bloklabs/core/adapters';
import { toRenderableData } from '@bloklabs/core/adapters';
import type {
  API,
  Blok,
  BlockMutationEvent,
  BlockRenderedPayload,
  BlocksRenderedPayload,
  BlokConfig,
  ContrastMode,
  EditorWidth,
  LiveHandlers,
  LooseOutputData,
  OutputBlockData,
  OutputData,
  ResolvedContrast,
  ResolvedTheme,
  ThemeMode,
  TitleConfig,
} from '@bloklabs/core';
import type { BlokAngularConfig } from './types';

/**
 * Warning text for a controlled `data` change the adapter refuses to render
 * under collaboration. Kept verbatim in all three adapters (they share no code).
 * @param doc - the collaboration document id, for the reset endpoint in the text
 * @returns the message to warn with, once per adapter instance
 */
const collaborationDataIgnoredMessage = (doc?: string): string =>
  '[Blok] `data` is ignored while collaboration is on: the document lives on the sync service ' +
  'and is shared with everyone editing it, so replacing it from this editor would overwrite their work. ' +
  `To replace the whole document, call POST /sync/${doc ?? '{doc}'}/reset on your server — ` +
  'it reloads the document from your own document endpoint and every open editor picks it up. ' +
  'To change part of it, use the blocks API (insert/update/delete).';

/**
 * An EventEmitter that remembers its subscribed handlers. Core's final save on
 * destroy settles after Angular has unsubscribed the template listeners when a
 * tool saves asynchronously, so the component reads the handlers it saw at
 * destroy and calls them directly.
 */
class SaveEmitter<T> extends EventEmitter<T> {
  private readonly handlers = new Set<(value: T) => void>();

  override subscribe(observerOrNext?: unknown, error?: unknown, complete?: unknown): ReturnType<EventEmitter<T>['subscribe']> {
    const subscription = super.subscribe(observerOrNext, error, complete);
    const next = typeof observerOrNext === 'function'
      ? observerOrNext
      : (observerOrNext as { next?: unknown } | null | undefined)?.next;

    if (typeof next === 'function') {
      const handler = (value: T): void => {
        next.call(observerOrNext, value);
      };

      this.handlers.add(handler);
      subscription.add(() => this.handlers.delete(handler));
    }

    return subscription;
  }

  liveHandlers(): Array<(value: T) => void> {
    return [...this.handlers];
  }
}

type EditorData = OutputData | LooseOutputData | null;

/**
 * Everything that belongs to one editor. A `recreateKey` change opens a new
 * session, so a late save of the old editor cannot touch the state of the new one.
 */
interface EditorSession {
  /** The `recreateKey` this session was opened for. */
  readonly key: unknown;
  /** Stable wrappers, so only the presence of a handler has to be synced. */
  readonly handlers: Required<LiveHandlers>;
  /** What the host had bound while this session was current. */
  host: {
    config: Partial<BlokAngularConfig>;
    data: EditorData | undefined;
    onFormChange: ((data: OutputData) => void) | undefined;
  };
  /**
   * Content the editor shows: what it was built from, rendered last, or saved
   * last. `undefined` means "nothing recorded yet", never an empty document.
   */
  baseline: EditorData | undefined;
  /**
   * The render queued or in flight. Kept apart from `baseline`: a failed render
   * must not be recorded as shown, or the host's retry would be skipped.
   */
  pending: { readonly data: EditorData } | null;
  /**
   * Recent saves. A host that persists and refetches can hand back an EARLIER
   * save after the user typed more; rendering it would drop that text.
   */
  readonly emittedEcho: ReturnType<typeof createEmittedEchoWindow>;
  /** True once the data effect has seen this session's editor. */
  seeded: boolean;
  /** The ignored-`data` warning is shown once per editor. */
  collaborationWarned: boolean;
  /** Handlers installed on the editor, or null before the first sync. */
  installed: LiveHandlers | null;
  renderChain: Promise<void>;
}

/** Listeners read at destroy, for a final save that arrives after Angular removed them. */
interface SaveTargets {
  dataChange: Array<(data: OutputData) => void>;
  save: Array<(data: OutputData) => void>;
  forms: Array<(data: OutputData) => void>;
}

/**
 * The blessed all-in-one Angular component for embedding Blok (mirrors React's
 * `BlokEditor`). Delegates instance lifecycle to an internal `BlokContentDirective`
 * and layers the typed reactive input/output API on top.
 *
 * Reactive inputs (`readOnly`, `hideToolbar`, `toolbarPosition`,
 * `inlineToolbar`, `theme`, `contrast`, `width`, `placeholder`, `autofocus`, `styleTokens`,
 * `locale`, `i18n`, `data`) are synced in place after mount via effects — `hideToolbar`
 * through `editor.toolbar.setHidden()`, `toolbarPosition` through
 * `editor.toolbar.setPosition()`, `inlineToolbar` through
 * `editor.tools.setInlineToolbar()` (content-compared),
 * `styleTokens` through `editor.tokens.set()` (replace semantics),
 * `i18n` through `editor.i18n.update()` (deep-equal–deduped; seeded at
 * construction so the locale resolves during boot) and `data`
 * through `editor.render()` (content-deduped via `equalsOutputData`). The same
 * options are synced when they come from `config`, except `data` and
 * `autofocus`; everything else seeds construction. A new `recreateKey` builds a
 * new editor.
 *
 * Implementation note: classic `@Input()`/`@ViewChild()` decorators are used
 * (not signal `input()`/`viewChild()`) for JIT compatibility — see
 * `BlokContentDirective`. Each reactive input is backed by an internal `signal`
 * so effect-based syncing still works; the public template API is unchanged.
 */
@Component({
  selector: 'blok-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  exportAs: 'blok',
  imports: [BlokContentDirective],
  template: `<div blokContent [config]="buildConfig()" [recreateKey]="recreateKey"></div>`,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => BlokEditorComponent),
      multi: true,
    },
  ],
  viewProviders: [{ provide: BLOK_CONFIG_OWNED, useValue: true }],
})
export class BlokEditorComponent extends BlokConfigInputs implements AfterViewInit, DoCheck, OnDestroy, ControlValueAccessor {
  private readonly ngZone = inject(NgZone);
  private readonly injector = inject(Injector);
  /** App-wide defaults from `provideBlok()`; merged UNDER per-instance inputs. */
  private readonly defaults = inject(BLOK_DEFAULT_CONFIG, { optional: true }) ?? {};

  @ViewChild(BlokContentDirective) private contentQuery?: BlokContentDirective;
  /** Signal bridge for the @ViewChild directive so effects react to its arrival. */
  private readonly content = signal<BlokContentDirective | null>(null);

  /**
   * Output half of two-way `[(data)]`. Emits the editor's serialized content on
   * every change. Wiring the core `onSave` callback is gated on this being
   * observed, since its mere presence makes the core serialize on every batch.
   */
  /** Emits the live Blok instance once ready, after `instance()` is populated. */
  @Output() readonly ready = new EventEmitter<Blok>();

  @Output() readonly dataChange: EventEmitter<OutputData> = new SaveEmitter<OutputData>();

  /** Fires with the full serialized content on every change (notification half). */
  @Output() readonly save: EventEmitter<OutputData> = new SaveEmitter<OutputData>();

  /** Raw block mutation channel (core `onChange`). */
  @Output() readonly change = new EventEmitter<{
    api: API;
    event: BlockMutationEvent | BlockMutationEvent[];
  }>();

  /** Fires after the editor finishes (re-)rendering (core `onAfterRender`). */
  @Output() readonly afterRender = new EventEmitter<API>();

  /** Fires with the resolved theme whenever it changes (core `onThemeChange`). */
  @Output() readonly themeChange = new EventEmitter<ResolvedTheme>();

  /** Fires with the resolved contrast whenever it changes (core `onContrastChange`). */
  @Output() readonly contrastChange = new EventEmitter<ResolvedContrast>();

  /** Fires after a batch render completes (core `blocks:rendered` event). */
  @Output() readonly blocksRendered = new EventEmitter<BlocksRenderedPayload>();

  /** Fires for each block rendered into the DOM (core `block:rendered` event). */
  @Output() readonly blockRendered = new EventEmitter<BlockRenderedPayload>();

  /**
   * Transform hook applied to blocks before render (core `onBeforeRender`). Must
   * return the (possibly modified) block list. An input, not an output, because
   * it returns a value.
   */
  @Input() onBeforeRender?: (blocks: OutputBlockData[]) => OutputBlockData[];

  /**
   * Transform hook applied to pasted HTML (core `onBeforePaste`). Returns the
   * (possibly modified) html, or null to drop the paste.
   */
  @Input() onBeforePaste?: (html: string) => string | null;

  /**
   * Error channel (core `onError`). Fires with the raised error whenever an
   * editor operation — currently serialization — fails instead of only logging.
   */
  @Input() onError?: BlokConfig['onError'];

  /**
   * Failed-image channel (core `onImageFailure`). Return false to replace blok's own notice.
   */
  @Input() onImageFailure?: BlokConfig['onImageFailure'];

  // ---- Reactive inputs (signal-backed setters; synced in place, never recreate) ----
  // Default undefined (not false) so an unset input falls back to a provideBlok
  // default; the readOnly effect / buildConfig coerce undefined to false.
  // Accepts the object form (`{ hideControls }`) too — it flows through
  // buildConfig unchanged and the effect expands it to
  // `readOnly.set(enabled, { hideControls })`.
  /** The form control's disabled state. Kept apart from the input: forms report "enabled" on attach. */
  private readonly formDisabled$ = signal(false);
  private readonly readOnly$ = signal<BlokConfig['readOnly'] | undefined>(undefined);
  @Input() set readOnly(value: BlokConfig['readOnly'] | undefined) {
    this.readOnly$.set(value);
  }

  private readonly hideToolbar$ = signal<boolean | undefined>(undefined);
  @Input() set hideToolbar(value: boolean | undefined) {
    this.hideToolbar$.set(value);
  }

  private readonly toolbarPosition$ = signal<BlokConfig['toolbarPosition'] | undefined>(undefined);
  @Input() set toolbarPosition(value: BlokConfig['toolbarPosition'] | undefined) {
    this.toolbarPosition$.set(value);
  }

  private readonly inlineToolbar$ = signal<boolean | string[] | undefined>(undefined);
  @Input() set inlineToolbar(value: boolean | string[] | undefined) {
    this.inlineToolbar$.set(value);
  }

  private readonly theme$ = signal<ThemeMode | undefined>(undefined);
  @Input() set theme(value: ThemeMode | undefined) {
    this.theme$.set(value);
  }

  private readonly contrast$ = signal<ContrastMode | undefined>(undefined);
  @Input() set contrast(value: ContrastMode | undefined) {
    this.contrast$.set(value);
  }

  private readonly width$ = signal<EditorWidth | undefined>(undefined);
  @Input() set width(value: EditorWidth | undefined) {
    this.width$.set(value);
  }

  private readonly placeholder$ = signal<string | false | undefined>(undefined);
  @Input() set placeholder(value: string | false | undefined) {
    this.placeholder$.set(value);
  }

  /**
   * Theme tokens. Construction-only config forced hosts with a live light/dark
   * toggle to recreate the editor or hand-write the global stylesheet Blok
   * already injects; this drives the runtime `tokens` API instead.
   */
  private readonly styleTokens$ = signal<Record<string, string> | undefined>(undefined);
  @Input() set styleTokens(value: Record<string, string> | undefined) {
    this.styleTokens$.set(value);
  }

  /**
   * Locale, host message overrides and text direction. `config.i18n` was
   * consumed once at boot, so a host driving a language switcher had to
   * recreate the editor (losing caret, focus and undo stack) to relabel the
   * UI; this drives the runtime `i18n.update` API instead. `defaultLocale` is
   * not forwarded — it only affects the INITIAL locale resolution.
   */
  private readonly i18n$ = signal<BlokConfig['i18n'] | undefined>(undefined);
  @Input() set i18n(value: BlokConfig['i18n'] | undefined) {
    this.i18n$.set(value);
  }

  private readonly locale$ = signal<NonNullable<BlokConfig['i18n']>['locale']>(undefined);
  /** The language. Wins over `i18n.locale`; the messages of `i18n` stay. */
  @Input() set locale(value: NonNullable<BlokConfig['i18n']>['locale']) {
    this.locale$.set(value);
  }

  private readonly autofocus$ = signal<boolean | undefined>(false);
  @Input() set autofocus(value: boolean | undefined) {
    this.autofocus$.set(value);
  }

  // ---- Reactive content (seeds construction, then re-renders on change) ----
  private readonly data$ = signal<OutputData | LooseOutputData | null | undefined>(undefined);
  @Input() set data(value: OutputData | LooseOutputData | null | undefined) {
    this.data$.set(value);
  }

  /**
   * The tools of the editor. The set of tools is read when the editor is built.
   * A new object updates the config and the `toolbox` of those tools in place.
   */
  @Input() tools?: BlokConfig['tools'];
  /** Host-supplied per-type block migrations applied at load (merged across layers). */
  @Input() migrations?: BlokConfig['migrations'];

  private readonly config$ = signal<Partial<BlokAngularConfig> | undefined>(undefined);
  /**
   * A full config object, for a host that builds its config in code. Layered
   * between provideBlok defaults and the discrete inputs. A new object updates the options listed
   * on this class in place; the other keys, `data` included, are read when the
   * editor is built.
   */
  @Input() set config(value: Partial<BlokAngularConfig> | undefined) {
    this.config$.set(value);
  }
  get config(): Partial<BlokAngularConfig> | undefined {
    return this.config$();
  }

  private readonly recreateKey$ = signal<unknown>(undefined);
  /** Changing this input's identity destroys and recreates the editor (≙ React `deps`). */
  @Input() set recreateKey(value: unknown) {
    this.recreateKey$.set(value);
  }
  get recreateKey(): unknown {
    return this.recreateKey$();
  }

  private session: EditorSession = this.createSession(undefined);

  /** Registered by `ControlValueAccessor.registerOnChange` (Angular forms). */
  private cvaOnChange?: (data: OutputData) => void;
  private cvaOnTouched?: () => void;

  /** Documents the form wrote. The same object again is a reset, not a refetched echo. */
  private readonly formWrites = new WeakSet<WeakKey>();
  private readonly emittedDocuments = new WeakSet<WeakKey>();
  private formReset: EditorData | undefined;

  private createSession(key: unknown): EditorSession {
    const session: EditorSession = {
      key,
      host: { config: {}, data: undefined, onFormChange: undefined },
      baseline: undefined,
      pending: null,
      emittedEcho: createEmittedEchoWindow(),
      seeded: false,
      collaborationWarned: false,
      installed: null,
      renderChain: Promise.resolve(),
      handlers: {
        onSave: (data, api) => this.deliverSave(session, data, api),
        onChange: (api, event) => {
          if (this.change.observed) {
            this.ngZone.run(() => this.change.emit({ api, event }));

            return;
          }
          this.hostConfig(session).onChange?.(api, event);
        },
        onAfterRender: (api) => {
          if (this.afterRender.observed) {
            this.ngZone.run(() => this.afterRender.emit(api));

            return;
          }
          this.hostConfig(session).onAfterRender?.(api);
        },
        // Runs inside core's render pipeline and returns a value: never wrap it in ngZone.run.
        onBeforeRender: (blocks) =>
          (this.onBeforeRender ?? this.hostConfig(session).onBeforeRender)?.(blocks) ?? blocks,
        onEnter: (event, api) => this.hostConfig(session).onEnter?.(event, api),
        onSubmit: (data, api) => this.hostConfig(session).onSubmit?.(data, api),
      },
    };

    return session;
  }

  /** False from the moment the host sets a new `recreateKey`, before the old editor is destroyed. */
  private isCurrent(session: EditorSession): boolean {
    return session === this.session && Object.is(session.key, this.recreateKey);
  }

  /** The host's config for this session: a replaced editor keeps the callbacks it was opened with. */
  private hostConfig(session: EditorSession): Partial<BlokAngularConfig> {
    return this.isCurrent(session) ? this.escapeHatchConfig() : session.host.config;
  }

  /**
   * Core `onSave`. Records the save as this session's baseline BEFORE telling
   * the host, so a host that writes it straight back into `data` causes no
   * render. Falls back to the `[config]` callback when nothing Angular-side
   * consumes the save.
   */
  private deliverSave(session: EditorSession, data: OutputData, api: API): void {
    session.baseline = data;
    session.emittedEcho.record(data);
    this.emittedDocuments.add(data);

    // A replaced editor may still save, but not over a document opened after it.
    const writesModel = this.isCurrent(session) || !this.hostOpenedAnotherDocument(session);
    const targets = this.saveTargetsAtDestroy;

    if (targets !== null) {
      const handlers = [
        ...(writesModel ? targets.dataChange : []),
        ...targets.save,
        ...(writesModel ? targets.forms : []),
      ];

      if (handlers.length > 0) {
        this.ngZone.run(() => handlers.forEach((handler) => handler(data)));

        return;
      }
    }

    if (!this.hasSaveConsumer()) {
      this.hostConfig(session).onSave?.(data, api);

      return;
    }

    this.ngZone.run(() => {
      if (writesModel) {
        this.dataChange.emit(data);
      }
      this.save.emit(data);
      this.notifyForm(session, data, writesModel);
    });
  }

  private notifyForm(session: EditorSession, data: OutputData, writesModel: boolean): void {
    const onChange = this.isCurrent(session) ? this.cvaOnChange : session.host.onFormChange;

    if (onChange === undefined) {
      return;
    }

    if (onChange === this.cvaOnChange) {
      if (!writesModel || (!this.isCurrent(session) && this.hasPendingModelWrite())) {
        return;
      }
      // Forms never write a user edit back, so record it here. Otherwise a
      // reset() to the last written value looks like no change.
      this.data$.set(data);
    }
    onChange(data);
    this.cvaOnTouched?.();
  }

  /** `ngModel` writes its new document a microtask later; until then the control holds the old one. */
  private hasPendingModelWrite(): boolean {
    const control = this.injector.get(NgControl, null, { optional: true, self: true });

    return control instanceof NgModel && control.viewModel !== control.control.value;
  }

  private hostOpenedAnotherDocument(session: EditorSession): boolean {
    const now = this.data$();
    const then = session.host.data;

    return now !== then && !equalsOutputData(now, then) && !session.emittedEcho.matches(now);
  }

  /** provideBlok defaults, then `[config]`, then the inputs of `BlokConfigInputs`. */
  private escapeHatchConfig(): Partial<BlokAngularConfig> {
    return mergeBlokDefaults(this.defaults, { ...this.config, ...this.configInputs() });
  }

  /** True when an output, a two-way binding or Angular forms consumes `onSave`. */
  private hasSaveConsumer(): boolean {
    return this.dataChange.observed || this.save.observed || this.cvaOnChange !== undefined;
  }

  /**
   * The live callbacks this component currently wires into core, keyed by
   * handler name — `undefined` for the ones nothing consumes.
   *
   * PRESENCE is the semantics in core (an `onSubmit` turns Enter into
   * serialize-and-submit, an `onSave` arms the change-observation pipeline), so
   * an unconsumed callback must stay absent. One source of truth for both the
   * construction config and the runtime sync in `ngDoCheck`, so the two cannot
   * drift.
   * @returns the wrappers to install, `undefined` where nothing is wired
   */
  private liveHandlers(): LiveHandlers {
    const cfg = this.escapeHatchConfig();
    const { handlers } = this.session;

    return {
      onChange: this.change.observed || cfg.onChange !== undefined ? handlers.onChange : undefined,
      onSave: this.hasSaveConsumer() || cfg.onSave !== undefined ? handlers.onSave : undefined,
      onEnter: cfg.onEnter !== undefined ? handlers.onEnter : undefined,
      onSubmit: cfg.onSubmit !== undefined ? handlers.onSubmit : undefined,
      onBeforeRender:
        this.onBeforeRender !== undefined || cfg.onBeforeRender !== undefined
          ? handlers.onBeforeRender
          : undefined,
      onAfterRender:
        this.afterRender.observed || cfg.onAfterRender !== undefined
          ? handlers.onAfterRender
          : undefined,
    };
  }

  /** Live Blok instance, or null until `isReady` resolves / after destroy. */
  readonly instance = computed<Blok | null>(() => this.content()?.instance() ?? null);

  /**
   * The editor the current inputs belong to. Null between a `recreateKey` change
   * and the new editor being ready, so new values never go to the old editor.
   */
  private readonly liveEditor = computed<Blok | null>(() => {
    const content = this.content();
    const editor = content?.instance() ?? null;

    return editor !== null && Object.is(content?.builtKey(), this.recreateKey$()) ? editor : null;
  });

  private readonly layeredOptions = computed(() => readLiveOptions(this.escapeHatchConfig()));

  /** `readOnly` as the input or a disabled form control sets it, else undefined. */
  private readonly ownReadOnly = computed<BlokConfig['readOnly'] | undefined>(() => {
    const own = this.readOnly$() ?? undefined;

    if (!this.formDisabled$()) {
      return own;
    }
    const resolved = own ?? this.layeredOptions().readOnly;

    // The object form is always read-only and carries hideControls.
    return typeof resolved === 'object' && resolved !== null ? resolved : true;
  });

  /** `i18n` as the inputs set it, else undefined. */
  private readonly ownI18n = computed<BlokConfig['i18n'] | undefined>(() => {
    const locale = this.locale$();
    const own = this.i18n$();

    return locale === undefined ? own : { ...(own ?? this.layeredOptions().i18n), locale };
  });

  /** Guards `ready` to one emission per editor instance. */
  private lastReadyInstance: Blok | null = null;

  /**
   * Construction config handed to the directive. Seeds the editor's initial
   * values; the directive only reads it once (at construction), so post-mount
   * changes to construction-only inputs are no-ops by design.
   */
  buildConfig(): Partial<BlokAngularConfig> {
    // Precedence: provideBlok defaults < [config] escape hatch < discrete inputs.
    const layered = this.escapeHatchConfig();
    const cfg: Partial<BlokAngularConfig> = { ...layered };

    if (!Object.is(this.session.key, this.recreateKey)) {
      this.session = this.createSession(this.recreateKey);
    }

    const session = this.session;

    session.host = { config: layered, data: this.data$(), onFormChange: this.cvaOnChange };

    cfg.readOnly = this.ownReadOnly() ?? layered.readOnly ?? false;

    const hideToolbar = this.hideToolbar$();

    if (hideToolbar !== undefined) {
      cfg.hideToolbar = hideToolbar;
    }

    const toolbarPosition = this.toolbarPosition$();

    if (toolbarPosition !== undefined) {
      cfg.toolbarPosition = toolbarPosition;
    }

    const inlineToolbar = this.inlineToolbar$();

    if (inlineToolbar !== undefined) {
      cfg.inlineToolbar = inlineToolbar;
    }

    // Registries are merged across all three layers, so shared entries compose
    // with per-instance ones.
    if (this.tools !== undefined) {
      cfg.tools = { ...layered.tools, ...this.tools };
    }

    if (this.migrations !== undefined) {
      cfg.migrations = { ...layered.migrations, ...this.migrations };
    }

    const data = this.data$();

    if (data !== undefined) {
      cfg.data = data;
    }

    const theme = this.theme$();

    if (theme !== undefined) {
      cfg.theme = theme;
    }

    const contrast = this.contrast$();

    if (contrast !== undefined) {
      cfg.contrast = contrast;
    }

    const width = this.width$();

    if (width !== undefined) {
      cfg.width = width;
    }

    const placeholder = this.placeholder$();

    if (placeholder !== undefined) {
      cfg.placeholder = placeholder;
    }

    // Seeded at construction (not applied by the i18n effect) so the locale is
    // resolved during boot instead of flashing the default language first.
    const i18n = this.ownI18n();

    if (i18n !== undefined) {
      cfg.i18n = i18n;
    }

    const tokens = this.styleTokens$();

    if (tokens !== undefined) {
      cfg.style = { ...cfg.style, tokens };
    }

    // Opt-in: only attach each live callback when the consumer actually consumes
    // it (an observed output, a registered forms hook, a provided transform or an
    // escape-hatch config callback). Their mere presence makes the core serialize
    // / run hooks on every change. The same map drives the runtime sync in
    // `ngDoCheck`, so construction and post-mount can never disagree.
    const handlers = this.liveHandlers();

    cfg.onChange = handlers.onChange;
    cfg.onSave = handlers.onSave;
    cfg.onEnter = handlers.onEnter;
    cfg.onSubmit = handlers.onSubmit;
    cfg.onBeforeRender = handlers.onBeforeRender;
    cfg.onAfterRender = handlers.onAfterRender;

    // Always every wrapper: core captures them once, and no channel pushes a later presence flip.
    // A falsy pageTitle stays as-is, since any object switches the title on.
    if (cfg.pageTitle) {
      cfg.pageTitle = {
        ...(typeof cfg.pageTitle === 'object' ? cfg.pageTitle : {}),
        onChange: (...args: Parameters<NonNullable<TitleConfig['onChange']>>): void => {
          const latest = this.hostConfig(session).pageTitle;

          if (latest !== null && typeof latest === 'object' && latest.onChange !== undefined) {
            this.ngZone.run(() => latest.onChange?.(...args));
          }
        },
        onIconChange: (...args: Parameters<NonNullable<TitleConfig['onIconChange']>>): void => {
          const latest = this.hostConfig(session).pageTitle;

          if (latest !== null && typeof latest === 'object' && latest.onIconChange !== undefined) {
            this.ngZone.run(() => latest.onIconChange?.(...args));
          }
        },
        onCoverChange: (...args: Parameters<NonNullable<TitleConfig['onCoverChange']>>): void => {
          const latest = this.hostConfig(session).pageTitle;

          if (latest !== null && typeof latest === 'object' && latest.onCoverChange !== undefined) {
            this.ngZone.run(() => latest.onCoverChange?.(...args));
          }
        },
      };
    }

    // Always wired: these only notify, and a listener can be added after mount.
    cfg.onThemeChange = (resolved: ResolvedTheme): void => {
      if (this.themeChange.observed) {
        this.ngZone.run(() => this.themeChange.emit(resolved));

        return;
      }
      this.hostConfig(session).onThemeChange?.(resolved);
    };
    cfg.onContrastChange = (resolved: ResolvedContrast): void => {
      if (this.contrastChange.observed) {
        this.ngZone.run(() => this.contrastChange.emit(resolved));

        return;
      }
      this.hostConfig(session).onContrastChange?.(resolved);
    };

    // The directive makes these three call the latest function. They return
    // values to core, so never wrap them in ngZone.run.
    cfg.onBeforePaste = this.onBeforePaste ?? cfg.onBeforePaste;
    cfg.onError = this.onError ?? cfg.onError;
    cfg.onImageFailure = this.onImageFailure ?? cfg.onImageFailure;

    return cfg;
  }

  ngAfterViewInit(): void {
    this.content.set(this.contentQuery ?? null);
  }

  private saveTargetsAtDestroy: SaveTargets | null = null;

  // Runs before Angular unsubscribes the host's output listeners and before
  // the forms directive swaps the registered CVA callbacks for noops.
  ngOnDestroy(): void {
    const { cvaOnChange, cvaOnTouched } = this;
    const handlersOf = (emitter: EventEmitter<OutputData>): Array<(data: OutputData) => void> =>
      emitter instanceof SaveEmitter ? emitter.liveHandlers() : [];

    this.saveTargetsAtDestroy = {
      dataChange: handlersOf(this.dataChange),
      save: handlersOf(this.save),
      forms: cvaOnChange === undefined
        ? []
        : [(data: OutputData): void => {
          cvaOnChange(data);
          cvaOnTouched?.();
        }],
    };
  }

  /**
   * Reactive callback presence.
   *
   * Callback wiring was decided once, at construction, and in core the presence
   * of a handler IS the semantics: an `onSubmit` makes Enter serialize-and-submit
   * instead of splitting the block, an `onSave` arms the whole change-observation
   * pipeline. A `[config]` swap, an `*ngIf`-gated `(save)` output or a
   * `registerOnChange` from Angular forms arriving after mount therefore needed a
   * `recreateKey` bump — destroying the editor and losing caret and undo history.
   *
   * Diff the wired handlers against what is installed and push genuine flips
   * through the runtime `handlers.set` API, writing `undefined` for a handler
   * that lost its consumer so the change stays reversible. `ngDoCheck` (not an
   * `effect`) because `EventEmitter.observed` and the plain `@Input` transforms
   * are not signals; the comparison is six identity checks against stable
   * wrappers, so an unchanged cycle pushes nothing.
   */
  ngDoCheck(): void {
    const editor = this.liveEditor();

    if (editor === null) {
      return;
    }

    const { session } = this;
    const next = this.liveHandlers();
    const diff = diffLiveHandlers(next, session.installed ?? getConstructedConfig(editor));

    session.installed = next;
    if (diff !== null) {
      editor.handlers.set(diff);
    }
  }

  // ---- Curated imperative facade (delegates to the live instance; no-ops until ready) ----

  /** Serialize the current content. Resolves undefined until the editor is ready. */
  save$(): Promise<OutputData> | undefined {
    return this.instance()?.save();
  }

  /** Ask before an in-app navigation (see `Blok.confirmLeave`). Resolves true until the editor is ready. */
  confirmLeave(): Promise<boolean> {
    return this.instance()?.confirmLeave() ?? Promise.resolve(true);
  }

  /** Move the caret into the editor. */
  focus(atEnd?: boolean): void {
    this.instance()?.focus(atEnd);
  }

  /**
   * Replace the editor content. Resolves undefined until the editor is ready.
   *
   * Safe to mix with a controlled `[data]` input: the rendered document becomes
   * the content baseline once the call lands, so a later `[data]` change back to
   * the previous document still re-renders instead of being deduped against a
   * baseline the editor no longer reflects. Recorded only on the resolved path —
   * a failed render leaves the editor on its previous content.
   * @param data - the document to render
   */
  render(data: OutputData | LooseOutputData): Promise<void> | undefined {
    const editor = this.instance();
    const { session } = this;

    if (editor === null) {
      return undefined;
    }

    return editor.render(data).then(() => this.recordOutOfBand(session, data));
  }

  /** Remove every block. Resolves undefined until the editor is ready. */
  clear(): Promise<void> | undefined {
    const { session } = this;

    return this.instance()?.clear().then(() => this.recordOutOfBand(session, EMPTY_OUTPUT_DATA));
  }

  /**
   * Turn read-only mode on or off, or switch it when called without an argument.
   * A later change of the `readOnly` input wins. Returns undefined until the
   * editor is ready.
   * @param state - the mode to set
   * @returns the mode the editor is in now
   */
  setReadOnly(state?: boolean): Promise<boolean> | undefined {
    const readOnly = this.instance()?.readOnly;

    return readOnly?.set(state ?? !readOnly.isEnabled);
  }

  /**
   * Content the host set by a method: nothing the data effect queued describes
   * the editor any more, and neither does anything it emitted earlier. A later
   * `[data]` set back to one of those must render, not be dismissed as an echo.
   */
  private recordOutOfBand(session: EditorSession, data: EditorData): void {
    session.baseline = data;
    session.pending = null;
    session.emittedEcho.clear();
  }

  private optionSync: { editor: Blok; sync: LiveOptionSync } | null = null;

  private optionSyncOf(editor: Blok): LiveOptionSync {
    if (this.optionSync?.editor !== editor) {
      this.optionSync = { editor, sync: new LiveOptionSync(editor, getConstructedConfig(editor)) };
    }

    return this.optionSync.sync;
  }

  /**
   * Keeps one option of the live editor equal to its input, or to `[config]`
   * and `provideBlok()` while the input is not set.
   * @param key - the option
   * @param own - the input's value
   * @param resend - when to send a value the new editor was already built with
   */
  private syncOption<Key extends LiveOptionKey>(
    key: Key,
    own: () => LiveOptions[Key],
    resend: 'always' | 'input' | 'never'
  ): void {
    const state: { editor: Blok | null } = { editor: null };

    effect(() => {
      const editor = this.liveEditor();
      const input = own();
      const value = input ?? this.layeredOptions()[key];

      if (editor === null) {
        return;
      }

      const isNew = state.editor !== editor;

      const force = isNew && (resend === 'always' || (resend === 'input' && input !== undefined && input !== null));

      state.editor = editor;
      this.optionSyncOf(editor).sync(key, value, force);
    });
  }

  constructor() {
    super();
    this.syncOption('readOnly', this.ownReadOnly, 'always');
    this.syncOption('hideToolbar', this.hideToolbar$, 'input');
    this.syncOption('toolbarPosition', this.toolbarPosition$, 'input');
    this.syncOption('inlineToolbar', this.inlineToolbar$, 'input');
    this.syncOption('theme', this.theme$, 'input');
    this.syncOption('contrast', this.contrast$, 'input');
    this.syncOption('width', this.width$, 'input');
    this.syncOption('placeholder', this.placeholder$, 'input');
    this.syncOption('tokens', this.styleTokens$, 'never');
    // Sending the locale again would reload it and flash the default language.
    this.syncOption('i18n', this.ownI18n, 'never');

    effect(() => {
      const editor = this.liveEditor();

      if (editor && this.autofocus$()) {
        editor.focus();
      }
    });

    // Reactive content. `data` seeds the editor at construction; afterwards a new
    // *content* value re-renders via the public render() API (deep-equal-deduped
    // and serialized, so an unchanged reference — including the editor's own
    // echoed output — is a no-op and never clobbers the caret).
    effect(() => {
      const editor = this.liveEditor();
      const data = this.data$();
      const { session } = this;

      if (editor === null) {
        return;
      }

      const constructed = getConstructedConfig(editor);
      // Changed while the editor booted. Compared strictly: the looser check
      // below does not see every field, such as the cover.
      const changedInBoot = !session.seeded && data !== undefined && !deepEqual(data, constructed.data);

      // Before the `undefined` return: saves made while `data` is still
      // undefined must stay in the echo window.
      if (!session.seeded) {
        session.seeded = true;
        session.baseline = session.baseline ?? constructed.data;
        if (!changedInBoot) {
          return;
        }
      }

      if (data === undefined) {
        return;
      }

      // While a render is on its way, the editor is about to show THAT document.
      const shown = session.pending === null ? session.baseline : session.pending.data;
      const isReset = data !== null && data === this.formReset;

      this.formReset = undefined;

      // `equalsOutputData`, not deepEqual: a host may hand back a saved document
      // with a fresh `time` or without ids, and rendering it would move the caret.
      if (!changedInBoot && shown !== undefined && equalsOutputData(data, shown)) {
        return;
      }

      if (session.pending === null && !isReset && session.emittedEcho.matches(data)) {
        return;
      }

      // The sync service owns a shared document and render() refuses to replace
      // it. Read from the constructed config: `collaboration` is fixed at mount,
      // so a host that drops the key still drives a shared document.
      const { collaboration } = constructed;

      if (collaboration !== undefined) {
        if (!session.collaborationWarned) {
          session.collaborationWarned = true;
          console.warn(collaborationDataIgnoredMessage(collaboration.doc));
        }

        return;
      }

      // External content takes over: a later return to an earlier save must render.
      session.emittedEcho.clear();

      const pending = { data };

      session.pending = pending;
      session.renderChain = session.renderChain
        // A render queued behind a slow one may run after this editor was
        // destroyed or replaced; it must not reach the dead editor.
        .then(async () => {
          if (this.instance() !== editor) {
            return;
          }
          await editor.render(toRenderableData(data));
          session.baseline = data;
        })
        // Not rethrown, so the next queued render still runs. The baseline did not move.
        .catch((error: unknown) => {
          // A render cut short by destroying its editor is not a failure.
          if (this.instance() === editor) {
            console.error('[Blok] Rendering `data` failed.', error);
          }
        })
        .then(() => {
          // A newer render clears its own marker.
          if (session.pending === pending) {
            session.pending = null;
          }
        });
    });

    // Emit `ready` once per editor, after `instance()` is populated so a consumer
    // reading the component/ref instance inside the handler sees it.
    effect(() => {
      const editor = this.instance();

      if (editor && editor !== this.lastReadyInstance) {
        this.lastReadyInstance = editor;
        this.ready.emit(editor);
      }
    });

    // Subscribe to the editor's rendered-lifecycle events once it exists (gated on
    // the outputs being observed). `onCleanup` unsubscribes when the instance is
    // replaced or the component is destroyed.
    effect((onCleanup) => {
      const editor = this.instance();

      if (!editor) {
        return;
      }

      const handlers: Array<[string, (payload?: unknown) => void]> = [];

      if (this.blocksRendered.observed) {
        const handler = (payload?: unknown): void =>
          this.ngZone.run(() => this.blocksRendered.emit(payload as BlocksRenderedPayload));

        editor.on('blocks:rendered', handler);
        handlers.push(['blocks:rendered', handler]);
      }

      if (this.blockRendered.observed) {
        const handler = (payload?: unknown): void =>
          this.ngZone.run(() => this.blockRendered.emit(payload as BlockRenderedPayload));

        editor.on('block:rendered', handler);
        handlers.push(['block:rendered', handler]);
      }

      onCleanup(() => {
        for (const [name, handler] of handlers) {
          safeOff(editor, name, handler);
        }
      });
    });
  }

  // ---- ControlValueAccessor (optional forms integration) ----

  /** Seeds/renders an externally-set form value through the same dedup machinery. */
  writeValue(value: OutputData | LooseOutputData | null): void {
    if (value !== null && value !== undefined) {
      this.formReset = this.formWrites.has(value) ? value : undefined;
      if (!this.emittedDocuments.has(value)) {
        this.formWrites.add(value);
      }
    }
    this.data$.set(value ?? undefined);
  }

  registerOnChange(fn: (data: OutputData) => void): void {
    this.cvaOnChange = fn;
    // The template is not refreshed when only the bound control changes.
    if (this.isCurrent(this.session)) {
      this.session.host.onFormChange = fn;
    }
  }

  registerOnTouched(fn: () => void): void {
    this.cvaOnTouched = fn;
  }

  /** A disabled control makes the editor read-only. An enabled one leaves `readOnly` as it is set. */
  setDisabledState(isDisabled: boolean): void {
    this.formDisabled$.set(isDisabled);
  }
}
