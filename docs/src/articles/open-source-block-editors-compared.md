---
title: "15 best open-source rich text editors for JavaScript"
slug: open-source-block-editors-compared
description: "Fifteen maintained open-source rich text and block editors ranked on ten measures: how the project is run and what you get, with every fact sourced."
date: 2026-12-14
readingTime: "10 min"
---

# 15 best open-source rich text editors for JavaScript

::figure cover

Your editor decides the format every document is saved in. Switch later, and all of that content has to be migrated. So it pays to pick well the first time.

We checked 80 open-source editors and ranked the 15 that score highest, from Editor.js and Tiptap to Lexical and ProseMirror.

Every fact comes from the project's own GitHub repo, npm package or docs, read on Dec 14, 2026. Star counts move daily, so take them as a snapshot.

## How we ranked them

- **80** editors checked: 79 candidates, plus Blok
- **63** still maintained: an npm release in the last 12 months, and not archived or deprecated
- **15** ranked: the 15 with the most points on ten measures

Ten measures give points, 20 in all. The first five are about the project: its data model, upkeep, adoption, license and framework reach. The other five are about what you get when you install it. Each is judged on the main package or the official default bundle the quick start uses, not on add-ons you install one by one. The total decides the order. Ties go to the higher block-model score, then to more GitHub stars.

The candidates are 24 well-known editors, plus every open-source rich text or block editor for the web that GitHub search found with at least 100 stars and a push in the last 12 months. Search misses editors that are poorly tagged, so a few may be missing. Each editor the search found was scored twice, by two separate checks. Where they disagreed, we read the sources again and took the lower score unless the sources showed otherwise.

| Measure | Points | How we scored it |
| --- | --- | --- |
| Block model | 0 to 4 | 4: typed blocks saved as JSON. 3: a block tree saved as HTML. 2: a JSON document that is not block-based. 1: Markdown. 0: HTML only. |
| Maintenance | 0 to 2 | 2: npm release in the last 30 days. 1: in the last 12 months. |
| Adoption | 0 to 3 | GitHub stars. 3: 30k or more. 2: 15k or more. 1: 5k or more. 0: under 5k. |
| License freedom | 0 to 2 | 2: MIT, Apache or BSD. 1: MPL-2.0. 0: GPL, or GPL-or-commercial. |
| Framework reach | 0 to 2 | 2: works without a framework and has official adapters for two or more. 1: works without a framework. 0: needs one specific framework. |
| Nested blocks | 0 to 1 | 1: a block can hold other blocks in the saved data. 0: a flat list of blocks. |
| Ready-made UI | 0 to 2 | 2: an insert menu, a formatting toolbar and a way to move blocks. 1: some of these. 0: none, you build the controls. |
| No paid parts | 0 to 1 | 1: the maintainers sell no paid tier, pro extensions or premium plugins. 0: they do. |
| Blocks in the package | 0 to 2 | Rich blocks beyond text, such as tables, media, code, callouts and columns. 2: 8 or more. 1: 3 to 7. 0: 2 or fewer. |
| Free collaboration | 0 to 1 | 1: real-time collaboration, free and open source, from the maintainers. 0: paid, third-party or missing. |

We used stars, not npm downloads, for adoption. Downloads count indirect installs. For example, `prosemirror-view` is pulled in by Tiptap, BlockNote and Milkdown, so its download count says little about direct use.

Block model weighs most of any one measure, because this is a comparison of editors for structured content. If your content is classic HTML pages, weigh it less and read the facts directly.

## The scores at a glance

Each bar is one editor's total out of 20, split into the project's measures and what you get. Hover a part to see the points behind it.

::figure scores

## The ranking

### 1. [Blok](https://blokeditor.com)

A headless block editor in the style of Notion that saves typed JSON blocks.

![Blok demo](/articles/open-source-block-editors-compared/blok.webp "The official demo at [blokeditor.com/demo](https://blokeditor.com/demo/), with a short sample added, captured on Dec 14, 2026.")

- **License:** Apache-2.0
- **GitHub stars:** 68 as of 2026-12-14
- **Data format:** JSON (blocks)
- **Frameworks:** Plain JavaScript, plus official `@bloklabs/react`, `@bloklabs/vue` and `@bloklabs/angular`.
- **Collaboration:** Yes, on Yjs, built in. The server comes in Node, Go, Rust and .NET.
- **Maintained:** yes. Last npm release `@bloklabs/core` 3.0.2 on 2026-12-09.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Blocks in the package: 8 or more. Free live collaboration: yes.
- **Score:** 17 of 20 (block 4, maintenance 2, adoption 0, license 2, reach 2, nesting 1, ui 2, free 1, blocks 2, collab 1)

Blok is the editor this site documents, so read this entry with that in mind. It got the same measures and the same kind of sources as every other entry. It started as a fork of Editor.js and keeps its JSON blocks, but blocks can now hold other blocks. It ships its own toolbox, block menu, inline toolbar and drag handle, and more than 20 block tools, from tables and toggles to databases. Nothing is paid. Adoption is its weak spot: 68 stars puts it at zero on that measure.

**Pick it if** you want Notion-style blocks saved as JSON, with official React, Vue and Angular packages.

### 2. [Editor.js](https://editorjs.io)

A block-style editor that saves clean JSON instead of HTML.

![Editor.js demo](/articles/open-source-block-editors-compared/editorjs.webp "The official demo at [editorjs.io](https://editorjs.io/), with a short sample added, captured on Dec 14, 2026.")

- **License:** Apache-2.0
- **GitHub stars:** ≈32.0k as of 2026-12-14
- **Data format:** JSON (blocks)
- **Frameworks:** Plain JavaScript. No official framework adapter found (`@editorjs/react` does not exist on npm).
- **Collaboration:** In progress. The README roadmap marks five collaboration steps done and one open: update basic tools to fit the new API.
- **Maintained:** yes. Last npm release `@editorjs/editorjs` 2.31.7 on 2026-09-17.
- **What you get:** Nested blocks: no. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Blocks in the package: 2 or fewer. Free live collaboration: no.
- **Score:** 14 of 20 (block 4, maintenance 1, adoption 3, license 2, reach 1, nesting 0, ui 2, free 1, blocks 0, collab 0)

Editor.js outputs JSON, and its README says that JSON can feed web, mobile and other targets. Blocks come as separate tools, such as `@editorjs/header`, so you add only the ones you need. The README roadmap still lists block drag and drop, cross-block selection and cross-block caret moving as open items. Its last npm release is older than most others here.

**Pick it if** you want a block editor with plain JSON output and no framework lock-in.

### 3. [BlockNote](https://www.blocknotejs.org)

A block-based React editor in the style of Notion, built on ProseMirror and Tiptap.

![BlockNote demo](/articles/open-source-block-editors-compared/blocknote.webp "The official demo at [blocknotejs.org/demo](https://www.blocknotejs.org/demo), with a short sample added, captured on Dec 14, 2026.")

- **License:** MPL-2.0, except the `@blocknote/xl-*` packages (GPL-3.0 or commercial)
- **GitHub stars:** ≈10.4k as of 2026-12-14
- **Data format:** JSON (blocks with nested children)
- **Frameworks:** React (`@blocknote/react`, with Mantine and shadcn UI packages). No official Vue package found on npm.
- **Collaboration:** Yes, on Yjs.
- **Maintained:** yes. Last npm release `@blocknote/core` 0.57.1 on 2026-12-06.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: yes. Blocks in the package: 8 or more. Free live collaboration: yes.
- **Score:** 14 of 20 (block 4, maintenance 2, adoption 1, license 1, reach 0, nesting 1, ui 2, free 0, blocks 2, collab 1)

A BlockNote document is a JSON array of blocks, each with an id, type, props, content and children. `@blocknote/react` comes with a fully styled UI, so you get a working editor fast. It is React only. MPL-2.0 asks you to publish changes to its own files, and the XL packages need GPL-3.0 or a paid license.

**Pick it if** you want a Notion-like block editor in React with little setup.

### 4. [Tiptap](https://tiptap.dev)

A headless, framework-agnostic editor built on ProseMirror and extended through extensions.

![Tiptap demo](/articles/open-source-block-editors-compared/tiptap.webp "The Notion-like template on [tiptap.dev](https://tiptap.dev/), captured on Dec 14, 2026. Tiptap's docs mark this template as paid.")

- **License:** MIT
- **GitHub stars:** ≈39.3k as of 2026-12-14
- **Data format:** JSON or HTML
- **Frameworks:** Plain JavaScript, plus official `@tiptap/react`, `@tiptap/vue-2` and `@tiptap/vue-3`.
- **Collaboration:** Yes, on Yjs, through `@tiptap/extension-collaboration` and the open-source Hocuspocus backend.
- **Maintained:** yes. Last npm release `@tiptap/core` 3.35.2 on 2026-12-07.
- **What you get:** Nested blocks: yes. Ready-made UI: none, you build the controls. Paid parts: yes. Blocks in the package: 3 to 7. Free live collaboration: yes.
- **Score:** 14 of 20 (block 2, maintenance 2, adoption 3, license 2, reach 2, nesting 1, ui 0, free 0, blocks 1, collab 1)

Tiptap ships no UI, so you design every control yourself. The README counts over 100 extensions, and `getJSON()` and `getHTML()` give you either format. The document is a ProseMirror node tree, not a list of blocks. The README lists Pro Extensions for commenting, versioning, document conversion and AI.

**Pick it if** you want a widely used headless core with first-party React and Vue packages.

### 5. [Milkdown](https://milkdown.dev)

A plugin-driven WYSIWYG Markdown editor inspired by Typora, built on ProseMirror and remark.

![Milkdown demo](/articles/open-source-block-editors-compared/milkdown.webp "The official demo at [milkdown.dev/playground](https://milkdown.dev/playground?expand=true), captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** ≈12.1k as of 2026-12-14
- **Data format:** Markdown
- **Frameworks:** Plain JavaScript (`@milkdown/kit`, `@milkdown/crepe`), plus official `@milkdown/react` and `@milkdown/vue`.
- **Collaboration:** Yes, through `@milkdown/plugin-collab` on Yjs.
- **Maintained:** yes. Last npm release `@milkdown/core` 7.25.0 on 2026-12-09.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Blocks in the package: 3 to 7. Free live collaboration: yes.
- **Score:** 14 of 20 (block 1, maintenance 2, adoption 1, license 2, reach 2, nesting 1, ui 2, free 1, blocks 1, collab 1)

Milkdown reads and writes Markdown, so stored content stays readable as plain text. It has official React and Vue packages and a collaboration plugin. Markdown limits what a document can hold. Custom block types need a Markdown representation of their own.

**Pick it if** your content should live as Markdown files.

### 6. [Mina Rich Editor](https://editor.mina-massoud.com)

A block-based React editor in the style of Notion, with AI generation and collaboration built in.

![Mina Rich Editor demo](/articles/open-source-block-editors-compared/mina.webp "The official demo at [editor.mina-massoud.com/demo](https://editor.mina-massoud.com/demo), with a short sample added, captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** 356 as of 2026-12-14
- **Data format:** JSON (node tree under a root container)
- **Frameworks:** React (`react` and `react-dom` are peer dependencies of `@mina-editor/core`).
- **Collaboration:** Yes, on Yjs, through its `CollaborationProvider` and a y-websocket server you run.
- **Maintained:** yes. Last npm release `@mina-editor/core` 0.3.2 on 2026-03-16.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Blocks in the package: 3 to 7. Free live collaboration: yes.
- **Score:** 13 of 20 (block 4, maintenance 1, adoption 0, license 2, reach 0, nesting 1, ui 2, free 1, blocks 1, collab 1)

A document is a tree of nodes, each with an id, a type and attributes, and a container node can hold other nodes. It ships a slash menu, a selection toolbar and a drag handle, and its `StarterKit` adds code, images, video, tables and dividers. AI generation works with any model through one provider interface you supply. It is React only, its README installs it as a shadcn component, and it has the fewest stars of any entry here.

**Pick it if** you want a Notion-like editor in React with AI and Yjs collaboration included, under MIT.

### 7. [notectl](https://samyssmile.github.io/notectl/)

A rich text editor shipped as a Web Component, the `<notectl-editor>` element.

![notectl demo](/articles/open-source-block-editors-compared/notectl.webp "The official demo at [samyssmile.github.io/notectl/playground](https://samyssmile.github.io/notectl/playground/), with a short sample added, captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** 214 as of 2026-12-14
- **Data format:** JSON (blocks with nested children) or HTML
- **Frameworks:** Plain JavaScript (a custom element), plus official `@notectl/angular`. The `@notectl/react`, `@notectl/vue` and `@notectl/svelte` packages stopped at 0.0.4 in October 2025 and are no longer in the repo.
- **Collaboration:** No official package found.
- **Maintained:** yes. Last npm release `@notectl/core` 2.5.0 on 2026-11-19.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: none. Blocks in the package: 3 to 7. Free live collaboration: no.
- **Score:** 13 of 20 (block 4, maintenance 2, adoption 0, license 2, reach 1, nesting 1, ui 1, free 1, blocks 1, collab 0)

`getJSON()` returns a list of blocks, each with an id, a type, attributes and children, and a quote can hold other blocks. `getContentHTML()` gives sanitized HTML too. The full preset adds a two-row toolbar, tables, code blocks, images, formulas and video embeds. Its one production dependency is `dompurify`. It is a young project with few stars.

**Pick it if** you want one editor element that drops into any framework, with JSON blocks under an MIT license.

### 8. [Gutenberg](https://github.com/WordPress/gutenberg)

The WordPress block editor, also published as standalone npm packages.

![Gutenberg demo](/articles/open-source-block-editors-compared/gutenberg.webp "The official demo at [wordpress.org/gutenberg](https://wordpress.org/gutenberg/), captured on Dec 14, 2026.")

- **License:** GPL-2.0-or-later (contributions since 2021 also MPL-2.0)
- **GitHub stars:** ≈11.8k as of 2026-12-14
- **Data format:** Block tree, saved as HTML with block comment delimiters
- **Frameworks:** React (peer dependency of `@wordpress/block-editor`).
- **Collaboration:** Not verified.
- **Maintained:** yes. Last npm release `@wordpress/block-editor` 20.2.0 on 2026-12-02.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Blocks in the package: 8 or more. Free live collaboration: yes.
- **Score:** 13 of 20 (block 3, maintenance 2, adoption 1, license 0, reach 0, nesting 1, ui 2, free 1, blocks 2, collab 1)

Every piece of content is a block, and the in-memory form is a tree of block objects. Saved posts keep block names and attributes in HTML comments, so the HTML stays readable by other tools. The packages come from WordPress, need React and are GPL-licensed. That makes it a harder fit for a closed-source app outside WordPress.

**Pick it if** you build for WordPress, or GPL suits your project.

### 9. [Univer](https://univer.ai)

An Office SDK from DreamNum. Next to its better-known spreadsheet, it has an open-source Docs editor that draws pages on a canvas.

![Univer demo](/articles/open-source-block-editors-compared/univer.webp "The official demo at [univer.ai/demo/docs](https://univer.ai/demo/docs), captured on Dec 14, 2026. Univer's README says its demos include commercial features.")

- **License:** Apache-2.0 for the open-source packages. Collaboration, file conversion and other commercial plugins are licensed separately.
- **GitHub stars:** ≈32.6k as of 2026-12-14 (one repo for Sheets and Docs)
- **Data format:** JSON (`IDocumentData`: one text stream, with paragraphs, styles, tables and block ranges marked by offsets)
- **Frameworks:** Plain JavaScript: `createUniver` mounts it into a container. Its UI is built on React, which is a peer dependency. The docs have setup guides for React, Vue and Angular, but no official wrapper package was found on npm (`@univerjs/react` and `@univerjs/vue` do not exist).
- **Collaboration:** Yes, but paid. `@univerjs/preset-docs-collaboration` depends on `@univerjs-pro` packages under the "Univer Office SDK Licensing" license. The README puts real-time collaboration in the separately licensed Server SDK.
- **Maintained:** yes. Last npm release `@univerjs/preset-docs-core` 1.6.3 on 2026-12-05.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: yes. Blocks in the package: 2 or fewer. Free live collaboration: no.
- **Score:** 13 of 20 (block 2, maintenance 2, adoption 3, license 2, reach 1, nesting 1, ui 2, free 0, blocks 0, collab 0)

Univer is best known as a spreadsheet, and its star count covers the whole repo, Sheets included. The Docs editor lays text out in pages, with headers, footers and section breaks. It saves one text stream with ranges for paragraphs, styles and tables, not a list of blocks. The core preset ships a ribbon toolbar and a paragraph handle you can drag, with a menu that inserts lists, tables and lines. The demo's callouts, quotes and code blocks are not in the open-source repo, and collaboration needs a commercial license.

**Pick it if** you want a page-based document editor next to an open-source spreadsheet, and can pay for collaboration.

### 10. [Trix](https://trix-editor.org)

A WYSIWYG editor from Basecamp for messages, comments, articles and lists.

![Trix demo](/articles/open-source-block-editors-compared/trix.webp "The official demo at [trix-editor.org](https://trix-editor.org/), captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** ≈20.0k as of 2026-12-14
- **Data format:** HTML through a form field, or JSON editor state
- **Frameworks:** A plain `<trix-editor>` element. No framework needed.
- **Collaboration:** Not verified. The README does not mention it.
- **Maintained:** yes. Last npm release `trix` 2.1.21 on 2026-12-10.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: none. Blocks in the package: 3 to 7. Free live collaboration: no.
- **Score:** 13 of 20 (block 2, maintenance 2, adoption 2, license 2, reach 1, nesting 1, ui 1, free 1, blocks 1, collab 0)

You drop in one `<trix-editor>` tag and it fills a hidden form input with HTML. The README says it runs input through its own document model and avoids `execCommand` entirely. It can also save its state as JSON, selection included, for restoring later. The README scopes it to "the simple documents most web apps are made of".

**Pick it if** you need a simple, dependable editor for comments or posts in a server-rendered app.

### 11. [wangEditor-next](https://wangeditor-next.github.io/docs/)

A maintained fork of wangEditor, a toolbar-driven rich text editor built on Slate.

![wangEditor-next demo](/articles/open-source-block-editors-compared/wangeditor-next.webp "The official demo at [wangeditor-next.github.io/demo](https://wangeditor-next.github.io/demo/?lang=en), with a short sample added, captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** 863 as of 2026-12-14
- **Data format:** HTML (the docs recommend it), or JSON (Slate node tree)
- **Frameworks:** Plain JavaScript, plus official `@wangeditor-next/editor-for-react`, `-for-vue` (Vue 3) and `-for-vue2`.
- **Collaboration:** Yes, on Yjs, through `@wangeditor-next/yjs`, with `-yjs-for-react` and `-yjs-for-vue`.
- **Maintained:** yes. Last npm release `@wangeditor-next/editor` 6.7.3 on 2026-12-12.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: none. Blocks in the package: 3 to 7. Free live collaboration: yes.
- **Score:** 13 of 20 (block 2, maintenance 2, adoption 0, license 2, reach 2, nesting 1, ui 1, free 1, blocks 1, collab 1)

wangEditor-next is a fork of wangEditor, which has about 18.3k stars but was last pushed on 2024-10-11. Its README says the original is not maintained for the author's personal reasons, and the fork carries on with as few breaking changes as possible. It is built on Slate but does not need React. `getHtml()` gives HTML and `editor.children` gives the Slate JSON, and table cells can hold other blocks. The default bundle has a toolbar with tables, images, video, code blocks, quotes and dividers, but no insert menu or way to move blocks. The fork's own star count is still small.

**Pick it if** you want a ready toolbar editor under MIT, with official React and Vue packages and free Yjs collaboration.

### 12. [Yiitap](https://yiitap.pileax.ai)

A Notion-style block editor for Vue, built on Tiptap, with AI features.

![Yiitap demo](/articles/open-source-block-editors-compared/yiitap.webp "The official demo at [yiitap.pileax.ai/demo/vue](https://yiitap.pileax.ai/demo/vue), captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** 137 as of 2026-12-14
- **Data format:** JSON (Tiptap node tree), HTML or Markdown
- **Frameworks:** Vue 3 (`@yiitap/vue`). Its docs say the React components are still under construction, and `@yiitap/react` is not on npm.
- **Collaboration:** Yes, on Yjs, through Tiptap's collaboration extensions. The official demo connects to a Hocuspocus server you run.
- **Maintained:** yes. Last npm release `@yiitap/vue` 0.21.1 on 2026-12-02.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Blocks in the package: 8 or more. Free live collaboration: yes.
- **Score:** 13 of 20 (block 2, maintenance 2, adoption 0, license 2, reach 0, nesting 1, ui 2, free 1, blocks 2, collab 1)

Yiitap wraps Tiptap in a ready Vue component, `YiiEditor`, with a slash menu, bubble menu and side menu with a drag handle. `@yiitap/vue` ships callouts, tables, columns, toggles, math, video, audio, embeds and AI blocks. The document is a Tiptap node tree, not a list of blocks, and you can read it as JSON, HTML or Markdown. React support is not published yet. It is on 0.x versions and has few stars.

**Pick it if** you build in Vue and want a Notion-style editor with AI blocks, under MIT.

### 13. [Yoopta-Editor](https://yoopta.dev)

A block-based React editor built on Slate, aimed at Notion-like apps.

- **License:** MIT
- **GitHub stars:** ≈3.1k as of 2026-12-14
- **Data format:** JSON (Yoopta block value)
- **Frameworks:** React (README: built for React apps).
- **Collaboration:** Yes, through `@yoopta/collaboration` on Yjs.
- **Maintained:** yes. Last npm release `@yoopta/editor` 6.0.5 on 2026-05-11.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Blocks in the package: 2 or fewer. Free live collaboration: yes.
- **Score:** 12 of 20 (block 4, maintenance 1, adoption 0, license 2, reach 0, nesting 1, ui 2, free 1, blocks 0, collab 1)

The README lists a headless core, 20+ ready plugins and pre-built UI parts such as a slash menu and block actions. It exports HTML, Markdown, plain text and email templates. It is React only. Its last npm release was in May 2026, and its adoption is small next to the leaders.

**Pick it if** you want a Notion-like block editor in React under a permissive license.

### 14. [Lexical](https://lexical.dev)

An extensible text editor framework from Meta.

![Lexical demo](/articles/open-source-block-editors-compared/lexical.webp "The official demo at [playground.lexical.dev](https://playground.lexical.dev/), with a short sample added, captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** ≈24.1k as of 2026-12-14
- **Data format:** JSON, Markdown or HTML
- **Frameworks:** Framework-agnostic core, plus official `@lexical/react`. No official Vue or Svelte package found on npm.
- **Collaboration:** Yes, on Yjs (`@lexical/yjs`).
- **Maintained:** yes. Last npm release `lexical` 0.54.0 on 2026-12-02.
- **What you get:** Nested blocks: yes. Ready-made UI: none, you build the controls. Paid parts: none. Blocks in the package: 2 or fewer. Free live collaboration: yes.
- **Score:** 12 of 20 (block 2, maintenance 2, adoption 2, license 2, reach 1, nesting 1, ui 0, free 1, blocks 0, collab 1)

The README stresses reliability, accessibility and performance. It imports and exports JSON, Markdown and HTML, and supports tables, lists, code blocks, images and custom nodes. Like Slate, it gives you building parts, not a ready block editor. The README names official bindings for React only, and it is still on 0.x versions.

**Pick it if** you want a fast, well-backed core and are happy to build the UI.

### 15. [ProseMirror](https://prosemirror.net)

A toolkit for building schema-based rich text editors, and the base under Tiptap, BlockNote and Milkdown.

![ProseMirror demo](/articles/open-source-block-editors-compared/prosemirror.webp "The official demo at [prosemirror.net/examples/basic](https://prosemirror.net/examples/basic/), with a short sample added, captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** ≈8.7k as of 2026-12-14 (frozen on the archived GitHub mirror; the project moved to code.haverbeke.berlin)
- **Data format:** JSON (node tree, via `toJSON`)
- **Frameworks:** Plain JavaScript. No official framework adapters.
- **Collaboration:** Yes, through `prosemirror-collab` and a central authority you run.
- **Maintained:** yes. Last npm release `prosemirror-view` 1.44.3 on 2026-12-09.
- **What you get:** Nested blocks: yes. Ready-made UI: none, you build the controls. Paid parts: none. Blocks in the package: 3 to 7. Free live collaboration: yes.
- **Score:** 12 of 20 (block 2, maintenance 2, adoption 1, license 2, reach 1, nesting 1, ui 0, free 1, blocks 1, collab 1)

You define a document schema, and the guide documents a built-in JSON format through `toJSON` and `nodeFromJSON`. Tiptap, BlockNote and Milkdown all depend on it. It is a set of low-level modules with no ready UI. Its GitHub repos are archived because the code moved to code.haverbeke.berlin, so the star count no longer moves.

**Pick it if** you want the proven engine itself and plan to build everything on top.

## All fifteen side by side

| # | Editor | License | Stars | Data format | Frameworks | Collaboration | Last release | Score |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [Blok](https://github.com/JackUait/blok) | Apache-2.0 | 68 | JSON (blocks) | Plain JS, React, Vue, Angular | Yes (Yjs) | 2026-12-09 | 17 |
| 2 | [Editor.js](https://github.com/codex-team/editor.js) | Apache-2.0 | ≈32.0k | JSON (blocks) | Plain JS | On roadmap, not finished | 2026-09-17 | 14 |
| 3 | [BlockNote](https://github.com/TypeCellOS/BlockNote) | MPL-2.0 (XL: GPL-3.0 or commercial) | ≈10.4k | JSON (blocks with nested children) | React | Yes (Yjs) | 2026-12-06 | 14 |
| 4 | [Tiptap](https://github.com/ueberdosis/tiptap) | MIT | ≈39.3k | JSON or HTML | Plain JS, React, Vue 2, Vue 3 | Yes (Yjs) | 2026-12-07 | 14 |
| 5 | [Milkdown](https://github.com/Milkdown/milkdown) | MIT | ≈12.1k | Markdown | Plain JS, React, Vue | Yes (Yjs plugin) | 2026-12-09 | 14 |
| 6 | [Mina Rich Editor](https://github.com/Mina-Massoud/Mina-Rich-Editor) | MIT | 356 | JSON (node tree under a root container) | React | Yes (Yjs) | 2026-03-16 | 13 |
| 7 | [notectl](https://github.com/Samyssmile/notectl) | MIT | 214 | JSON (blocks with nested children) or HTML | Plain JS (custom element), Angular | No official package found | 2026-11-19 | 13 |
| 8 | [Gutenberg](https://github.com/WordPress/gutenberg) | GPL-2.0-or-later | ≈11.8k | Block tree, saved as HTML with block comment delimiters | React | Not verified | 2026-12-02 | 13 |
| 9 | [Univer](https://github.com/dream-num/univer) | Apache-2.0 (commercial plugins separate) | ≈32.6k | JSON (one text stream with ranges) | Plain JS | Paid | 2026-12-05 | 13 |
| 10 | [Trix](https://github.com/basecamp/trix) | MIT | ≈20.0k | HTML through a form field, or JSON editor state | Plain JS (custom element) | Not verified | 2026-12-10 | 13 |
| 11 | [wangEditor-next](https://github.com/wangeditor-next/wangEditor-next) | MIT | 863 | HTML, or JSON (Slate node tree) | Plain JS, React, Vue 2, Vue 3 | Yes (Yjs) | 2026-12-12 | 13 |
| 12 | [Yiitap](https://github.com/pileax-ai/yiitap) | MIT | 137 | JSON (Tiptap node tree), HTML or Markdown | Vue 3 | Yes (Yjs) | 2026-12-02 | 13 |
| 13 | [Yoopta-Editor](https://github.com/yoopta-editor/Yoopta-Editor) | MIT | ≈3.1k | JSON (Yoopta block value) | React | Yes (Yjs) | 2026-05-11 | 12 |
| 14 | [Lexical](https://github.com/meta/lexical) | MIT | ≈24.1k | JSON, Markdown or HTML | Plain JS, React | Yes (Yjs) | 2026-12-02 | 12 |
| 15 | [ProseMirror](https://github.com/ProseMirror/prosemirror) | MIT | ≈8.7k | JSON (node tree, via `toJSON`) | Plain JS | Yes (central authority) | 2026-12-09 | 12 |

Stars and release dates were read on 2026-12-14. ProseMirror's star count is frozen on its archived GitHub mirror.

## GitHub stars

Adoption is only one of the five measures. Here it is on its own, most stars first, on a plain linear scale.

::figure stars

## Who did not make the list

None of the reasons below is about quality. Most of these editors are maintained and scored lower. The rest stopped releasing.

**Maintained, but scored lower.** These 48 editors placed 16th to 63rd. Ties are broken the same way as in the ranking.

| # | Editor | Score | Stars | What it is |
| --- | --- | --- | --- | --- |
| 16 | [Canvas Editor](https://github.com/Hufe921/canvas-editor) | 12 | ≈5.3k | A Word-like document editor drawn on canvas, with pagination, tables and form controls |
| 17 | [ProseKit](https://github.com/prosekit/prosekit) | 12 | ≈1.2k | A headless, type-safe ProseMirror toolkit with bindings for six UI frameworks |
| 18 | [reactjs-tiptap-editor](https://github.com/hunghg255/reactjs-tiptap-editor) | 12 | 750 | A Tiptap-based React rich text editor with ready-made shadcn-style controls |
| 19 | [Lobe Editor](https://github.com/lobehub/lobe-editor) | 12 | 189 | A Lexical-based React rich text editor for AI chat composers and documents |
| 20 | [ReactPage](https://github.com/react-page/react-page) | 11 | ≈9.5k | A React page builder of drag-and-drop rows and cells filled by content plugins |
| 21 | [Slate](https://github.com/ianstormtaylor/slate) | 11 | ≈31.8k | A framework for building editors in React, on a nested JSON tree |
| 22 | [Plate](https://github.com/udecode/plate) | 11 | ≈16.8k | A React editor framework on Slate, with commercial Pro modules |
| 23 | [Edra](https://github.com/Tsuzat/Edra) | 11 | 681 | A Notion-style Tiptap editor for Svelte 5, installed through a shadcn-svelte registry |
| 24 | [svelte-lexical](https://github.com/umaranis/svelte-lexical) | 11 | 602 | A rich text editor for Svelte, built on Meta's Lexical |
| 25 | [Rhino Editor](https://github.com/KonnorRogers/rhino-editor) | 11 | 336 | A Tiptap-based web component editor for Rails ActionText, a drop-in for Trix |
| 26 | [SmartBlock](https://github.com/appleple/smartblock) | 11 | 317 | A block-based React WYSIWYG editor on ProseMirror, built for phone editing |
| 27 | [Deditor](https://github.com/ximing/deditor) | 11 | 106 | A pageless Google Docs-style document editor SDK on ProseMirror with comments |
| 28 | [Vditor](https://github.com/Vanessa219/vditor) | 11 | ≈11.5k | A browser Markdown editor with WYSIWYG, Typora-like instant rendering and split view modes |
| 29 | [Portable Text Editor](https://github.com/portabletext/editor) | 10 | 290 | A headless React editor for Portable Text, a JSON spec for structured block content |
| 30 | [Dante](https://github.com/michelson/Dante) | 10 | ≈2.0k | A Medium-style React editor built on Tiptap, with media and recorder blocks |
| 31 | [Umo Editor](https://github.com/umodoc/editor) | 10 | ≈1.6k | A Word-like Vue 3 document editor on Tiptap 3, with pagination and many inserts |
| 32 | [RoosterJs](https://github.com/microsoft/roosterjs) | 10 | ≈1.3k | Microsoft's framework-independent HTML rich text editor built on a Content Model layer |
| 33 | [Banger Editor](https://github.com/bangle-io/banger-editor) | 10 | 679 | Batteries-included ProseMirror components, vanilla JS at the core, with shadcn-like styling |
| 34 | [Domternal](https://github.com/domternal/domternal) | 10 | 236 | A ProseMirror editor toolkit with Angular, React, Vue and vanilla components |
| 35 | [LexKit](https://github.com/novincode/lexkit) | 10 | 118 | A type-safe, headless React rich text editor built on Lexical |
| 36 | [Gravity UI Markdown Editor](https://github.com/gravity-ui/markdown-editor) | 10 | 428 | A React Markdown editor with WYSIWYG and markup modes, from Gravity UI |
| 37 | [TinyMCE](https://github.com/tinymce/tinymce) | 10 | ≈16.3k | An HTML WYSIWYG editor with official framework components |
| 38 | [CKEditor 5](https://github.com/ckeditor/ckeditor5) | 10 | ≈10.5k | A TypeScript rich text editor with paid premium features |
| 39 | [SunEditor](https://github.com/JiHong88/suneditor) | 10 | ≈2.0k | A modular WYSIWYG HTML editor with toolbar, tables and media built in |
| 40 | [HugeRTE](https://github.com/hugerte/hugerte) | 10 | 645 | An MIT-licensed fork of TinyMCE that edits HTML |
| 41 | [DOCX Editor (EigenPal)](https://github.com/eigenpal/docx-editor) | 10 | 632 | A WYSIWYG .docx editor for React and Vue, with paid Pro modules |
| 42 | [AiEditor](https://github.com/aieditor-team/AiEditor) | 9 | ≈1.8k | An AI-focused rich text editor on Tiptap, packaged as a web component |
| 43 | [TinyEditor](https://github.com/opentiny/tiny-editor) | 9 | 538 | A Quill 2 based rich text editor with tables, files, math and a slash menu |
| 44 | [ngx-editor](https://github.com/sibiraj-s/ngx-editor) | 9 | 502 | A ProseMirror-based rich text editor for Angular |
| 45 | [mui-tiptap](https://github.com/sjdemartini/mui-tiptap) | 9 | 476 | A Material UI styled rich text editor built on Tiptap, for React |
| 46 | [Tipex](https://github.com/friendofsvelte/tipex) | 9 | 434 | A styled Tiptap-based rich text editor for Svelte 5 and SvelteKit |
| 47 | [Vuetify Pro Tiptap](https://github.com/yikoyu/vuetify-pro-tiptap) | 9 | 277 | A Vue 3 and Vuetify WYSIWYG editor built on Tiptap, with ready toolbar |
| 48 | [MDXEditor](https://github.com/mdx-editor/editor) | 9 | ≈3.7k | A Markdown editor for React |
| 49 | [Stacks-Editor](https://github.com/StackExchange/Stacks-Editor) | 9 | 443 | Stack Overflow's combined rich text and Markdown post editor |
| 50 | [SuperDoc](https://github.com/superdoc/docx-editor) | 9 | ≈1.2k | A browser DOCX editor and agent SDK that edits Word files natively |
| 51 | [Textbus](https://github.com/textbus/textbus) | 8 | ≈1.4k | A component-based rich text framework that renders through Viewfly, Vue or React adapters |
| 52 | [AngularEditor](https://github.com/kolkov/angular-editor) | 8 | 721 | A simple native WYSIWYG rich text editor component for Angular |
| 53 | [Typist](https://github.com/todoist/typist) | 8 | 603 | Todoist's Tiptap-based React rich text editor that reads and writes Markdown |
| 54 | [Jodit](https://github.com/xdan/jodit) | 8 | ≈2.0k | An HTML editor with paid Pro plugins |
| 55 | [SCEditor](https://github.com/samclarke/SCEditor) | 8 | 708 | A lightweight WYSIWYG BBCode and XHTML editor that turns a textarea into an editor |
| 56 | [TEX](https://github.com/marcellov7/tex) | 8 | 236 | A tiny dependency-free WYSIWYG editor for textarea or div elements |
| 57 | [BlockKit](https://github.com/WindRunnerMax/BlockKit) | 7 | 110 | A WYSIWYG editor framework built from scratch on a flat Delta data model |
| 58 | [Lexxy](https://github.com/basecamp/lexxy) | 7 | ≈1.3k | A Rails editor built on Lexical |
| 59 | [Squire](https://github.com/fastmail/Squire) | 6 | ≈4.9k | A lightweight HTML rich text engine for email composing, with no UI of its own |
| 60 | [editable.js](https://github.com/livingdocsIO/editable.js) | 6 | 242 | A low-level, browser-consistent contenteditable API for single block elements |
| 61 | [LiteEditor](https://github.com/appleple/lite-editor) | 6 | 177 | A small WYSIWYG editor for inline formatting such as bold and links |
| 62 | [DOMD](https://github.com/do-md/domd) | 5 | 595 | A Markdown-native WYSIWYG editor kernel for React, built for streaming AI output |
| 63 | [ngx-wig](https://github.com/bampakoa/ngx-wig) | 5 | 238 | A small Angular WYSIWYG HTML editor component |

**No longer maintained.** These have no npm release in the last 12 months, or are archived or deprecated.

| Editor | Stars | Why it is out |
| --- | --- | --- |
| [Quill](https://github.com/slab/quill) | ≈47.4k | Last npm release 2.0.3 on 2024-11-30. Repo last pushed on 2025-07-25. |
| [Toast UI Editor](https://github.com/nhn/tui.editor) | ≈18.0k | The README says it is deprecated, and the repo is archived. |
| [Novel](https://github.com/steven-tey/novel) | ≈16.5k | Last npm release 1.0.2 on 2025-01-18. |
| [Summernote](https://github.com/summernote/summernote) | ≈11.8k | Last npm release 0.9.1 on 2024-10-09. |
| [BlockSuite](https://github.com/toeverything/blocksuite) | ≈6.1k | Last npm release 0.22.4 on 2025-07-01. |
| [Trumbowyg](https://github.com/Alex-D/Trumbowyg) | ≈4.1k | Last npm release 2.31.0 on 2025-03-02. |
| [Remirror](https://github.com/remirror/remirror) | ≈3.0k | Last npm release 3.0.3 on 2025-08-02. |
| [Outline's editor](https://github.com/outline/rich-markdown-editor) | ≈2.9k | The standalone repo is archived. Last push on 2022-01-17. |
| [Substance](https://github.com/substance/substance) | ≈2.7k | Last npm release 2.0.0-preview.32.1 on 2020-09-23. |
| [Aloha Editor](https://github.com/alohaeditor/Aloha-Editor) | ≈2.5k | No npm package found. |
| [medium-draft](https://github.com/brijeshb42/medium-draft) | ≈1.7k | Last npm release 0.5.18 on 2019-09-07. |
| [mobiledoc-kit](https://github.com/bustle/mobiledoc-kit) | ≈1.6k | Last npm release 0.15.0 on 2022-09-01. |
| [Draftail](https://github.com/wagtail/draftail) | 630 | Last npm release 2.0.1 on 2025-02-12. |
| [zx-editor](https://github.com/capricorncd/zx-editor) | 330 | Last npm release 3.0.4-alpha on 2022-03-16. |
| [quasar-tiptap](https://github.com/donotebase/quasar-tiptap) | 320 | Last npm release 1.9.1 on 2021-01-17. |
| [nextlint](https://github.com/lynhan318/nextlint) | 205 | Last npm release 3.1.0 on 2024-04-21. |
| [tiny-editor](https://github.com/fvilers/tiny-editor) | 132 | Last npm release 0.5.0 on 2024-05-20. |

## Blok, Editor.js and Tiptap

Readers often weigh these three against each other. They placed first, second and fourth. Blok started as a fork of Editor.js in November 2025, so the two share a lineage. Its README says so and credits CodeX, the team behind Editor.js.

| | Blok | Editor.js | Tiptap |
| --- | --- | --- | --- |
| Saved data | Typed JSON blocks | JSON blocks | ProseMirror JSON or HTML |
| Blocks inside blocks | Yes. Each block names its `parent` and its `content`, and a container declares which tools it accepts | No. Saved `blocks` is a flat list of `id`, `type`, `data` and `tunes` | Nodes nest as the ProseMirror schema allows |
| Comes with a UI | Yes: toolbox, block menu, inline toolbar, drag handle | Yes: toolbox and inline toolbar | No. Its README calls it headless and links UI templates |
| Blocks | In the core package: tables, toggles, callouts, columns, tabs, databases, embeds, media and more | Each block is a separate plugin | Over 100 extensions you pick from |
| Block drag and drop | Built in | An open item on its README roadmap | Through an extension |
| Official framework packages | React, Vue, Angular | None found | React, Vue 2, Vue 3 |
| Live collaboration | Built in on Yjs, with servers in Node, Go, Rust and .NET | In progress on its roadmap | Yes, on Yjs, with the Hocuspocus backend |
| Paid parts | None: the whole repo is Apache-2.0 | None: its README says free and open source | Pro Extensions, which need a subscription |
| Last npm release | 3.0.2 on 2026-12-09 | 2.31.7 on 2026-09-17 | 3.35.2 on 2026-12-07 |

Where Tiptap and Editor.js lead is adoption. They have about 39k and 32k GitHub stars, and years of production use behind them.

## A note on Blok

This article is published on Blok's own site. To keep the ranking fair, Blok was scored with the same ten measures and read from the same kind of sources as every other editor: its repo, its npm package and its docs. The five measures of what you get were added after the first draft and were then applied to all 63 maintained editors the same way. Blok places first on them. On adoption it scores zero, and the editors around it have tens of thousands of stars.

## Sources
All read on 2026-12-14. `api.github.com` pages give stars, license and push dates. `registry.npmjs.org` pages give versions, release dates, licenses and dependencies.

- <https://api.github.com/repos/aieditor-team/AiEditor> (read 2026-12-14)
- <https://api.github.com/repos/Alex-D/Trumbowyg> (read 2026-12-14)
- <https://api.github.com/repos/alohaeditor/Aloha-Editor> (read 2026-12-14)
- <https://api.github.com/repos/appleple/lite-editor> (read 2026-12-14)
- <https://api.github.com/repos/appleple/smartblock> (read 2026-12-14)
- <https://api.github.com/repos/bampakoa/ngx-wig> (read 2026-12-14)
- <https://api.github.com/repos/bangle-io/banger-editor> (read 2026-12-14)
- <https://api.github.com/repos/basecamp/lexxy> (read 2026-12-14)
- <https://api.github.com/repos/basecamp/trix> (read 2026-12-14)
- <https://api.github.com/repos/brijeshb42/medium-draft> (read 2026-12-14)
- <https://api.github.com/repos/bustle/mobiledoc-kit> (read 2026-12-14)
- <https://api.github.com/repos/capricorncd/zx-editor> (read 2026-12-14)
- <https://api.github.com/repos/ckeditor/ckeditor5> (read 2026-12-14)
- <https://api.github.com/repos/codex-team/editor.js> (read 2026-12-14)
- <https://api.github.com/repos/do-md/domd> (read 2026-12-14)
- <https://api.github.com/repos/domternal/domternal> (read 2026-12-14)
- <https://api.github.com/repos/donotebase/quasar-tiptap> (read 2026-12-14)
- <https://api.github.com/repos/dream-num/univer> (read 2026-12-14)
- <https://api.github.com/repos/eigenpal/docx-editor> (read 2026-12-14)
- <https://api.github.com/repos/facebook/lexical> (read 2026-12-14)
- <https://api.github.com/repos/fastmail/Squire> (read 2026-12-14)
- <https://api.github.com/repos/friendofsvelte/tipex> (read 2026-12-14)
- <https://api.github.com/repos/fvilers/tiny-editor> (read 2026-12-14)
- <https://api.github.com/repos/gravity-ui/markdown-editor> (read 2026-12-14)
- <https://api.github.com/repos/Hufe921/canvas-editor> (read 2026-12-14)
- <https://api.github.com/repos/hugerte/hugerte> (read 2026-12-14)
- <https://api.github.com/repos/hunghg255/reactjs-tiptap-editor> (read 2026-12-14)
- <https://api.github.com/repos/ianstormtaylor/slate> (read 2026-12-14)
- <https://api.github.com/repos/JackUait/blok> (read 2026-12-14)
- <https://api.github.com/repos/JiHong88/suneditor> (read 2026-12-14)
- <https://api.github.com/repos/kolkov/angular-editor> (read 2026-12-14)
- <https://api.github.com/repos/KonnorRogers/rhino-editor> (read 2026-12-14)
- <https://api.github.com/repos/livingdocsIO/editable.js> (read 2026-12-14)
- <https://api.github.com/repos/lobehub/lobe-editor> (read 2026-12-14)
- <https://api.github.com/repos/lynhan318/nextlint> (read 2026-12-14)
- <https://api.github.com/repos/marcellov7/tex> (read 2026-12-14)
- <https://api.github.com/repos/mdx-editor/editor> (read 2026-12-14)
- <https://api.github.com/repos/michelson/Dante> (read 2026-12-14)
- <https://api.github.com/repos/microsoft/roosterjs> (read 2026-12-14)
- <https://api.github.com/repos/Milkdown/milkdown> (read 2026-12-14)
- <https://api.github.com/repos/Mina-Massoud/Mina-Rich-Editor> (read 2026-12-14)
- <https://api.github.com/repos/nhn/tui.editor> (read 2026-12-14)
- <https://api.github.com/repos/novincode/lexkit> (read 2026-12-14)
- <https://api.github.com/repos/opentiny/tiny-editor> (read 2026-12-14)
- <https://api.github.com/repos/outline/rich-markdown-editor> (read 2026-12-14)
- <https://api.github.com/repos/pileax-ai/yiitap> (read 2026-12-14)
- <https://api.github.com/repos/portabletext/editor> (read 2026-12-14)
- <https://api.github.com/repos/prosekit/prosekit> (read 2026-12-14)
- <https://api.github.com/repos/ProseMirror/prosemirror> (read 2026-12-14)
- <https://api.github.com/repos/react-page/react-page> (read 2026-12-14)
- <https://api.github.com/repos/remirror/remirror> (read 2026-12-14)
- <https://api.github.com/repos/samclarke/SCEditor> (read 2026-12-14)
- <https://api.github.com/repos/Samyssmile/notectl> (read 2026-12-14)
- <https://api.github.com/repos/sibiraj-s/ngx-editor> (read 2026-12-14)
- <https://api.github.com/repos/sjdemartini/mui-tiptap> (read 2026-12-14)
- <https://api.github.com/repos/slab/quill> (read 2026-12-14)
- <https://api.github.com/repos/StackExchange/Stacks-Editor> (read 2026-12-14)
- <https://api.github.com/repos/steven-tey/novel> (read 2026-12-14)
- <https://api.github.com/repos/substance/substance> (read 2026-12-14)
- <https://api.github.com/repos/summernote/summernote> (read 2026-12-14)
- <https://api.github.com/repos/superdoc/docx-editor> (read 2026-12-14)
- <https://api.github.com/repos/textbus/textbus> (read 2026-12-14)
- <https://api.github.com/repos/tinymce/tinymce> (read 2026-12-14)
- <https://api.github.com/repos/todoist/typist> (read 2026-12-14)
- <https://api.github.com/repos/toeverything/blocksuite> (read 2026-12-14)
- <https://api.github.com/repos/Tsuzat/Edra> (read 2026-12-14)
- <https://api.github.com/repos/TypeCellOS/BlockNote> (read 2026-12-14)
- <https://api.github.com/repos/udecode/plate> (read 2026-12-14)
- <https://api.github.com/repos/ueberdosis/tiptap> (read 2026-12-14)
- <https://api.github.com/repos/umaranis/svelte-lexical> (read 2026-12-14)
- <https://api.github.com/repos/umodoc/editor> (read 2026-12-14)
- <https://api.github.com/repos/Vanessa219/vditor> (read 2026-12-14)
- <https://api.github.com/repos/wagtail/draftail> (read 2026-12-14)
- <https://api.github.com/repos/wangeditor-next/wangEditor-next> (read 2026-12-14)
- <https://api.github.com/repos/wangeditor-team/wangEditor> (read 2026-12-14)
- <https://api.github.com/repos/WindRunnerMax/BlockKit> (read 2026-12-14)
- <https://api.github.com/repos/WordPress/gutenberg> (read 2026-12-14)
- <https://api.github.com/repos/xdan/jodit> (read 2026-12-14)
- <https://api.github.com/repos/ximing/deditor> (read 2026-12-14)
- <https://api.github.com/repos/yikoyu/vuetify-pro-tiptap> (read 2026-12-14)
- <https://api.github.com/repos/yoopta-editor/Yoopta-Editor> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/api/module_core_editor_editor-Editor.html> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/features/collaboration/real-time-collaboration/real-time-collaboration.html> (read 2026-12-14)
- <https://ckeditor.com/pricing/> (read 2026-12-14)
- <https://developer.wordpress.org/block-editor/explanations/architecture/data-flow/> (read 2026-12-14)
- <https://docs.slatejs.org/concepts/02-nodes> (read 2026-12-14)
- <https://docs.univer.ai/guides/docs/getting-started/installation> (read 2026-12-14)
- <https://editor.mina-massoud.com/demo> (read 2026-12-14)
- <https://editor.mina-massoud.com/manifest.webmanifest> (read 2026-12-14)
- <https://github.com/basecamp/lexxy#readme> (read 2026-12-14)
- <https://github.com/basecamp/lexxy/blob/main/test/browser/tests/paste/paste_into_quote.test.js> (read 2026-12-14)
- <https://github.com/basecamp/trix#readme> (read 2026-12-14)
- <https://github.com/basecamp/trix/blob/HEAD/src/test/test_helpers/fixtures/fixtures.js> (read 2026-12-14)
- <https://github.com/basecamp/trix> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5#readme> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/blob/master/packages/ckeditor5-block-quote/src/blockquoteediting.ts> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/blob/master/packages/ckeditor5/LICENSE.md> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5> (read 2026-12-14)
- <https://github.com/codex-team/editor.js#readme> (read 2026-12-14)
- <https://github.com/codex-team/editor.js/blob/HEAD/types/data-formats/output-data.d.ts> (read 2026-12-14)
- <https://github.com/codex-team/editor.js> (read 2026-12-14)
- <https://github.com/dream-num/univer#readme> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/core/src/docs/data-model/types.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/core/src/types/interfaces/i-document-data.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/commands/commands/doc-block-move.command.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/menu/paragraph-menu.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/menu/schema.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/views/__tests__/ParagraphMenu.spec.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/views/ParagraphMenu.tsx> (read 2026-12-14)
- <https://github.com/dream-num/univer/tree/dev/packages/docs-ui/src/commands/commands/table> (read 2026-12-14)
- <https://github.com/dream-num/univer> (read 2026-12-14)
- <https://github.com/facebook/lexical#readme> (read 2026-12-14)
- <https://github.com/facebook/lexical/blob/HEAD/packages/lexical/src/nodes/LexicalElementNode.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/HEAD/modules/hugerte/src/core/main/ts/schema/SchemaLookupTable.ts> (read 2026-12-14)
- <https://github.com/ianstormtaylor/slate#readme> (read 2026-12-14)
- <https://github.com/ianstormtaylor/slate> (read 2026-12-14)
- <https://github.com/mdx-editor/editor#readme> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/blob/main/docs/admonitions.md> (read 2026-12-14)
- <https://github.com/mdx-editor/editor> (read 2026-12-14)
- <https://github.com/meta/lexical> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown#readme> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-commonmark/src/node/blockquote.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown> (read 2026-12-14)
- <https://github.com/Milkdown/website/blob/main/docs/guide/collaborative-editing.md> (read 2026-12-14)
- <https://github.com/Milkdown/website/blob/main/docs/guide/getting-started.md> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor#readme> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/docs/SENIOR_ENGINEERING_GUIDE.md> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/package.json> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/app/docs/_sections/S15_Collaboration.tsx> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/components/BlockDragHandle.tsx> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/components/CollaborationProvider.tsx> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/components/CommandMenu.tsx> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/components/landing-v2.tsx> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/components/SelectionToolbar.tsx> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/starter-kit.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/index.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/types.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor> (read 2026-12-14)
- <https://github.com/nhn/tui.editor#readme> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap#readme> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/apps/vue/package.json> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/apps/vue/src/pages/Demo.vue> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/LICENSE> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/extensions/callout/src/callout.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/extensions/multi-column/src/extensions/column.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/react/package.json> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/extensions/extensions.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/extensions/starter-kit.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/vue/src/components/common/o-side-menu> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror#readme> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror-schema-basic/blob/HEAD/src/schema-basic.ts> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/markdown/guide/collab.md> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/markdown/guide/intro.md> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/pages/index.html> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl#readme> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/media/logo.svg> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/editor/NotectlEditor.ts> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/model/Document.ts> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/plugins/blockquote/BlockquotePlugin.ts> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/presets/FullPreset.ts> (read 2026-12-14)
- <https://github.com/tinymce/tinymce#readme> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/LICENSE.md> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/modules/tinymce/src/core/main/ts/schema/SchemaLookupTable.ts> (read 2026-12-14)
- <https://github.com/tinymce/tinymce> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote#readme> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/docs/content/docs/foundations/document-structure.mdx> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/LICENSE.txt> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/packages/core/src/blocks/defaultBlocks.ts> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/main/content/docs/installation/next.mdx> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/main/LICENSE> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/next/content/docs/(plugins> (read 2026-12-14)
- <https://github.com/udecode/plate> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap#readme> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap-docs/blob/main/content/docs/editor/getting-started/install/react.mdx> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/HEAD/packages/core/src/types.ts> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/HEAD/packages/starter-kit/src/starter-kit.ts> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/.vitepress/config/shared.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/content.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/for-frame.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/index.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/plugins.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next#readme> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/editor/src/init-default-config/config/toolbar.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/editor/src/register-builtin-modules/index.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/table-module/src/module/custom-types.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/yjs/package.json> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/README-en.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/HEAD/packages/block-editor/README.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/HEAD/packages/block-serialization-default-parser/README.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/trunk/LICENSE.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg> (read 2026-12-14)
- <https://github.com/xdan/jodit#readme> (read 2026-12-14)
- <https://github.com/xdan/jodit/blob/main/src/plugins/dtd/README.md> (read 2026-12-14)
- <https://github.com/xdan/jodit> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor#readme> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/HEAD/web/next-app-example/components/playground/examples/inject-plugins/initial-value.ts> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor> (read 2026-12-14)
- <https://mina-rich-editor.vercel.app> (read 2026-12-14)
- <https://prosemirror.net/docs/guide/> (read 2026-12-14)
- <https://raw.githubusercontent.com/dream-num/univer/dev/README.md> (read 2026-12-14)
- <https://registry.npmjs.org/@37signals%2Flexxy> (read 2026-12-14)
- <https://registry.npmjs.org/@block-kit/core> (read 2026-12-14)
- <https://registry.npmjs.org/@blocknote%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@blocknote%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@blocknote%2Fvue> (read 2026-12-14) (404: checked that this package does not exist)
- <https://registry.npmjs.org/@blocksuite%2Faffine> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Fangular> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Fvue> (read 2026-12-14)
- <https://registry.npmjs.org/@ckeditor%2Fckeditor5-angular> (read 2026-12-14)
- <https://registry.npmjs.org/@ckeditor%2Fckeditor5-react> (read 2026-12-14)
- <https://registry.npmjs.org/@ckeditor%2Fckeditor5-vue> (read 2026-12-14)
- <https://registry.npmjs.org/@deditor/react> (read 2026-12-14)
- <https://registry.npmjs.org/@do-md/core-react> (read 2026-12-14)
- <https://registry.npmjs.org/@docx-editor.dev/core> (read 2026-12-14)
- <https://registry.npmjs.org/@domternal/core> (read 2026-12-14)
- <https://registry.npmjs.org/@editorjs%2Feditorjs> (read 2026-12-14)
- <https://registry.npmjs.org/@editorjs%2Freact> (read 2026-12-14) (404: checked that this package does not exist)
- <https://registry.npmjs.org/@friendofsvelte/tipex> (read 2026-12-14)
- <https://registry.npmjs.org/@gravity-ui/markdown-editor> (read 2026-12-14)
- <https://registry.npmjs.org/@hufe921/canvas-editor> (read 2026-12-14)
- <https://registry.npmjs.org/@kolkov/angular-editor> (read 2026-12-14)
- <https://registry.npmjs.org/@lexical%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@lexical%2Fvue> (read 2026-12-14) (404: checked that this package does not exist)
- <https://registry.npmjs.org/@lexical%2Fyjs> (read 2026-12-14)
- <https://registry.npmjs.org/@lexkit/editor> (read 2026-12-14)
- <https://registry.npmjs.org/@livingdocs/editable.js> (read 2026-12-14)
- <https://registry.npmjs.org/@lobehub/editor> (read 2026-12-14)
- <https://registry.npmjs.org/@mdxeditor%2Feditor> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fcrepe> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fkit> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fplugin-collab> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fvue> (read 2026-12-14)
- <https://registry.npmjs.org/@mina-editor%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@mina-editor/core> (read 2026-12-14)
- <https://registry.npmjs.org/@notectl%2Fangular> (read 2026-12-14)
- <https://registry.npmjs.org/@notectl%2Fcollab> (read 2026-12-14; 404: checked that this package does not exist)
- <https://registry.npmjs.org/@notectl%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@notectl%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@notectl%2Fsvelte> (read 2026-12-14)
- <https://registry.npmjs.org/@notectl%2Fvue> (read 2026-12-14)
- <https://registry.npmjs.org/@notectl%2Fyjs> (read 2026-12-14; 404: checked that this package does not exist)
- <https://registry.npmjs.org/@notectl/core> (read 2026-12-14)
- <https://registry.npmjs.org/@opentiny/fluent-editor> (read 2026-12-14)
- <https://registry.npmjs.org/@platejs%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@platejs%2Fyjs> (read 2026-12-14)
- <https://registry.npmjs.org/@portabletext/editor> (read 2026-12-14)
- <https://registry.npmjs.org/@react-page/editor> (read 2026-12-14)
- <https://registry.npmjs.org/@slate-yjs%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@stackoverflow/stacks-editor> (read 2026-12-14)
- <https://registry.npmjs.org/@textbus/core> (read 2026-12-14)
- <https://registry.npmjs.org/@tinymce%2Ftinymce-angular> (read 2026-12-14)
- <https://registry.npmjs.org/@tinymce%2Ftinymce-react> (read 2026-12-14)
- <https://registry.npmjs.org/@tinymce%2Ftinymce-vue> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fextension-collaboration> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fpm> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fvue-2> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fvue-3> (read 2026-12-14)
- <https://registry.npmjs.org/@todoist/typist> (read 2026-12-14)
- <https://registry.npmjs.org/@umoteam/editor> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fdocs-ui> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fdocs> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fpreset-docs-collaboration> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fpreset-docs-core> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fpreset-docs-drawing> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fpresets> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Freact> (read 2026-12-14; 404: checked that this package does not exist)
- <https://registry.npmjs.org/@univerjs%2Fui-adapter-vue3> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs%2Fvue> (read 2026-12-14; 404: checked that this package does not exist)
- <https://registry.npmjs.org/@univerjs-pro%2Fcollaboration-client> (read 2026-12-14)
- <https://registry.npmjs.org/@univerjs/presets> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next%2Feditor-for-react> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next%2Feditor-for-vue2> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next%2Feditor-for-vue> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next%2Feditor> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next%2Fyjs-for-react> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next%2Fyjs-for-vue> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next%2Fyjs> (read 2026-12-14)
- <https://registry.npmjs.org/@wangeditor-next/editor> (read 2026-12-14)
- <https://registry.npmjs.org/@wordpress%2Fblock-editor> (read 2026-12-14)
- <https://registry.npmjs.org/@yiitap%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@yiitap%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@yiitap%2Fvue-preset> (read 2026-12-14)
- <https://registry.npmjs.org/@yiitap%2Fvue> (read 2026-12-14)
- <https://registry.npmjs.org/@yiitap/vue> (read 2026-12-14)
- <https://registry.npmjs.org/@yoopta%2Fcollaboration> (read 2026-12-14)
- <https://registry.npmjs.org/@yoopta%2Feditor> (read 2026-12-14)
- <https://registry.npmjs.org/aieditor> (read 2026-12-14)
- <https://registry.npmjs.org/banger-editor> (read 2026-12-14)
- <https://registry.npmjs.org/ckeditor5> (read 2026-12-14)
- <https://registry.npmjs.org/dante3> (read 2026-12-14)
- <https://registry.npmjs.org/edra> (read 2026-12-14)
- <https://registry.npmjs.org/hugerte> (read 2026-12-14)
- <https://registry.npmjs.org/jodit-react> (read 2026-12-14)
- <https://registry.npmjs.org/jodit> (read 2026-12-14)
- <https://registry.npmjs.org/lexical> (read 2026-12-14)
- <https://registry.npmjs.org/lite-editor> (read 2026-12-14)
- <https://registry.npmjs.org/mina-rich-editor> (read 2026-12-14)
- <https://registry.npmjs.org/mui-tiptap> (read 2026-12-14)
- <https://registry.npmjs.org/ngx-editor> (read 2026-12-14)
- <https://registry.npmjs.org/ngx-wig> (read 2026-12-14)
- <https://registry.npmjs.org/novel> (read 2026-12-14)
- <https://registry.npmjs.org/platejs> (read 2026-12-14)
- <https://registry.npmjs.org/prosekit> (read 2026-12-14)
- <https://registry.npmjs.org/prosemirror-collab> (read 2026-12-14)
- <https://registry.npmjs.org/prosemirror-view> (read 2026-12-14)
- <https://registry.npmjs.org/quill> (read 2026-12-14)
- <https://registry.npmjs.org/reactjs-tiptap-editor> (read 2026-12-14)
- <https://registry.npmjs.org/remirror> (read 2026-12-14)
- <https://registry.npmjs.org/rhino-editor> (read 2026-12-14)
- <https://registry.npmjs.org/roosterjs> (read 2026-12-14)
- <https://registry.npmjs.org/sceditor> (read 2026-12-14)
- <https://registry.npmjs.org/slate-react> (read 2026-12-14)
- <https://registry.npmjs.org/slate> (read 2026-12-14)
- <https://registry.npmjs.org/smartblock> (read 2026-12-14)
- <https://registry.npmjs.org/squire-rte> (read 2026-12-14)
- <https://registry.npmjs.org/summernote> (read 2026-12-14)
- <https://registry.npmjs.org/suneditor> (read 2026-12-14)
- <https://registry.npmjs.org/superdoc> (read 2026-12-14)
- <https://registry.npmjs.org/svelte-lexical> (read 2026-12-14)
- <https://registry.npmjs.org/tex-editor> (read 2026-12-14)
- <https://registry.npmjs.org/tinymce> (read 2026-12-14)
- <https://registry.npmjs.org/trix> (read 2026-12-14)
- <https://registry.npmjs.org/vditor> (read 2026-12-14)
- <https://registry.npmjs.org/vuetify-pro-tiptap> (read 2026-12-14)
- <https://samyssmile.github.io/notectl/playground/> (read 2026-12-14)
- <https://tiptap.dev/docs/editor/api/editor> (read 2026-12-14)
- <https://univer.ai/demo/docs> (read 2026-12-14)
- <https://univer.ai/favicon.svg> (read 2026-12-14)
- <https://wangeditor-next.github.io/demo/?lang=en> (read 2026-12-14)
- <https://wangeditor-next.github.io/docs/> (read 2026-12-14)
- <https://www.blocknotejs.org/docs/features/collaboration> (read 2026-12-14)
- <https://www.blocknotejs.org/docs/foundations/document-structure> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/apis/tinymce.editor/> (read 2026-12-14)
- <https://www.tiny.cloud/pricing/> (read 2026-12-14)
- <https://xdsoft.net/jodit/pro/> (read 2026-12-14)
- <https://yiitap.pileax.ai/api/component/overview> (read 2026-12-14)
- <https://yiitap.pileax.ai/api/component/react/yii-editor> (read 2026-12-14)
- <https://yiitap.pileax.ai/demo/vue> (read 2026-12-14)
- <https://yiitap.pileax.ai/guide/getting-started> (read 2026-12-14)
- <https://yiitap.pileax.ai/guide/introduction> (read 2026-12-14)
- <https://yiitap.pileax.ai/logo.svg> (read 2026-12-14)
- <https://yoopta.dev> (read 2026-12-14)
