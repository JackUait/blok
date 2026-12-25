# @bloklabs/react

The React block editor bindings for [Blok](https://blokeditor.com). Blok is a headless, Notion-like rich text editor whose content is JSON blocks, not HTML.

## Install

```bash
npm install @bloklabs/react @bloklabs/core
```

`@bloklabs/core`, `react` and `react-dom` are peer dependencies.

## Usage

`<BlokEditor>` is the all-in-one component: it mounts the editor, manages its lifecycle, and takes every editor config option as a prop.

```tsx
import { BlokEditor } from '@bloklabs/react';
import { Header, Paragraph, List } from '@bloklabs/core/tools';

export function Editor() {
  return (
    <BlokEditor
      tools={{
        paragraph: Paragraph,
        header: { class: Header, placeholder: 'Enter a heading' },
        list: List,
      }}
    />
  );
}
```

## Saving

`onSave` fires with the latest content on every change, so you never have to call `save()` by hand.

```tsx
import { useState } from 'react';
import { BlokEditor } from '@bloklabs/react';
import type { OutputData } from '@bloklabs/core';

export function Editor() {
  const [data, setData] = useState<OutputData>();

  return (
    <>
      <BlokEditor onSave={setData} />
      <pre>{JSON.stringify(data?.blocks, null, 2)}</pre>
    </>
  );
}
```

### Switching documents

An edit still unsaved at a document switch is saved after the switch. A handler that looks up the current document id when it runs (in a ref, a store or a mutable variable) then writes the old document under the new id. A `key` on `<BlokEditor>` alone does not help. Use one of these instead.

Give each document its own editor and a handler made for its id. `id` must be a prop or state value, not `idRef.current`:

```tsx
<BlokEditor key={id} data={docs[id]} onSave={(data) => put(id, data)} />
```

Or put the document id in `deps` and save with `onSaveWithKey`. It gets the `deps` of the editor that saved:

```tsx
<BlokEditor
  deps={[id]}
  data={docs[id]}
  onSaveWithKey={({ data, recreateKey }) => put(String(recreateKey?.[0]), data)}
/>
```

`onSaveWithKey` fires on every save, like `onSave`. You need only one of them. If you pass both, `onSave` runs first.

`recreateKey` is `undefined` when the editor has no `deps`. React does not show a component its own `key`, so set `deps` too if you use `key` and need `recreateKey`. `useBlok` has the same option. The payload type is `SavedWithKey`.

## Page title

`BlokTitle` puts the page title in a place you choose, such as above your own page metadata. The editor needs `pageTitle` set: `BlokTitle` only moves the title. When `BlokTitle` unmounts, the title goes back above the first block.

```tsx
import { useState } from 'react';
import { BlokEditor, BlokTitle } from '@bloklabs/react';
import type { Blok } from '@bloklabs/core';

export function Page() {
  const [editor, setEditor] = useState<Blok | null>(null);

  return (
    <>
      <BlokTitle editor={editor} />
      <PageMetadata />
      <BlokEditor ref={setEditor} pageTitle={{ onChange: (title) => console.log(title) }} />
    </>
  );
}
```

## Also exported

- `useBlok(config, deps?)` — the hook behind the component. Returns `Blok | null`.
- `useBlokHandle()` — a stable, null-safe imperative handle (`focus`/`clear`/`save`/`render`/`setReadOnly`). Attach it via `<BlokEditor ref={handle.ref} />` instead of guarding a raw `Blok | null` ref.
- `BlokContent` — the mount-point `<div>`, if you want to wire the hook yourself.
- `BlokTitle` — places the page title in your own layout.
- `useBlocks(editor)` — a reactive snapshot of the block tree plus a manipulation API.
- `createReactBlock` / `createReactInlineTool` — author block and inline tools as React components. A block spec may also set core's own tool hooks (`onPaste`, `merge`, `validate`, `renderSettings`, `confirmDelete`…). Each gets `{ data, commit, block, api, readOnly, config }` first, then core's arguments.
- `BlokProvider` / `useBlokDefaults` — share default editor config through context. `tools` and `migrations` are merged with the editor's own.

## Docs

- [Quick start](https://blokeditor.com/docs/quick-start?framework=react)
- [`BlokEditor` reference](https://blokeditor.com/docs/blok-editor?framework=react)
- [`useBlocks` reference](https://blokeditor.com/docs/use-blocks?framework=react)

Licensed under Apache-2.0.
