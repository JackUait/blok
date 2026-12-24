# @bloklabs/angular

The Angular block editor bindings for [Blok](https://blokeditor.com). Blok is a headless, Notion-like rich text editor whose content is JSON blocks, not HTML.

## Install

```bash
npm install @bloklabs/angular @bloklabs/core
```

`@bloklabs/core` and `@angular/core` / `@angular/common` / `@angular/forms` are peer dependencies.

## Usage

`BlokEditorComponent` is a standalone component: it mounts the editor, manages its lifecycle, and takes the editor config as inputs. Options without an input of their own go in `[config]`.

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

These options update the open editor, both as inputs and inside `[config]`: `readOnly`, `theme`, `contrast`, `width`, `placeholder`, `hideToolbar`, `toolbarPosition`, `inlineToolbar`, `i18n`, the style tokens (`[styleTokens]`, or `style.tokens` in `[config]`) and the callbacks. `[data]` updates it too, but `data` inside `[config]` is read once.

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

When `[recreateKey]` changes, the old editor saves its last edit once more. `(save)` fires for it after your component already moved on to the next document. To save each document under its own id, use `onSave` in `[config]` and create the config per document. The old editor keeps the function it was opened with. This works when `(save)`, `(dataChange)` and form bindings are not used.

The component also implements `ControlValueAccessor`, so it works with `[(ngModel)]` and reactive forms.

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
- `createAngularBlock` — author block tools as Angular components.
- `provideBlok` / `BLOK_DEFAULT_CONFIG` — share default editor config through DI.

## Docs

- [Quick start](https://blokeditor.com/docs/quick-start?framework=angular)
- [`BlokEditor` reference](https://blokeditor.com/docs/blok-editor?framework=angular)
- [`useBlocks` reference](https://blokeditor.com/docs/use-blocks?framework=angular)

Licensed under Apache-2.0.
