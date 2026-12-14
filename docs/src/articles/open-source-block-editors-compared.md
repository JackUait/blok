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

We compared fifteen open-source editors that teams weigh against each other today, from Editor.js and Tiptap to ProseMirror and CKEditor 5.

Every fact comes from the project's own GitHub repo, npm package or docs, read on Dec 14, 2026. Star counts move daily, so take them as a snapshot.

## How we ranked them

- **25** editors checked: 24 candidates, plus Blok
- **18** still maintained: an npm release in the last 12 months, and not archived or deprecated
- **15** ranked: the 15 with the most points on ten measures

Ten measures give points, 20 in all. The first five are about the project: its data model, upkeep, adoption, license and framework reach. The other five are about what you get when you install it. Each is judged on the main package or the official default bundle the quick start uses, not on add-ons you install one by one. The total decides the order. Ties go to the higher block-model score, then to more GitHub stars.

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

### 6. [Gutenberg](https://github.com/WordPress/gutenberg)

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

### 7. [Trix](https://trix-editor.org)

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

### 8. [Yoopta-Editor](https://yoopta.dev)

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

### 9. [Lexical](https://lexical.dev)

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

### 10. [ProseMirror](https://prosemirror.net)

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

### 11. [Slate](https://docs.slatejs.org)

A customizable framework for building rich text editors, with all logic in plugins.

![Slate demo](/articles/open-source-block-editors-compared/slate.webp "The official demo at [slatejs.org/examples/richtext](https://www.slatejs.org/examples/richtext), with a short sample added, captured on Dec 14, 2026.")

- **License:** MIT
- **GitHub stars:** ≈31.8k as of 2026-12-14
- **Data format:** JSON (nested node tree)
- **Frameworks:** React, through the official `slate-react` view layer.
- **Collaboration:** Not built in. The README calls the data model collaboration-ready. Yjs support comes from `@slate-yjs/core`, a separate project.
- **Maintained:** yes. Last npm release `slate` 0.147.8 on 2026-12-07.
- **What you get:** Nested blocks: yes. Ready-made UI: none, you build the controls. Paid parts: none. Blocks in the package: 2 or fewer. Free live collaboration: no.
- **Score:** 11 of 20 (block 2, maintenance 2, adoption 3, license 2, reach 0, nesting 1, ui 0, free 1, blocks 0, collab 0)

A Slate document is a nested, recursive tree of plain JSON objects. You define your own element types, so the model fits your domain. Slate is a framework, not a finished editor. Its logic comes from plugins you pick or write, and it is still on 0.x versions.

**Pick it if** you build in React and want full control of the document model.

### 12. [Plate](https://platejs.org)

A plugin system and component kit for building editors on Slate.

![Plate demo](/articles/open-source-block-editors-compared/plate.webp "The official demo at [platejs.org/view/editor-ai](https://platejs.org/view/editor-ai), captured on Dec 14, 2026.")

- **License:** MIT for the open-source packages. `@plate-pro/*` and some templates are commercial.
- **GitHub stars:** ≈16.8k as of 2026-12-14
- **Data format:** JSON (Slate node tree)
- **Frameworks:** React (`react` is a peer dependency of `@platejs/core`).
- **Collaboration:** Yes, through the `@platejs/yjs` plugin.
- **Maintained:** yes. Last npm release `platejs` 53.5.8 on 2026-12-04.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: yes. Blocks in the package: 2 or fewer. Free live collaboration: yes.
- **Score:** 11 of 20 (block 2, maintenance 2, adoption 2, license 2, reach 0, nesting 1, ui 1, free 0, blocks 0, collab 1)

Plate adds plugins and copy-in UI kits on top of Slate. Its README shows starters you create with the shadcn CLI, including an AI editor starter. It inherits Slate's React tie and node-tree model. Some starters and modules are paid, per the README's license section.

**Pick it if** you like Slate's model but want ready plugins and shadcn-style components.

### 13. [TinyMCE](https://www.tiny.cloud)

An HTML WYSIWYG editor with official components for the major frameworks.

![TinyMCE demo](/articles/open-source-block-editors-compared/tinymce.webp "The official demo at [tiny.cloud/docs/tinymce/latest/full-featured-open-source-demo](https://www.tiny.cloud/docs/tinymce/latest/full-featured-open-source-demo/), captured on Dec 14, 2026.")

- **License:** GPL-2.0-or-later
- **GitHub stars:** ≈16.3k as of 2026-12-14
- **Data format:** HTML
- **Frameworks:** Plain JavaScript, plus official `@tinymce/tinymce-react`, `-vue` and `-angular`.
- **Collaboration:** Not verified in the open-source core. The README points teams that need collaboration to Tiny's sales team.
- **Maintained:** yes. Last npm release `tinymce` 8.11.1 on 2026-12-03.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: yes. Blocks in the package: 8 or more. Free live collaboration: no.
- **Score:** 10 of 20 (block 0, maintenance 2, adoption 2, license 0, reach 2, nesting 1, ui 1, free 0, blocks 2, collab 0)

TinyMCE has official React, Vue and Angular components and an API for custom UI parts. `getContent()` returns cleaned HTML. It is a page editor, not a block editor. The GPL license may not suit closed-source apps.

**Pick it if** you need a familiar HTML editor and GPL works for you.

### 14. [CKEditor 5](https://ckeditor.com/ckeditor-5/)

A TypeScript rich text editor with a custom data model and virtual DOM.

![CKEditor 5 demo](/articles/open-source-block-editors-compared/ckeditor5.webp "The official demo at [ckeditor.com/ckeditor-5/demo/feature-rich](https://ckeditor.com/ckeditor-5/demo/feature-rich/), captured on Dec 14, 2026.")

- **License:** GPL-2.0-or-later or commercial
- **GitHub stars:** ≈10.5k as of 2026-12-14
- **Data format:** HTML by default (swappable data processor)
- **Frameworks:** Plain JavaScript, plus official React, Vue and Angular integrations.
- **Collaboration:** Yes, but real-time collaboration is a premium feature on paid plans.
- **Maintained:** yes. Last npm release `ckeditor5` 49.2.1 on 2026-12-08.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: yes. Blocks in the package: 8 or more. Free live collaboration: no.
- **Score:** 10 of 20 (block 0, maintenance 2, adoption 1, license 0, reach 2, nesting 1, ui 2, free 0, blocks 2, collab 0)

CKEditor 5 has a deep feature set and its own document model under an HTML output. Official React, Vue and Angular integrations are maintained by the vendor. Free use is under GPL. Real-time collaboration needs a paid plan, per its docs.

**Pick it if** you need an enterprise-grade HTML editor and can buy a license.

### 15. [HugeRTE](https://github.com/hugerte/hugerte)

An MIT-licensed fork of TinyMCE that edits HTML.

![HugeRTE demo](/articles/open-source-block-editors-compared/hugerte.webp "The official demo at [hugerte.org](https://hugerte.org/), with a short sample added, captured on Dec 14, 2026. The site has no light mode.")

- **License:** MIT
- **GitHub stars:** 645 as of 2026-12-14
- **Data format:** HTML
- **Frameworks:** Plain JavaScript, plus `@hugerte/hugerte-react`, `@hugerte/hugerte-vue` and `@hugerte/hugerte-angular`.
- **Collaboration:** No official package found.
- **Maintained:** yes. Last npm release `hugerte` 1.0.15 on 2026-10-25.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: none. Blocks in the package: 8 or more. Free live collaboration: no.
- **Score:** 10 of 20 (block 0, maintenance 1, adoption 0, license 2, reach 2, nesting 1, ui 1, free 1, blocks 2, collab 0)

HugeRTE keeps TinyMCE's way of editing HTML under the MIT license. It comes with official wrappers for React, Vue and Angular. Its plugins ship in the same package, so tables, media and code samples need no extra install. It is a young project with few stars.

**Pick it if** you want TinyMCE-style HTML editing under MIT, with no paid tier.

## All fifteen side by side

| # | Editor | License | Stars | Data format | Frameworks | Collaboration | Last release | Score |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [Blok](https://github.com/JackUait/blok) | Apache-2.0 | 68 | JSON (blocks) | Plain JS, React, Vue, Angular | Yes (Yjs) | 2026-12-09 | 17 |
| 2 | [Editor.js](https://github.com/codex-team/editor.js) | Apache-2.0 | ≈32.0k | JSON (blocks) | Plain JS | On roadmap, not finished | 2026-09-17 | 14 |
| 3 | [BlockNote](https://github.com/TypeCellOS/BlockNote) | MPL-2.0 (XL: GPL-3.0 or commercial) | ≈10.4k | JSON (blocks with nested children) | React | Yes (Yjs) | 2026-12-06 | 14 |
| 4 | [Tiptap](https://github.com/ueberdosis/tiptap) | MIT | ≈39.3k | JSON or HTML | Plain JS, React, Vue 2, Vue 3 | Yes (Yjs) | 2026-12-07 | 14 |
| 5 | [Milkdown](https://github.com/Milkdown/milkdown) | MIT | ≈12.1k | Markdown | Plain JS, React, Vue | Yes (Yjs plugin) | 2026-12-09 | 14 |
| 6 | [Gutenberg](https://github.com/WordPress/gutenberg) | GPL-2.0-or-later | ≈11.8k | Block tree, saved as HTML with block comment delimiters | React | Not verified | 2026-12-02 | 13 |
| 7 | [Trix](https://github.com/basecamp/trix) | MIT | ≈20.0k | HTML through a form field, or JSON editor state | Plain JS (custom element) | Not verified | 2026-12-10 | 13 |
| 8 | [Yoopta-Editor](https://github.com/yoopta-editor/Yoopta-Editor) | MIT | ≈3.1k | JSON (Yoopta block value) | React | Yes (Yjs) | 2026-05-11 | 12 |
| 9 | [Lexical](https://github.com/meta/lexical) | MIT | ≈24.1k | JSON, Markdown or HTML | Plain JS, React | Yes (Yjs) | 2026-12-02 | 12 |
| 10 | [ProseMirror](https://github.com/ProseMirror/prosemirror) | MIT | ≈8.7k | JSON (node tree, via `toJSON`) | Plain JS | Yes (central authority) | 2026-12-09 | 12 |
| 11 | [Slate](https://github.com/ianstormtaylor/slate) | MIT | ≈31.8k | JSON (nested node tree) | React | Separate project (slate-yjs) | 2026-12-07 | 11 |
| 12 | [Plate](https://github.com/udecode/plate) | MIT (Pro modules commercial) | ≈16.8k | JSON (Slate node tree) | React | Yes (Yjs plugin) | 2026-12-04 | 11 |
| 13 | [TinyMCE](https://github.com/tinymce/tinymce) | GPL-2.0-or-later | ≈16.3k | HTML | Plain JS, React, Vue, Angular | Not verified (README points to sales) | 2026-12-03 | 10 |
| 14 | [CKEditor 5](https://github.com/ckeditor/ckeditor5) | GPL-2.0-or-later or commercial | ≈10.5k | HTML by default (swappable data processor) | Plain JS, React, Vue, Angular | Premium (paid) | 2026-12-08 | 10 |
| 15 | [HugeRTE](https://github.com/hugerte/hugerte) | MIT | 645 | HTML | Plain JS, React, Vue, Angular | No official package found | 2026-10-25 | 10 |

Stars and release dates were read on 2026-12-14. ProseMirror's star count is frozen on its archived GitHub mirror.

## GitHub stars

Adoption is only one of the five measures. Here it is on its own, most stars first, on a plain linear scale.

::figure stars

## Who did not make the list

These candidates were left out. None of the reasons is about quality.

- **Quill.** It has about 47.4k stars, the most of any candidate. But its last npm release, 2.0.3, came out on 2024-11-30, and its repo was last pushed on 2025-07-25.
- **Novel.** Its last npm release, 1.0.2, came out on 2025-01-18.
- **Remirror.** Its last npm release, 3.0.3, came out on 2025-08-02.
- **BlockSuite.** Its last npm release, 0.22.4, came out on 2025-07-01.
- **Summernote.** Its last npm release, 0.9.1, came out on 2024-10-09.
- **Toast UI Editor.** Its README says the project is deprecated and no longer maintained, and the repo is archived.
- **Outline's editor.** Its standalone repo, `outline/rich-markdown-editor`, is archived. Its last push was on 2022-01-17.
- **MDXEditor**, **Jodit** and **Lexxy.** All three are maintained and MIT-licensed, but they placed 16th, 17th and 18th, with 9, 8 and 7 points. MDXEditor is a Markdown editor for React. Jodit is an HTML editor with paid Pro plugins. Lexxy is a Rails editor built on Lexical.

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

This article is published on Blok's own site. To keep the ranking fair, Blok was scored with the same ten measures and read from the same kind of sources as every other editor: its repo, its npm package and its docs. The five measures of what you get were added after the first draft and were then applied to all 18 maintained editors the same way. Blok places first on them. On adoption it scores zero, and the editors around it have tens of thousands of stars.

## Sources
All read on 2026-12-14. `api.github.com` pages give stars, license and push dates. `registry.npmjs.org` pages give versions, release dates, licenses and dependencies.

- <https://api.github.com/repos/JackUait/blok> (read 2026-12-14)
- <https://api.github.com/repos/Milkdown/milkdown> (read 2026-12-14)
- <https://api.github.com/repos/ProseMirror/prosemirror> (read 2026-12-14)
- <https://api.github.com/repos/TypeCellOS/BlockNote> (read 2026-12-14)
- <https://api.github.com/repos/WordPress/gutenberg> (read 2026-12-14)
- <https://api.github.com/repos/basecamp/lexxy> (read 2026-12-14)
- <https://api.github.com/repos/basecamp/trix> (read 2026-12-14)
- <https://api.github.com/repos/ckeditor/ckeditor5> (read 2026-12-14)
- <https://api.github.com/repos/codex-team/editor.js> (read 2026-12-14)
- <https://api.github.com/repos/facebook/lexical> (read 2026-12-14)
- <https://api.github.com/repos/hugerte/hugerte> (read 2026-12-14)
- <https://api.github.com/repos/ianstormtaylor/slate> (read 2026-12-14)
- <https://api.github.com/repos/mdx-editor/editor> (read 2026-12-14)
- <https://api.github.com/repos/nhn/tui.editor> (read 2026-12-14)
- <https://api.github.com/repos/outline/rich-markdown-editor> (read 2026-12-14)
- <https://api.github.com/repos/remirror/remirror> (read 2026-12-14)
- <https://api.github.com/repos/slab/quill> (read 2026-12-14)
- <https://api.github.com/repos/steven-tey/novel> (read 2026-12-14)
- <https://api.github.com/repos/summernote/summernote> (read 2026-12-14)
- <https://api.github.com/repos/tinymce/tinymce> (read 2026-12-14)
- <https://api.github.com/repos/toeverything/blocksuite> (read 2026-12-14)
- <https://api.github.com/repos/udecode/plate> (read 2026-12-14)
- <https://api.github.com/repos/ueberdosis/tiptap> (read 2026-12-14)
- <https://api.github.com/repos/xdan/jodit> (read 2026-12-14)
- <https://api.github.com/repos/yoopta-editor/Yoopta-Editor> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/api/module_core_editor_editor-Editor.html> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/features/collaboration/real-time-collaboration/real-time-collaboration.html> (read 2026-12-14)
- <https://developer.wordpress.org/block-editor/explanations/architecture/data-flow/> (read 2026-12-14)
- <https://docs.slatejs.org/concepts/02-nodes> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown#readme> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror#readme> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote#readme> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/LICENSE.txt> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/trunk/LICENSE.md> (read 2026-12-14)
- <https://github.com/basecamp/lexxy#readme> (read 2026-12-14)
- <https://github.com/basecamp/trix> (read 2026-12-14)
- <https://github.com/basecamp/trix#readme> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5#readme> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/blob/master/packages/ckeditor5/LICENSE.md> (read 2026-12-14)
- <https://github.com/codex-team/editor.js> (read 2026-12-14)
- <https://github.com/codex-team/editor.js#readme> (read 2026-12-14)
- <https://github.com/facebook/lexical#readme> (read 2026-12-14)
- <https://github.com/ianstormtaylor/slate> (read 2026-12-14)
- <https://github.com/ianstormtaylor/slate#readme> (read 2026-12-14)
- <https://github.com/mdx-editor/editor> (read 2026-12-14)
- <https://github.com/mdx-editor/editor#readme> (read 2026-12-14)
- <https://github.com/meta/lexical> (read 2026-12-14)
- <https://github.com/nhn/tui.editor#readme> (read 2026-12-14)
- <https://github.com/tinymce/tinymce> (read 2026-12-14)
- <https://github.com/tinymce/tinymce#readme> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/LICENSE.md> (read 2026-12-14)
- <https://github.com/udecode/plate> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/main/LICENSE> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap#readme> (read 2026-12-14)
- <https://github.com/xdan/jodit> (read 2026-12-14)
- <https://github.com/xdan/jodit#readme> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor#readme> (read 2026-12-14)
- <https://prosemirror.net/docs/guide/> (read 2026-12-14)
- <https://registry.npmjs.org/@37signals%2Flexxy> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Fvue> (read 2026-12-14)
- <https://registry.npmjs.org/@bloklabs%2Fangular> (read 2026-12-14)
- <https://registry.npmjs.org/@blocknote%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@blocknote%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@blocknote%2Fvue> (read 2026-12-14) (404: checked that this package does not exist)
- <https://registry.npmjs.org/@blocksuite%2Faffine> (read 2026-12-14)
- <https://registry.npmjs.org/@ckeditor%2Fckeditor5-angular> (read 2026-12-14)
- <https://registry.npmjs.org/@ckeditor%2Fckeditor5-react> (read 2026-12-14)
- <https://registry.npmjs.org/@ckeditor%2Fckeditor5-vue> (read 2026-12-14)
- <https://registry.npmjs.org/@editorjs%2Feditorjs> (read 2026-12-14)
- <https://registry.npmjs.org/@editorjs%2Freact> (read 2026-12-14) (404: checked that this package does not exist)
- <https://registry.npmjs.org/@lexical%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@lexical%2Fvue> (read 2026-12-14) (404: checked that this package does not exist)
- <https://registry.npmjs.org/@lexical%2Fyjs> (read 2026-12-14)
- <https://registry.npmjs.org/@mdxeditor%2Feditor> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fcrepe> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fkit> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fplugin-collab> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@milkdown%2Fvue> (read 2026-12-14)
- <https://registry.npmjs.org/@platejs%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@platejs%2Fyjs> (read 2026-12-14)
- <https://registry.npmjs.org/@slate-yjs%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@tinymce%2Ftinymce-angular> (read 2026-12-14)
- <https://registry.npmjs.org/@tinymce%2Ftinymce-react> (read 2026-12-14)
- <https://registry.npmjs.org/@tinymce%2Ftinymce-vue> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fcore> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fextension-collaboration> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fpm> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Freact> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fvue-2> (read 2026-12-14)
- <https://registry.npmjs.org/@tiptap%2Fvue-3> (read 2026-12-14)
- <https://registry.npmjs.org/@wordpress%2Fblock-editor> (read 2026-12-14)
- <https://registry.npmjs.org/@yoopta%2Fcollaboration> (read 2026-12-14)
- <https://registry.npmjs.org/@yoopta%2Feditor> (read 2026-12-14)
- <https://registry.npmjs.org/ckeditor5> (read 2026-12-14)
- <https://registry.npmjs.org/hugerte> (read 2026-12-14)
- <https://registry.npmjs.org/jodit> (read 2026-12-14)
- <https://registry.npmjs.org/jodit-react> (read 2026-12-14)
- <https://registry.npmjs.org/lexical> (read 2026-12-14)
- <https://registry.npmjs.org/novel> (read 2026-12-14)
- <https://registry.npmjs.org/platejs> (read 2026-12-14)
- <https://registry.npmjs.org/prosemirror-collab> (read 2026-12-14)
- <https://registry.npmjs.org/prosemirror-view> (read 2026-12-14)
- <https://registry.npmjs.org/quill> (read 2026-12-14)
- <https://registry.npmjs.org/remirror> (read 2026-12-14)
- <https://registry.npmjs.org/slate> (read 2026-12-14)
- <https://registry.npmjs.org/slate-react> (read 2026-12-14)
- <https://registry.npmjs.org/summernote> (read 2026-12-14)
- <https://registry.npmjs.org/tinymce> (read 2026-12-14)
- <https://registry.npmjs.org/trix> (read 2026-12-14)
- <https://tiptap.dev/docs/editor/api/editor> (read 2026-12-14)
- <https://www.blocknotejs.org/docs/features/collaboration> (read 2026-12-14)
- <https://www.blocknotejs.org/docs/foundations/document-structure> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/apis/tinymce.editor/> (read 2026-12-14)
- <https://ckeditor.com/pricing/> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-commonmark/src/node/blockquote.ts> (read 2026-12-14)
- <https://github.com/Milkdown/website/blob/main/docs/guide/collaborative-editing.md> (read 2026-12-14)
- <https://github.com/Milkdown/website/blob/main/docs/guide/getting-started.md> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror-schema-basic/blob/HEAD/src/schema-basic.ts> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/markdown/guide/collab.md> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/markdown/guide/intro.md> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/pages/index.html> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/docs/content/docs/foundations/document-structure.mdx> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/packages/core/src/blocks/defaultBlocks.ts> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/HEAD/packages/block-editor/README.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/HEAD/packages/block-serialization-default-parser/README.md> (read 2026-12-14)
- <https://github.com/basecamp/lexxy/blob/main/test/browser/tests/paste/paste_into_quote.test.js> (read 2026-12-14)
- <https://github.com/basecamp/trix/blob/HEAD/src/test/test_helpers/fixtures/fixtures.js> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/blob/master/packages/ckeditor5-block-quote/src/blockquoteediting.ts> (read 2026-12-14)
- <https://github.com/codex-team/editor.js/blob/HEAD/types/data-formats/output-data.d.ts> (read 2026-12-14)
- <https://github.com/facebook/lexical/blob/HEAD/packages/lexical/src/nodes/LexicalElementNode.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/HEAD/modules/hugerte/src/core/main/ts/schema/SchemaLookupTable.ts> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/blob/main/docs/admonitions.md> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/modules/tinymce/src/core/main/ts/schema/SchemaLookupTable.ts> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/main/content/docs/installation/next.mdx> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/next/content/docs/(plugins> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap-docs/blob/main/content/docs/editor/getting-started/install/react.mdx> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/HEAD/packages/core/src/types.ts> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/HEAD/packages/starter-kit/src/starter-kit.ts> (read 2026-12-14)
- <https://github.com/xdan/jodit/blob/main/src/plugins/dtd/README.md> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/HEAD/web/next-app-example/components/playground/examples/inject-plugins/initial-value.ts> (read 2026-12-14)
- <https://www.tiny.cloud/pricing/> (read 2026-12-14)
- <https://xdsoft.net/jodit/pro/> (read 2026-12-14)
- <https://yoopta.dev> (read 2026-12-14)
