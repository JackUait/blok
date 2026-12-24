# @bloklabs/svelte

The Svelte 5 bindings for [Blok](https://blokeditor.com). Blok is a headless, Notion-like rich text editor whose content is JSON blocks, not HTML.

## Install

```bash
npm install @bloklabs/svelte @bloklabs/core
```

`@bloklabs/core` and `svelte` (5.29 or newer) are peer dependencies.

## Usage

`<BlokEditor>` is the whole editor in one component. It takes every editor config option as a prop.

```svelte
<script>
  import { BlokEditor } from '@bloklabs/svelte';
  import { Header, List, Paragraph } from '@bloklabs/core/tools';

  let doc = $state.raw({ blocks: [] });
  const tools = { paragraph: Paragraph, header: Header, list: List };
</script>

<BlokEditor bind:data={doc} {tools} theme="auto" />
```

`bind:data` is written after every edit. Hold the document in `$state.raw`: a deep `$state` works too, but it wraps the whole document in proxies.

`BlokEditor` always listens for saves, so the editor serializes the document after each edit. With `useBlok` that happens only when you pass `onSave`.

Change `recreateKey` to swap in a new editor, for example for another document:

```svelte
<BlokEditor bind:data={docs[id]} recreateKey={id} />
```

If you use `{#key id}` with one variable for all documents, the last edit of the old document goes to `onSave` only. Your variable already holds the next document by then.

`bind:this` gives `instance()`, `focus()`, `save()`, `render()`, `clear()`, `setReadOnly()` and `confirmLeave()`.

## Also exported

- `useBlok(() => config, () => recreateKey?)`: the editor without the component. `blok.current` is the editor or null. Show it with `<BlokContent editor={blok.current} />` or `<div {@attach blok.attach}></div>`.
- `BlokTitle`: the page title in a place you choose.
- `Breadcrumbs`: a breadcrumb bar.
- `BlokView`: a saved document without an editor. Works in SSR.
- `provideBlok(defaults)`: defaults for every editor below a component.
- `useBlocks(() => editor)`: a reactive view of the block tree.
- `useBlokInstance()`: the editor a component is inside.
- `useBlokReady({ within })`: whether the editors in a part of the page are ready.

## Docs

The full documentation is at [blokeditor.com/docs](https://blokeditor.com/docs).

## License

Apache-2.0
