# @bloklabs/angular

The Angular block editor bindings for [Blok](https://blokeditor.com). Blok is a headless, Notion-like rich text editor whose content is JSON blocks, not HTML.

## Install

```bash
npm install @bloklabs/angular @bloklabs/core
```

`@bloklabs/core` and `@angular/core` / `@angular/common` / `@angular/forms` are peer dependencies.

## Usage

`BlokEditorComponent` is a standalone component: it mounts the editor, manages its lifecycle, and takes the editor config as inputs. Every config option has an input or an output. `[config]` takes a whole config object, for a config that you build in code; an input wins over it.

```typescript
import { Component } from '@angular/core';
import { BlokEditorComponent } from '@bloklabs/angular';
import { Header, Paragraph, List } from '@bloklabs/core/tools';

@Component({
  selector: 'app-editor',
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [tools]="tools" />`,
})
export class EditorComponent {
  tools = {
    paragraph: Paragraph,
    header: { class: Header, placeholder: 'Enter a heading' },
    list: List,
  };
}
```

## Changing options later

These options update the open editor, both as inputs and inside `[config]`: `readOnly`, `theme`, `contrast`, `width`, `placeholder`, `hideToolbar`, `toolbarPosition`, `inlineToolbar`, `i18n`, `tools` (see below), the style tokens (`[styleTokens]`, or `style.tokens` in `[config]`) and the callbacks. `[data]` updates it too, but `data` inside `[config]` is read once.

Take a theme, contrast, width, toolbar or style tokens option away (`undefined`) and it goes back to the value of `provideBlok()`, or to the default. Without a value in `provideBlok()`, `placeholder` keeps its last text; pass `false` to clear it. While more than one editor is open, the page keeps its last light or dark look when `theme` goes back to `auto`; pass `light` or `dark` to change it.

`[locale]` changes the language and keeps the messages of `i18n`. It is only an input: in `[config]`, write `i18n.locale`.

Of `tools`, the open editor takes a changed tool config and a changed `toolbox` setting. Functions in a tool config are always the latest ones. Blocks made with `createAngularBlock` show a changed value at once. Other tools get changed values only in a new editor. Adding or removing a tool needs a new editor too.

Every other option is read when the editor is built. Change `[recreateKey]` to build a new editor.

## Saving

The `(save)` output fires with the latest content on every change, so you never have to call `save()` by hand.

```typescript
import type { OutputData } from '@bloklabs/core';

// template: <blok-editor [tools]="tools" (save)="onSave($event)" />
onSave(data: OutputData) {
  console.log(data.blocks);
}
```

The component also implements `ControlValueAccessor`, so it works with `[(ngModel)]` and reactive forms.

### Switching documents

An edit still unsaved at a document switch is saved after your component has moved on. A `(save)` handler that reads the current document id then writes the old document under the new id. This also happens when `@for` or `@if` replaces the whole editor.

Set `[recreateKey]` to the document id and listen to `(saveWithKey)`. It fires with every save and names the editor that saved:

```typescript
import type { SavedWithKey } from '@bloklabs/angular';

// template: <blok-editor [data]="docs[docId]" [recreateKey]="docId" (saveWithKey)="onSave($event)" />
onSave({ data, recreateKey }: SavedWithKey) {
  this.put(String(recreateKey), data);
}
```

`[blokContent]` has the same `[recreateKey]` and `(saveWithKey)`.

`onSave` in `[config]` or `provideBlok()` gets `(data, api)` and no key. To use it here, give each document its own config, with a handler made for its id. Change it together with `[recreateKey]`: the old editor keeps the handler it had.

```typescript
// template: <div blokContent [config]="config" [recreateKey]="docId"></div>
open(id: string) {
  this.docId = id;
  this.config = { data: this.docs[id], onSave: (data: OutputData) => this.put(id, data) };
}
```

`<blok-editor>` calls `onSave` from the config only when `(save)`, `(saveWithKey)`, `(dataChange)` and form bindings are not used. `[blokContent]` calls both: `onSave` first, then `(saveWithKey)`.

## Methods

Get the component with `#ed="blok"` or `@ViewChild`:

- `instance()`: the core editor, or `null` until it is ready.
- `render(data)`: shows another document.
- `clear()`: removes every block.
- `setReadOnly(state)`: turns read-only mode on or off. Without an argument it switches the mode.
- `focus(atEnd?)`, `save$()`, `confirmLeave()`.

## Your own blocks

`createAngularBlock` makes a tool from a standalone component. The component reads the block through `inject(BLOK_BLOCK_CONTEXT)`: `data()`, `config()` and `readOnly()` are signals, and `commit()` is the only way to write.

```typescript
import { Component, inject } from '@angular/core';
import { BLOK_BLOCK_CONTEXT, createAngularBlock, type AngularBlockRenderContext } from '@bloklabs/angular';

type NoteData = { text: string };
type NoteConfig = { placeholder: string };

@Component({
  selector: 'app-note',
  standalone: true,
  template: `
    <textarea
      [value]="ctx.data().text"
      [placeholder]="ctx.config().placeholder ?? ''"
      [readOnly]="ctx.readOnly()"
      (input)="ctx.commit({ text: $any($event.target).value })"
    ></textarea>
  `,
})
export class NoteComponent {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<NoteData, NoteConfig>;
}

export const Note = createAngularBlock<NoteData, NoteConfig>({
  type: 'note',
  toolbox: { title: 'Note', icon: '<svg>…</svg>' },
  propSchema: { text: { default: '' } },
  component: NoteComponent,
  merge: ({ data, commit }, next) => commit({ text: data.text + (next.text ?? '') }),
});
```

- `viewComponent` draws the block instead of `component` while the editor is read-only.
- `toolbox.icon` and `toolbox.title` can be a component or a `TemplateRef`. An icon is drawn once. A title stays live, so it can follow your own translations. Set `titleKey` with it. A `toolbox` setting in `tools` keeps it, unless that setting has its own `title` or `titleKey`.
- `onPaste`, `merge`, `validate`, `renderSettings`, `getContentOffset`, `onNavigationEscape`, `pageHeaderActions`, `confirmDelete`, `contentBlockIds` and `isLocked` are the hooks of a core tool. Each gets `{ data, commit, block, api, readOnly, config }` first, as plain values, and then what core passes. Leave out a hook you do not need: core checks whether it is there.
- `statics` holds what core reads off the class, such as `pasteConfig` and `conversionConfig`.

## Your own inline tools

`createAngularInlineTool` makes a tool for the toolbar over selected text. Its component is the icon.

```typescript
import { Component } from '@angular/core';
import { createAngularInlineTool, injectInlineTool } from '@bloklabs/angular';

@Component({
  selector: 'app-highlight-icon',
  standalone: true,
  template: `<span [class.on]="tool.active()">H</span>`,
})
export class HighlightIcon {
  readonly tool = injectInlineTool();
}

export const Highlight = createAngularInlineTool({
  type: 'highlight',
  title: 'Highlight',
  shortcut: 'CMD+SHIFT+H',
  component: HighlightIcon,
  mark: { tag: 'mark', className: 'highlight' },
});
```

`mark` gives the action, the active state and the sanitizer rules. Use `surround`, `checkState` and `sanitize` to do one of these yourself.

## Showing a document without an editor

`<blok-view>` draws a saved document. It is much lighter than a read-only editor and works on the server.

```typescript
import { BlokViewComponent } from '@bloklabs/angular';
import '@bloklabs/core/view.css';

// template: <blok-view [data]="article" />
```

Set `[classes]="false"` for plain markup without the CSS file.

## Page title

`<blok-title>` puts the page title in a place you choose, such as above your own page metadata. The editor needs `pageTitle` set: `<blok-title>` only moves the title. When `<blok-title>` is destroyed, the title goes back above the first block.

```html
<!-- imports: [BlokEditorComponent, BlokTitleComponent] -->
<blok-title [editor]="ed.instance()"></blok-title>
<app-page-metadata></app-page-metadata>
<blok-editor #ed="blok" [config]="{ pageTitle: true }"></blok-editor>
```

## Also exported

- `BlokContentDirective` (`[blokContent]`) — the mount point, if you drive the editor yourself.
- `BlokTitleComponent` (`<blok-title>`) — places the page title in your own layout.
- `injectBlocks()` — a reactive snapshot of the block tree plus a manipulation API.
- `injectBlokInstance()` and `injectBlokReady()` — the editor around a component, and when it is ready.
- `getDirection(locale)` and `normalizeLocale(tag)` — for `dir` on your page, and for a tag such as `ru-RU`.
- `provideBlok` / `BLOK_DEFAULT_CONFIG` — share default editor config through DI.

## Docs

- [Quick start](https://blokeditor.com/docs/quick-start?framework=angular)
- [`BlokEditor` reference](https://blokeditor.com/docs/blok-editor?framework=angular)
- [`useBlocks` reference](https://blokeditor.com/docs/use-blocks?framework=angular)

Licensed under Apache-2.0.
