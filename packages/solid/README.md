# @bloklabs/solid

The Solid bindings for [Blok](https://blokeditor.com). Blok is a headless, Notion-like rich text editor whose content is JSON blocks, not HTML.

The package has two entries with the same names:

| Your Solid version | Import from |
|---|---|
| Solid 2 | `@bloklabs/solid` |
| Solid 1.9, also with SolidStart | `@bloklabs/solid/solid1` |

The examples below are for Solid 2. [Solid 1.9](#solid-19) has its own section.

## Install

```bash
npm install @bloklabs/solid @bloklabs/core
```

`@bloklabs/core`, `solid-js` and `@solidjs/web` are peer dependencies. Solid 1.9 does not need `@solidjs/web`.

## Usage

`<BlokEditor>` is the whole editor in one component. It takes every editor config option as a prop. Other props, such as `class` and `id`, go on its `<div>`.

```tsx
import { createSignal, createStore, Show } from 'solid-js';
import { BlokEditor } from '@bloklabs/solid';
import { Header, List, Paragraph } from '@bloklabs/core/tools';
import type { OutputData } from '@bloklabs/core';

const tools = { paragraph: Paragraph, header: Header, list: List };

export function Documents() {
  const [id, setId] = createSignal('intro');
  const [docs, setDocs] = createStore<Record<string, OutputData>>({
    intro: { blocks: [] },
    notes: { blocks: [] },
  });

  return (
    <>
      <button onClick={() => setId('intro')}>Intro</button>
      <button onClick={() => setId('notes')}>Notes</button>
      <Show when={id()} keyed>
        {(docId) => (
          <BlokEditor
            tools={tools}
            data={docs[docId]}
            onSave={(doc) => setDocs((all) => { all[docId] = doc; })}
          />
        )}
      </Show>
    </>
  );
}
```

With a keyed `<Show>`, each document has an editor of its own. The last edit of the old document is saved under its own id, because `docId` does not change.

`BlokEditor` adds no tools. Register `paragraph` at least: it is the default block.

## The document

- `data` is the document to show. New data is drawn in the same editor. A save that comes back through `data` is not drawn again.
- `onSave` gets the document after each edit. The editor serializes the document only when you pass `onSave`.
- `undefined` means no document was given. `null` clears the editor.

For one document, a signal is enough:

```tsx
const [doc, setDoc] = createSignal<OutputData>({ blocks: [] });

<BlokEditor tools={tools} data={doc()} onSave={setDoc} />
```

### Switch documents without a keyed Show

Change `recreateKey` to swap in a new editor. Take the id from the third argument of `onSave`:

```tsx
<BlokEditor
  tools={tools}
  recreateKey={id()}
  data={docs[id()]}
  onSave={(doc, _api, info) => save(info.recreateKey as string, doc)}
/>
```

The key must be a stable value, such as an id, a string or a counter. Do not write an object or array inline: Solid builds it again on each read, so any config or data change would recreate the editor.

`info.recreateKey` is the key of the editor that made the save. Do not use `id()` in this handler. The old editor saves its last edit after `id` changed, so `id()` is already the next document.

## Change settings

Most settings reach the open editor when they change: `readOnly`, `theme`, `contrast`, `width`, `placeholder`, `hideToolbar`, `toolbarPosition`, `inlineToolbar`, `i18n`, `style.tokens`, the callbacks and the config of your tools.

Set `theme`, `contrast`, `width`, `hideToolbar`, `toolbarPosition`, `inlineToolbar` or `style.tokens` to `undefined` and it goes back to the value of `BlokProvider`, or to the default. `placeholder` keeps its last text; pass `false` to clear it.

## The editor instance

`ref` gives `instance()`, `focus()`, `save()`, `render()`, `clear()`, `setReadOnly()` and `confirmLeave()`. You can call them before the editor is ready.

```tsx
import type { BlokEditorHandle } from '@bloklabs/solid';

const [editor, setEditor] = createSignal<BlokEditorHandle>();

<BlokEditor ref={setEditor} tools={tools} />
<button onClick={() => editor()?.focus()}>Write</button>
```

`instance()` is the `Blok` object, or null while the editor is not ready. It is reactive. `onReady` gets the same object, once per editor.

`createBlok` makes the editor without the component. Pass the config as a function, so changes reach the editor:

```tsx
import { BlokContent, createBlok } from '@bloklabs/solid';

const editor = createBlok(() => ({ tools, readOnly: locked() }), () => id());

<BlokContent editor={editor()} />
```

The second argument is optional. When its value changes, a new editor replaces the old one.

## Your own blocks

`createSolidBlock` turns a component into a block tool.

```tsx
import { createSolidBlock } from '@bloklabs/solid';
import type { SolidBlockRenderProps } from '@bloklabs/solid';

interface CalloutData {
  text: string;
}

function Callout(props: SolidBlockRenderProps<CalloutData>) {
  return (
    <input
      value={props.data.text}
      readonly={props.readOnly}
      onInput={(event) => props.commit({ text: event.currentTarget.value })}
    />
  );
}

export const CalloutTool = createSolidBlock<CalloutData>({
  type: 'callout',
  toolbox: { title: 'Callout', icon: '<svg></svg>' },
  propSchema: { text: { default: '' } },
  component: Callout,
});
```

- The component gets `data`, `commit`, `block`, `api`, `readOnly`, `config`, `BlockChildren` and `toolbarAnchorRef`.
- `commit(patch)` is the only way to write data. To edit a list, commit a changed copy: `props.commit({ items: [...props.data.items, item] })`. Do not keep `data` in a signal of your own: undo would not reach it.
- `config` holds the tool's options from your `tools` map. New options reach mounted blocks.
- `<props.BlockChildren />` is the place for child blocks. Its `childAttributes` and `childContentAttributes` mark each child.
- `ref={props.toolbarAnchorRef}` names the element the block toolbar centers on.
- `viewComponent` draws the block while the editor is read-only.
- The toolbox `icon` and `title` can be components. A title stays live, so it can follow your own i18n.
- `statics` takes the static members of core's tools, such as `ownsChildren`, `conversionConfig` and `pasteConfig`.
- `onCreated` runs once for a new block, after its children are in place. `onMounted` runs for every block.
- `onPaste`, `merge`, `validate`, `renderSettings`, `getContentOffset`, `onNavigationEscape`, `pageHeaderActions`, `confirmDelete`, `contentBlockIds` and `isLocked` are core's hooks. Each gets `{ data, commit, block, api, readOnly, config }` first, then core's arguments.

A block sees the contexts above `BlokEditor` or `BlokContent`. If a block component throws, the error goes to the console and that block stays empty. The other blocks keep working.

## Your own inline tools

`createSolidInlineTool` makes a tool for the inline toolbar. A `mark` gives it the action, the active state and the sanitizer rules.

```tsx
import { createSolidInlineTool } from '@bloklabs/solid';

export const Highlight = createSolidInlineTool({
  type: 'highlight',
  title: 'Highlight',
  component: HighlightIcon,
  mark: { tag: 'mark', className: 'highlight' },
});
```

The icon gets `active` and `config` as props. `useInlineTool()` gives it, and any component inside it, `active`, `config`, `api` and the `mark` operations. Read them as `tool.active`. Do not destructure the result.

## Read and change blocks

`useBlocks` is a reactive view of the block tree. It also has the methods to change it.

```tsx
import { useBlocks } from '@bloklabs/solid';

const blocks = useBlocks(() => editor()?.instance() ?? null);

<p>{blocks.getChildren(null).length} blocks</p>
<button onClick={() => blocks.insert({ type: 'paragraph', position: 'end' })}>Add</button>
```

Pass `{ within: () => blockId }` to follow one block and what is inside it. In a block component, `useBlokInstance()` gives the editor: `useBlocks(useBlokInstance(), { within: () => props.block.id })`.

`useBlokReady({ within: () => element })` tells whether the editors in a part of the page are ready. It returns an accessor.

## Defaults for many editors

```tsx
import { BlokProvider } from '@bloklabs/solid';

<BlokProvider defaults={{ tools, theme: 'auto' }}>
  <App />
</BlokProvider>
```

Every editor below gets these options. An editor's own option wins. `tools` and `migrations` are merged by name. `useBlokDefaults()` returns an accessor with the defaults.

## Page title and breadcrumbs

`BlokTitle` puts the page title in a place you choose. Turn the title on with `pageTitle`.

```tsx
import { BlokEditor, BlokTitle } from '@bloklabs/solid';

<BlokTitle editor={editor()?.instance() ?? null} class="page-title" />
<BlokEditor ref={setEditor} tools={tools} pageTitle />
```

`Breadcrumbs` draws a breadcrumb bar:

```tsx
import { Breadcrumbs } from '@bloklabs/solid';

<Breadcrumbs trail={trail()} pages={pages} />
```

It takes the options of core's `Breadcrumbs`, without `holder`.

## Show a document without an editor

`BlokView` shows a saved document. It loads no editor.

```tsx
import { BlokView } from '@bloklabs/solid';
import '@bloklabs/core/view.css';

<BlokView data={doc()} documentTitle />
```

`documentTitle` draws the page title first. `BlokViewContent` draws the same blocks without the `<div>`, for example in a table cell.

## On a server

You can import both entries on a server. `BlokEditor`, `BlokContent`, `BlokTitle` and `Breadcrumbs` render an empty `<div>` there, and the editor starts in the browser. Use `BlokView` to have the content in the first HTML.

## Solid 1.9

Import from `@bloklabs/solid/solid1`. The names, props and hooks are the same. Use this entry with SolidStart as long as it runs on Solid 1.

```tsx
import { createSignal, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { BlokEditor } from '@bloklabs/solid/solid1';
import { Header, List, Paragraph } from '@bloklabs/core/tools';
import type { OutputData } from '@bloklabs/core';

const tools = { paragraph: Paragraph, header: Header, list: List };

export function Documents() {
  const [id, setId] = createSignal('intro');
  const [docs, setDocs] = createStore<Record<string, OutputData>>({
    intro: { blocks: [] },
    notes: { blocks: [] },
  });

  return (
    <>
      <button onClick={() => setId('intro')}>Intro</button>
      <button onClick={() => setId('notes')}>Notes</button>
      <Show when={id()} keyed>
        {(docId) => (
          <BlokEditor tools={tools} data={docs[docId]} onSave={(doc) => setDocs({ [docId]: doc })} />
        )}
      </Show>
    </>
  );
}
```

Write `setDocs({ [docId]: doc })`, not `setDocs(docId, doc)`. The second form merges the two documents, so a page title you removed stays.

Import from one entry only. The wrong entry for your Solid version fails in the bundler, because the two majors export different names.

## Good to know

- Never destructure `props`, in your blocks or around the editor. Solid follows a value only when you read it as `props.data`.
- On Solid 1, `onKeyDown` and other delegated events run after core's own listeners. To handle a key before core, add a native listener in a `ref`:

  ```tsx
  <input
    ref={(element) => {
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.stopPropagation();
        }
      });
    }}
  />
  ```

- Keep a large document in a signal, not in a store. A store works, also when you edit inside it, but Blok has to follow each block of it again after every save.
- Write a block's component as a named function at the top level of a file. With hot reload, a function written inline in the spec keeps its old code.

## Docs

The full documentation is at [blokeditor.com/docs](https://blokeditor.com/docs).

## License

Apache-2.0
