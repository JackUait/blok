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

If you save in `onSave`, take the id from its third argument. The last save of a closed editor can arrive after `id` changed:

```svelte
<BlokEditor data={docs[id]} recreateKey={id} onSave={(data, api, { recreateKey }) => put(recreateKey, data)} />
```

Prefer this to `{#key id}`. With `{#key}`, the last edit of the old document goes to `onSave` only, because your variable already holds the next document by then. The same is true when you close an editor by clearing the object that holds its document.

`bind:this` gives `instance()`, `focus()`, `save()`, `render()`, `clear()`, `setReadOnly()` and `confirmLeave()`.

With TypeScript, `BlokEditor` is a type too: `let ed = $state<BlokEditor>()`.

On a server, `BlokEditor` renders an empty `<div>` and the editor starts in the browser. Use `BlokView` to have the content in the first HTML.

An option that you take away goes back to its default. `placeholder` is the exception: it keeps its last text, and `false` clears it.

## Your own blocks

`createSvelteBlock` turns a component into a block tool.

```svelte
<!-- Callout.svelte -->
<script>
  let { data, commit, readOnly } = $props();
</script>

<input value={data.text} {readOnly} oninput={(event) => commit({ text: event.currentTarget.value })} />
```

```js
import { createSvelteBlock } from '@bloklabs/svelte';
import Callout from './Callout.svelte';

export const CalloutTool = createSvelteBlock({
  type: 'callout',
  toolbox: { title: 'Callout', icon: '<svg></svg>' },
  propSchema: { text: { default: '' } },
  component: Callout,
});
```

- The component gets `data`, `commit`, `block`, `api`, `readOnly`, `config`, `BlockChildren` and `toolbarAnchor`.
- `commit(patch)` is the only way to write data. To edit a list, commit a changed copy: `commit({ items: [...data.items, item] })`. Do not keep `data` in a `$state` of your own: undo would not reach it.
- `config` holds the tool's options from your `tools` map. New options reach mounted blocks.
- `<BlockChildren />` is the place for child blocks. Its `childAttributes` and `childContentAttributes` mark each child.
- `{@attach toolbarAnchor}` names the element the block toolbar centers on.
- `viewComponent` draws the block while the editor is read-only.
- The toolbox `icon` and `title` can be components. A title stays live, so it can follow your own i18n.
- `statics` takes the static members of core's tools, such as `ownsChildren`, `conversionConfig` and `pasteConfig`.
- `onCreated` runs once for a new block, after its children are in place. `onMounted` runs for every block.
- `onPaste`, `merge`, `validate`, `renderSettings`, `getContentOffset`, `onNavigationEscape`, `pageHeaderActions`, `confirmDelete`, `contentBlockIds` and `isLocked` are core's hooks. Each gets `{ data, commit, block, api, readOnly, config }` first, then core's arguments.

## Your own inline tools

`createSvelteInlineTool` makes a tool for the inline toolbar. A `mark` gives it the action, the active state and the sanitizer rules.

```js
import { createSvelteInlineTool } from '@bloklabs/svelte';
import HighlightIcon from './HighlightIcon.svelte';

export const Highlight = createSvelteInlineTool({
  type: 'highlight',
  title: 'Highlight',
  component: HighlightIcon,
  mark: { tag: 'mark', className: 'highlight' },
});
```

The icon gets `active` and `config` as props. `useInlineTool()` gives it, and any component inside it, `active`, `config`, `api` and the `mark` operations. Read them as `tool.active`; do not destructure the result.

## Also exported

- `useBlok(() => config, () => recreateKey?)`: the editor without the component. `blok.current` is the editor or null. Show it with `<BlokContent editor={blok.current} />` or `<div {@attach blok.attach}></div>`.
- `BlokTitle`: the page title in a place you choose.
- `Breadcrumbs`: a breadcrumb bar.
- `BlokView`: a saved document without an editor. Works in SSR. Its styles are in `@bloklabs/core/view.css`. For the blocks without its `<div>`, use `{@html blocksToHtml(doc)}` with `blocksToHtml` from `@bloklabs/core/view`.
- `provideBlok(defaults)`: defaults for every editor below a component.
- `useBlocks(() => editor)`: a reactive view of the block tree.
- `useBlokInstance()`: the editor a component is inside.
- `useBlokReady({ within })`: whether the editors in a part of the page are ready.

## Docs

The full documentation is at [blokeditor.com/docs](https://blokeditor.com/docs).

## License

Apache-2.0
