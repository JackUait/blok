# @bloklabs/vue

The Vue 3 block editor bindings for [Blok](https://blokeditor.com). Blok is a headless, Notion-like rich text editor whose content is JSON blocks, not HTML.

## Install

```bash
npm install @bloklabs/vue @bloklabs/core
```

`@bloklabs/core` and `vue` are peer dependencies.

## Usage

`<BlokEditor>` is the all-in-one component: it mounts the editor, manages its lifecycle, and takes every editor config option as a prop.

```vue
<script setup lang="ts">
import { BlokEditor } from '@bloklabs/vue';
import { Header, Paragraph, List } from '@bloklabs/core/tools';

const tools = {
  paragraph: Paragraph,
  header: { class: Header, placeholder: 'Enter a heading' },
  list: List,
};
</script>

<template>
  <BlokEditor :tools="tools" />
</template>
```

## Saving

The `save` emit fires with the latest content on every change, so you never have to call `save()` by hand.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { BlokEditor } from '@bloklabs/vue';
import type { OutputData } from '@bloklabs/core';

const data = ref<OutputData>();
</script>

<template>
  <BlokEditor @save="(d: OutputData) => (data = d)" />
  <pre>{{ data?.blocks }}</pre>
</template>
```

### Switching documents

An edit still unsaved at a document switch is saved after `docId` has changed. A handler that reads `docId` then writes the old document under the new id. A `:key` on `<BlokEditor>` alone does not help. Use one of these instead.

Pass the document id as `recreate-key` and listen to `save-with-key`. It fires on every save and names the editor that saved:

```vue
<BlokEditor :recreate-key="docId" :data="docs[docId]" @save-with-key="onSaveWithKey" />
```

```ts
import type { SavedWithKey } from '@bloklabs/vue';

const onSaveWithKey = ({ data, recreateKey }: SavedWithKey) => put(String(recreateKey), data);
```

`useBlok` has the same callback in its config:

```ts
const editor = useBlok(() => ({ data: docs[docId.value], onSaveWithKey }), docId);
```

Or give each document its own `save` handler. It works with `:key` and with `:recreate-key`:

```vue
<BlokEditor :key="docId" :data="docs[docId]" :onSave="saveTo(docId)" />
```

```ts
const saveTo = (id: string) => (data: OutputData) => put(id, data);
```

You need only one of them. If you use both, `save` runs first. `recreateKey` is `undefined` when the editor has no `recreate-key`. Vue does not show a component its own `:key`, so set `recreate-key` too if you use `:key` and need `recreateKey`.

## Page title

`BlokTitle` puts the page title in a place you choose, such as above your own page metadata. The editor needs `pageTitle` set: `BlokTitle` only moves the title. When `BlokTitle` unmounts, the title goes back above the first block.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { BlokEditor, BlokTitle } from '@bloklabs/vue';

const editorRef = ref<InstanceType<typeof BlokEditor> | null>(null);
</script>

<template>
  <BlokTitle :editor="editorRef?.instance ?? null" />
  <PageMetadata />
  <BlokEditor ref="editorRef" :page-title="true" />
</template>
```

## Editor handle

A template ref on `BlokEditor` gives `instance`, `save()`, `confirmLeave()`, `focus()`, `render(data)`, `clear()` and `setReadOnly(state?)`. Call `setReadOnly()` without a state to switch it.

## Language

Set `locale` to change the language of the editor. It is short for `i18n.locale` and works on a running editor.

```vue
<BlokEditor locale="de" />
```

## Show a document without an editor

`BlokView` shows a saved document and loads no editor. It also renders on a server.

```vue
<script setup lang="ts">
import { BlokView } from '@bloklabs/vue/view';
import '@bloklabs/core/view.css';
</script>

<template>
  <BlokView :data="article" />
</template>
```

`useBlokView(data, options?)` does the same with no `<div>` around it, for example inside a `<label>`. Use its result as `<component :is="content" />`.

`getDirection(locale)` and `normalizeLocale(tag)` come from `@bloklabs/vue/view` too.

## Your own blocks

`setup` gets the block and returns a render function. `config` holds the options from your `tools` map. A changed option reaches a mounted block, and a function in it is always the one you pass now.

```ts
import { h } from 'vue';
import { createVueBlock } from '@bloklabs/vue';

export const Rating = createVueBlock<{ stars: number }, { max: number }>({
  type: 'rating',
  propSchema: { stars: { default: 0 } },
  toolbox: { title: 'Rating', icon: h(StarIcon) },
  setup: ({ data, commit, config }) => () =>
    h('input', {
      type: 'range',
      max: config.value.max ?? 5,
      value: data.value.stars,
      onChange: (event: Event) => commit({ stars: Number((event.target as HTMLInputElement).value) }),
    }),
  viewSetup: ({ data }) => () => h('span', `${data.value.stars} stars`),
  confirmDelete: () => window.confirm('Delete this rating?'),
});
```

- `viewSetup` draws the block while the editor is read-only. Without it, `setup` stays and `readOnly.value` changes.
- `toolbox` takes a vnode or a component for `icon` and `title`. A component as the title stays live, so it can follow your own i18n. Set `titleKey` with it, for search.
- These hooks of a block tool are part of the spec: `onPaste`, `merge`, `validate`, `renderSettings`, `getContentOffset`, `onNavigationEscape`, `pageHeaderActions`, `confirmDelete`, `contentBlockIds` and `isLocked`. Each gets `{ data, commit, block, api, readOnly, config }` first, then what the editor passes.
- `onPaste` needs `statics.pasteConfig`, which names the tags, files or patterns to take.

## Your own inline tools

`mark` describes the format as data. It gives the action, the active state and the sanitizer rules.

```ts
import { h } from 'vue';
import { createVueInlineTool } from '@bloklabs/vue';

export const Highlight = createVueInlineTool({
  type: 'highlight',
  title: 'Highlight',
  mark: { tag: 'span', className: 'highlight' },
  setup: ({ active }) => () => h(HighlightIcon, { active: active.value }),
});
```

Any component inside the icon can call `useInlineTool()` for the same `active`, `config`, `api` and `mark`. Use `surround` and `checkState` when a mark is not enough, and `statics` for `describe`, `allowCaretShortcut`, `replacesToolbar`, `tetheredMenu`, `nativeCaretShortcut` and `hydrate`.

## Also exported

- `useBlok(config, recreateKey?)` — the composable behind the component. Returns a `Ref<Blok | null>`.
- `BlokContent` — the mount-point element, if you want to wire the composable yourself.
- `BlokTitle` — places the page title in your own layout.
- `Breadcrumbs` — the breadcrumb bar, kept in step with its props.
- `useBlokReady(options?)` — a boolean ref: true once the editors on the page, or inside one element, are ready.
- `useBlokInstance()` — the editor a component is rendered inside, as a ref. Use it in your own blocks.
- `useBlocks(editor)` — a reactive snapshot of the block tree plus a manipulation API.
- `createVueBlock` — author block tools as Vue components. See below.
- `createVueInlineTool` / `useInlineTool` — author inline tools whose icon is drawn by Vue. See below.
- `provideBlok` / `useBlokDefaults` — share default editor config through provide/inject.

## Docs

- [Quick start](https://blokeditor.com/docs/quick-start?framework=vue)
- [`BlokEditor` reference](https://blokeditor.com/docs/blok-editor?framework=vue)
- [`useBlocks` reference](https://blokeditor.com/docs/use-blocks?framework=vue)

Licensed under Apache-2.0.
