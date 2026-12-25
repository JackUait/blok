/**
 * Builds Angular + RxJS as local browser-ESM vendor files for the Angular
 * adapter Playwright E2E fixture (`test/playwright/fixtures/angular-test.html`).
 *
 * Like `build-react-vendor.mjs`, this exists because the E2E fixture is a static
 * HTML page loaded by `npx serve` with an import map — it has no bundler, and CI
 * cannot reach a CDN. Each Angular package is bundled separately with its peer
 * Angular packages (+ rxjs + tslib) marked EXTERNAL, so the import map wires
 * every consumer to a SINGLE shared `@angular/core` (and rxjs) instance — Angular
 * breaks badly if `@angular/core` is duplicated.
 *
 * The adapter ships partial-Ivy (`ɵɵngDeclareComponent`); loading
 * `@angular/compiler` in the fixture lets Angular's runtime linker finalize the
 * declarations on first use (JIT), so no app-level build step is needed.
 *
 * Output: test/playwright/fixtures/vendor/angular/*.mjs
 */

import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';
import { mkdirSync, rmSync } from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.resolve(root, 'test/playwright/fixtures/vendor/angular');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

/**
 * Source of the fixture's standalone Angular app. Embeds `<blok-editor>` driving
 * the REAL Blok core and exercises reactive `[readOnly]` + the `(ready)` /
 * `(dataChange)` outputs. esbuild downlevels the decorators; Angular's runtime
 * JIT linker (with `@angular/compiler` loaded by the page) finalizes both this
 * component and the adapter's partial-Ivy FESM at bootstrap.
 */
const APP_SOURCE = `
import { Component, InjectionToken, ViewChild, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  BlokContentDirective, BlokEditorComponent, BlokTitleComponent, BLOK_BLOCK_CONTEXT,
  createAngularBlock, createAngularInlineTool, injectInlineTool,
} from '@bloklabs/angular';
import { BlokViewComponent } from '@bloklabs/angular/view';
import { Paragraph, Header } from '@bloklabs/core/tools';

@Component({
  selector: 'ng-counter-block',
  standalone: true,
  template: \`
    <span data-blok-testid="counter-value">{{ ctx.data().count }}</span>
    @if (!ctx.readOnly()) {
      <button data-blok-testid="counter-inc" (click)="ctx.commit({ count: ctx.data().count + 1 })">+1</button>
    }
  \`,
})
class NgCounterComponent {
  ctx = inject(BLOK_BLOCK_CONTEXT);
}

const NgCounter = createAngularBlock({
  type: 'ng-counter',
  toolbox: { title: 'Counter', icon: '<svg></svg>' },
  propSchema: { count: { default: 0 } },
  component: NgCounterComponent,
});

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [BlokEditorComponent, BlokTitleComponent],
  template: \`
    <div data-blok-testid="status">{{ status }}</div>
    <button data-blok-testid="toggle-readonly" (click)="readOnly = !readOnly">Toggle Read Only</button>
    @if (withTitle) {
      <button data-blok-testid="toggle-title" (click)="showTitle = !showTitle">Toggle Title</button>
      <div data-blok-testid="title-log">{{ titleLog }}</div>
      <div data-blok-testid="title-area">
        @if (showTitle) {
          <blok-title data-blok-testid="title-host" [editor]="ed.instance()"></blok-title>
        }
        <div data-blok-testid="title-meta">Owner: E2E · Updated today</div>
      </div>
    }
    <div id="editor-host" data-blok-testid="editor-host">
      <blok-editor
        #ed="blok"
        [tools]="tools"
        [data]="data"
        [readOnly]="readOnly"
        [config]="config"
        (ready)="onReady($event)"
        (dataChange)="onData($event)"
      ></blok-editor>
    </div>
    <pre id="output" data-blok-testid="output">{{ output }}</pre>
  \`,
})
class AppComponent {
  status = 'loading';
  readOnly = false;
  // ?title=1 turns the page title on and places it with <blok-title>.
  withTitle = new URLSearchParams(window.location.search).has('title');
  showTitle = true;
  titleLog = '';
  config = this.withTitle ? { pageTitle: { onChange: (title) => { this.titleLog = title; } } } : {};
  output = '';
  tools = { paragraph: { class: Paragraph }, header: { class: Header }, 'ng-counter': { class: NgCounter } };
  data = { blocks: [
    { id: 'block1', type: 'paragraph', data: { text: 'Hello from Angular' } },
    { id: 'counter1', type: 'ng-counter', data: { count: 0 } },
  ] };

  onReady(editor) {
    this.status = 'ready';
    (globalThis as unknown as { __blokEditor?: unknown }).__blokEditor = editor;
  }
  // (dataChange) fires the serialized content on every change batch (the real
  // core onSave -> adapter chain), proving the reactive serialize path E2E.
  onData(d) { this.output = JSON.stringify(d); }
}

const SURFACE = new InjectionToken('SURFACE');
const activeTab = signal(0);

@Component({
  selector: 'ng-box-block',
  standalone: true,
  template: \`
    <span data-blok-testid="box-kind">{{ ctx.block.name }}</span>
    <span data-blok-testid="box-surface">{{ surface }}</span>
    <div #slot></div>
  \`,
})
class NgBoxComponent {
  ctx = inject(BLOK_BLOCK_CONTEXT);
  surface = inject(SURFACE, { optional: true }) ?? 'none';
  @ViewChild('slot') slot;

  ngAfterViewInit() {
    this.ctx.mountChildren(this.slot.nativeElement, (_child, index) => ({ 'data-active': index === activeTab() }));
  }
}

const container = (type) => createAngularBlock({
  type,
  propSchema: { title: { default: '' } },
  component: NgBoxComponent,
  statics: { conversionConfig: { export: 'title', import: 'title' } },
});

const paragraphDoc = (text) => ({ blocks: [{ id: 'p1', type: 'paragraph', data: { text } }] });

// ?page=bindings: a form control, [(data)] with [recreateKey], [config], [blokContent] and a container block.
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [BlokEditorComponent, BlokContentDirective, ReactiveFormsModule],
  providers: [{ provide: SURFACE, useValue: 'host' }],
  template: \`
    <div data-blok-testid="status">{{ readyCount() >= 4 ? 'ready' : 'loading' }}</div>
    <button data-blok-testid="reset" (click)="control.reset()">Reset form</button>
    <button data-blok-testid="recreate" (click)="key.set(key() + 1)">Recreate</button>
    <button data-blok-testid="lock-config" (click)="lock()">Lock with config</button>
    <button data-blok-testid="next-tab" (click)="activeTab.set(1)">Next tab</button>
    <pre data-blok-testid="form-value">{{ formValue() }}</pre>
    <pre data-blok-testid="model-value">{{ modelValue() }}</pre>
    <div data-blok-testid="form-editor">
      <blok-editor [tools]="tools" [formControl]="control" [readOnly]="locked" (ready)="onReady('form', $event)"></blok-editor>
    </div>
    <div data-blok-testid="model-editor">
      <blok-editor
        [tools]="tools"
        [data]="data()"
        (dataChange)="data.set($event)"
        [recreateKey]="key()"
        [config]="config()"
        (blocksRendered)="batches = batches + 1"
        (ready)="onReady('model', $event)"
      ></blok-editor>
    </div>
    <div data-blok-testid="raw-editor">
      <div blokContent [recreateKey]="key()" [config]="rawConfig()" (ready)="onReady('raw', $event)"></div>
    </div>
    <div style="height: 3000px"></div>
    <div data-blok-testid="box-editor">
      <blok-editor [tools]="tools" [data]="boxData" (ready)="onReady('box', $event)"></blok-editor>
    </div>
    <div style="height: 3000px"></div>
  \`,
})
class BindingsComponent {
  readyCount = signal(0);
  activeTab = activeTab;
  batches = 0;
  locked = new URLSearchParams(window.location.search).has('locked');
  key = signal(1);
  tools = { paragraph: { class: Paragraph }, box: container('box'), card: container('card') };
  control = new FormControl(paragraphDoc('Form start'), { nonNullable: true });
  formValue = signal('');
  data = signal(paragraphDoc('Model start'));
  config = signal({ readOnly: false });
  rawConfig = signal({ tools: { paragraph: { class: Paragraph } }, data: paragraphDoc('Raw start') });
  boxData = { blocks: [
    { id: 'b', type: 'box', data: { title: 'T' }, content: ['q', 'r'] },
    { id: 'q', type: 'paragraph', parent: 'b', data: { text: 'First' } },
    { id: 'r', type: 'paragraph', parent: 'b', data: { text: 'Second' } },
  ] };

  constructor() {
    this.control.valueChanges.subscribe((value) => this.formValue.set(JSON.stringify(value)));
  }
  modelValue() { return JSON.stringify(this.data()); }
  lock() {
    this.config.set({ readOnly: true });
    this.rawConfig.set({ ...this.rawConfig(), readOnly: true });
  }
  onReady(name, editor) {
    this.readyCount.set(this.readyCount() + 1);
    const target = globalThis as unknown as { __blokEditors?: Record<string, unknown> };
    target.__blokEditors = { ...target.__blokEditors, [name]: editor };
  }
}

const noteLabel = signal('Angular note');

@Component({
  selector: 'ng-note-block',
  standalone: true,
  template: '<p contenteditable="true" data-blok-testid="note-edit">{{ ctx.data().text }}{{ ctx.config().suffix }}</p>',
})
class NgNoteComponent {
  ctx = inject(BLOK_BLOCK_CONTEXT);
}

@Component({
  selector: 'ng-note-view',
  standalone: true,
  template: '<p data-blok-testid="note-view">{{ ctx.data().text }}</p>',
})
class NgNoteViewComponent {
  ctx = inject(BLOK_BLOCK_CONTEXT);
}

@Component({ selector: 'ng-note-title', standalone: true, template: '{{ label() }}' })
class NgNoteTitleComponent {
  label = noteLabel;
}

const NgNote = createAngularBlock({
  type: 'note',
  toolbox: { title: NgNoteTitleComponent, titleKey: 'ngNote', icon: '<svg></svg>', searchTerms: ['angular'] },
  propSchema: { text: { default: '' } },
  component: NgNoteComponent,
  viewComponent: NgNoteViewComponent,
  // merge takes another block type only when import says where its text goes, and only into an editable field.
  statics: { pasteConfig: { tags: ['HR'] }, conversionConfig: { import: 'text' } },
  onPaste: ({ commit }, event) => commit({ text: 'pasted ' + event.detail.data.tagName }),
  merge: ({ data, commit }, incoming) => commit({ text: data.text + '+' + incoming.text }),
});

@Component({
  selector: 'ng-highlight-icon',
  standalone: true,
  template: '<b data-blok-testid="highlight-icon">{{ tool.active() ? "on" : "off" }}</b>',
})
class NgHighlightIcon {
  tool = injectInlineTool();
}

const NgHighlight = createAngularInlineTool({
  type: 'highlight',
  title: 'Highlight',
  component: NgHighlightIcon,
  mark: { tag: 'mark', className: 'e2e-highlight' },
});

// ?page=features: a block with hooks, a view component and a live title, an inline tool, and <blok-view>.
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [BlokEditorComponent, BlokViewComponent],
  template: \`
    <div data-blok-testid="status">{{ status() }}</div>
    <button data-blok-testid="read-only" (click)="readOnly.set(!readOnly())">Read only</button>
    <button data-blok-testid="suffix" (click)="suffix.set('?')">Suffix</button>
    <button data-blok-testid="rename" (click)="noteLabel.set('Renamed note')">Rename</button>
    <button data-blok-testid="clear" (click)="ed.clear()">Clear</button>
    <div data-blok-testid="editor">
      <blok-editor
        #ed="blok"
        locale="de"
        [tools]="tools()"
        [data]="start"
        [readOnly]="readOnly()"
        (dataChange)="saved.set($event)"
        (ready)="onReady($event)"
      ></blok-editor>
    </div>
    <blok-view data-blok-testid="view" [data]="saved()"></blok-view>
    <blok-view data-blok-testid="plain-view" direction="rtl" [data]="saved()" [classes]="false" [blockIds]="true"></blok-view>
  \`,
})
class FeaturesComponent {
  noteLabel = noteLabel;
  status = signal('loading');
  readOnly = signal(false);
  suffix = signal('!');
  tools = computed(() => ({
    paragraph: { class: Paragraph, inlineToolbar: true },
    note: { class: NgNote, config: { suffix: this.suffix() } },
    highlight: { class: NgHighlight },
  }));
  start = { blocks: [
    { id: 'n1', type: 'note', data: { text: 'note' } },
    { id: 'p1', type: 'paragraph', data: { text: 'Mark this' } },
  ] };
  saved = signal(this.start);

  onReady(editor) {
    this.status.set('ready');
    (globalThis as unknown as { __blokEditors?: Record<string, unknown> }).__blokEditors = { features: editor };
  }
}

const page = new URLSearchParams(window.location.search).get('page');
const pages = { bindings: BindingsComponent, features: FeaturesComponent };

bootstrapApplication(pages[page] ?? AppComponent).catch((err) => {
  const el = document.querySelector('[data-blok-testid="status"]');
  if (el) el.textContent = 'error: ' + (err && err.message ? err.message : String(err));
  console.error(err);
});
`;

const common = {
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"development"', ngDevMode: 'true' },
  legalComments: 'none',
};

// rxjs + tslib are shared singletons too — every Angular bundle externalizes
// them and the import map points at these single copies.
const SHARED = ['rxjs', 'rxjs/operators', 'tslib'];

/** Bundle one package, externalizing the given peers so they stay shared. */
function vendor(entry, outfile, external) {
  return build({
    ...common,
    entryPoints: [entry],
    outfile: path.resolve(outDir, outfile),
    external,
  });
}

await Promise.all([
  // tslib + rxjs: the leaf singletons.
  vendor('tslib', 'tslib.mjs', []),
  vendor('rxjs', 'rxjs.mjs', ['tslib']),
  vendor('rxjs/operators', 'rxjs-operators.mjs', ['rxjs', 'tslib']),

  // @angular/core: depends only on rxjs + tslib.
  vendor('@angular/core', 'core.mjs', [...SHARED]),

  // The rest externalize core (and each other) so all share one core instance.
  vendor('@angular/common', 'common.mjs', ['@angular/core', ...SHARED]),
  // platform-browser pulls @angular/common/http (withHttpTransferCache).
  vendor('@angular/common/http', 'common-http.mjs', ['@angular/core', '@angular/common', ...SHARED]),
  vendor('@angular/compiler', 'compiler.mjs', ['@angular/core', ...SHARED]),
  vendor('@angular/platform-browser', 'platform-browser.mjs', [
    '@angular/core',
    '@angular/common',
    ...SHARED,
  ]),
  vendor('@angular/forms', 'forms.mjs', [
    '@angular/core',
    '@angular/common',
    '@angular/platform-browser',
    ...SHARED,
  ]),

  // zone.js is side-effecting (installs the global Zone). Bundle it as an ESM
  // module the fixture imports first.
  vendor('zone.js', 'zone.mjs', []),

  // The fixture's own standalone app (decorators + inline template). Kept as an
  // esbuild stdin string (like the React vendor bundle) so there is no committed
  // `.ts` fixture for the root tsc/eslint programs to choke on; esbuild downlevels
  // the decorators so the browser can parse it. Angular, the adapter, the core,
  // and the tools all stay external (import-map wired) so the app links against
  // the same shared instances the page already loaded.
  build({
    ...common,
    stdin: { contents: APP_SOURCE, resolveDir: root, loader: 'ts', sourcefile: 'angular-app.ts' },
    outfile: path.resolve(outDir, 'app.mjs'),
    external: [
      '@angular/core',
      '@angular/common',
      '@angular/forms',
      '@angular/platform-browser',
      '@bloklabs/core',
      '@bloklabs/core/tools',
      '@bloklabs/angular',
      '@bloklabs/angular/view',
      ...SHARED,
    ],
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },
  }),
]);

console.log(`Angular vendor bundles written to ${path.relative(root, outDir)}/`);
