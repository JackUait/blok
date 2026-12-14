---
title: "10 best open-source rich text editors for JavaScript"
slug: open-source-block-editors-compared
description: "The ten best of 63 maintained open-source rich text and block editors, ranked on ten measures: how the project is run and what you get, every fact sourced."
date: 2026-12-14
readingTime: "10 min"
---

# 10 best open-source rich text editors for JavaScript

::figure cover

Your editor decides the format every document is saved in. Switch later, and all of that content has to be migrated. So it pays to pick well the first time.

We checked 80 open-source editors and ranked the 10 that score highest, from Editor.js and Tiptap to Gutenberg and Plate.

Every fact comes from the project's own GitHub repo, npm package or docs, read on Dec 14, 2026. Star counts move daily, so take them as a snapshot.

## How we ranked them

- **80** editors checked
- **63** still maintained
- **10** ranked

Ten measures give points, 28 in all. Five are about the project, and five are about what you get when you install it.

- **The total decides the order.** Ties go to the higher block-model score, then to more GitHub stars.
- **The main package counts.** Each measure is judged on the main package, or the default bundle the quick start uses.
- **Block types are measured against Notion.** They also count official add-ons, published by the editor's own maintainers. A math block counts when the editor renders it, even through a code block's language. A PDF block counts when the editor shows the PDF in a viewer, inline or in a dialog.

Where the candidates come from:

- **24 well-known editors.**
- **Every editor GitHub search found** with at least 100 stars and a push in the last 12 months. Search misses poorly tagged editors, so a few may be missing.
- **Two separate checks for each.** Where they disagreed, we read the sources again and kept the lower score, unless the sources showed otherwise.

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
| Block types | 0 to 10 | Notion is the yardstick: we count which of the 23 rich block types Notion offers an editor has, in its core package or official add-ons. Each counts by what it lets you build. A database counts 4. A table, columns, tabs, page link, table of contents, math equation or synced block counts 3. An embed, bookmark, video, audio, file, PDF, toggle, callout, code block or template button counts 2. An image, quote, divider, to-do or breadcrumb counts 1. The points are the share of the 50 possible, out of 10. |
| Free collaboration | 0 to 1 | 1: real-time collaboration, free and open source, from the maintainers. 0: paid, third-party or missing. |

We used stars, not npm downloads, for adoption. Downloads count indirect installs. For example, `prosemirror-view` is pulled in by Tiptap, BlockNote and Milkdown, so its download count says little about direct use.

Block types weighs most, up to 10 points, because the blocks an editor offers are what you can build with it. Notion sets the list of types, and a database is worth far more than a divider, so each type counts by what it lets you build. Block model comes next, because this is a comparison of editors for structured content. If your content is classic HTML pages, weigh it less and read the facts directly.

## The scores at a glance

Each bar is one editor's total out of 28, split into the project's measures and what you get. Hover a part to see the points behind it.

::figure scores

## The ranking

### 1. [Blok](https://blokeditor.com)

A headless block editor in the style of Notion that saves typed JSON blocks.

![Blok demo](/articles/open-source-block-editors-compared/blok.webp)

- **License:** Apache-2.0
- **GitHub stars:** 68 as of 2026-12-14
- **Data format:** JSON (blocks)
- **Saves as:** JSON (blocks)
- **Works with:** Plain JS, React, Vue, Angular
- **Frameworks:** Plain JavaScript, plus official `@bloklabs/react`, `@bloklabs/vue` and `@bloklabs/angular`.
- **Collaboration:** Yes, on Yjs, built in. The server comes in Node, Go, Rust and .NET.
- **Maintained:** yes. Last npm release `@bloklabs/core` 3.0.2 on 2026-12-09.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Block types: 20 of Notion's 23, 9 of 10 points. Free live collaboration: yes.
- **Score:** 24 of 28 (block 4, maintenance 2, adoption 0, license 2, reach 2, nesting 1, ui 2, free 1, blocks 9, collab 1)

Blok is the editor this site documents, so read this entry with that in mind. It got the same measures and the same kind of sources as every other entry. It started as a fork of Editor.js and keeps its JSON blocks, but blocks can now hold other blocks. It ships its own toolbox, block menu, inline toolbar and drag handle, and more than 20 block tools, from tables and toggles to databases. Nothing is paid. Adoption is its weak spot: 68 stars puts it at zero on that measure.

**Pick it if** you want Notion-style blocks saved as JSON, with official React, Vue and Angular packages.

### 2. [Yoopta-Editor](https://yoopta.dev)

A block-based React editor built on Slate, aimed at Notion-like apps.

- **License:** MIT
- **GitHub stars:** ≈3.1k as of 2026-12-14
- **Data format:** JSON (Yoopta block value)
- **Saves as:** JSON (Yoopta block value)
- **Works with:** React
- **Frameworks:** React (README: built for React apps).
- **Collaboration:** Yes, through `@yoopta/collaboration` on Yjs.
- **Maintained:** yes. Last npm release `@yoopta/editor` 6.0.5 on 2026-05-11.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Block types: 14 of Notion's 23, 6 of 10 points. Free live collaboration: yes.
- **Score:** 18 of 28 (block 4, maintenance 1, adoption 0, license 2, reach 0, nesting 1, ui 2, free 1, blocks 6, collab 1)

The README lists a headless core, 20+ ready plugins and pre-built UI parts such as a slash menu and block actions. It exports HTML, Markdown, plain text and email templates. It is React only. Its last npm release was in May 2026, and its adoption is small next to the leaders.

**Pick it if** you want a Notion-like block editor in React under a permissive license.

### 3. [Gutenberg](https://github.com/WordPress/gutenberg)

The WordPress block editor, also published as standalone npm packages.

![Gutenberg demo](/articles/open-source-block-editors-compared/gutenberg.webp)

- **License:** GPL-2.0-or-later (contributions since 2021 also MPL-2.0)
- **GitHub stars:** ≈11.8k as of 2026-12-14
- **Data format:** Block tree, saved as HTML with block comment delimiters
- **Saves as:** Block tree, saved as HTML with block comment delimiters
- **Works with:** React
- **Frameworks:** React (peer dependency of `@wordpress/block-editor`).
- **Collaboration:** Not verified.
- **Maintained:** yes. Last npm release `@wordpress/block-editor` 20.2.0 on 2026-12-02.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Block types: 17 of Notion's 23, 7 of 10 points. Free live collaboration: yes.
- **Score:** 18 of 28 (block 3, maintenance 2, adoption 1, license 0, reach 0, nesting 1, ui 2, free 1, blocks 7, collab 1)

Every piece of content is a block, and the in-memory form is a tree of block objects. Saved posts keep block names and attributes in HTML comments, so the HTML stays readable by other tools. The packages come from WordPress, need React and are GPL-licensed. That makes it a harder fit for a closed-source app outside WordPress.

**Pick it if** you build for WordPress, or GPL suits your project.

### 4. [Plate](https://platejs.org)

A plugin system and component kit for building editors on Slate.

![Plate demo](/articles/open-source-block-editors-compared/plate.webp)

- **License:** MIT for the open-source packages. `@plate-pro/*` and some templates are commercial.
- **GitHub stars:** ≈16.8k as of 2026-12-14
- **Data format:** JSON (Slate node tree)
- **Saves as:** JSON (Slate node tree)
- **Works with:** React
- **Frameworks:** React (`react` is a peer dependency of `@platejs/core`).
- **Collaboration:** Yes, through the `@platejs/yjs` plugin.
- **Maintained:** yes. Last npm release `platejs` 53.5.8 on 2026-12-04.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: yes. Block types: 17 of Notion's 23, 7 of 10 points. Free live collaboration: yes.
- **Score:** 18 of 28 (block 2, maintenance 2, adoption 2, license 2, reach 0, nesting 1, ui 1, free 0, blocks 7, collab 1)

Plate adds plugins and copy-in UI kits on top of Slate. Its README shows starters you create with the shadcn CLI, including an AI editor starter. It inherits Slate's React tie and node-tree model. Some starters and modules are paid, per the README's license section.

**Pick it if** you like Slate's model but want ready plugins and shadcn-style components.

### 5. [Editor.js](https://editorjs.io)

A block-style editor that saves clean JSON instead of HTML.

![Editor.js demo](/articles/open-source-block-editors-compared/editorjs.webp)

- **License:** Apache-2.0
- **GitHub stars:** ≈32.0k as of 2026-12-14
- **Data format:** JSON (blocks)
- **Saves as:** JSON (blocks)
- **Works with:** Plain JS
- **Frameworks:** Plain JavaScript. No official framework adapter found (`@editorjs/react` does not exist on npm).
- **Collaboration:** In progress. The README roadmap marks five collaboration steps done and one open: update basic tools to fit the new API.
- **Maintained:** yes. Last npm release `@editorjs/editorjs` 2.31.7 on 2026-09-17.
- **What you get:** Nested blocks: no. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Block types: 10 of Notion's 23, 3 of 10 points. Free live collaboration: no.
- **Score:** 17 of 28 (block 4, maintenance 1, adoption 3, license 2, reach 1, nesting 0, ui 2, free 1, blocks 3, collab 0)

Editor.js outputs JSON, and its README says that JSON can feed web, mobile and other targets. Blocks come as separate tools, such as `@editorjs/header`, so you add only the ones you need. The README roadmap still lists block drag and drop, cross-block selection and cross-block caret moving as open items. Its last npm release is older than most others here.

**Pick it if** you want a block editor with plain JSON output and no framework lock-in.

### 6. [BlockNote](https://www.blocknotejs.org)

A block-based React editor in the style of Notion, built on ProseMirror and Tiptap.

![BlockNote demo](/articles/open-source-block-editors-compared/blocknote.webp)

- **License:** MPL-2.0, except the `@blocknote/xl-*` packages (GPL-3.0 or commercial)
- **GitHub stars:** ≈10.4k as of 2026-12-14
- **Data format:** JSON (blocks with nested children)
- **Saves as:** JSON (blocks with nested children)
- **Works with:** React
- **Frameworks:** React (`@blocknote/react`, with Mantine and shadcn UI packages). No official Vue package found on npm.
- **Collaboration:** Yes, on Yjs.
- **Maintained:** yes. Last npm release `@blocknote/core` 0.57.1 on 2026-12-06.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: yes. Block types: 12 of Notion's 23, 5 of 10 points. Free live collaboration: yes.
- **Score:** 17 of 28 (block 4, maintenance 2, adoption 1, license 1, reach 0, nesting 1, ui 2, free 0, blocks 5, collab 1)

A BlockNote document is a JSON array of blocks, each with an id, type, props, content and children. `@blocknote/react` comes with a fully styled UI, so you get a working editor fast. It is React only. MPL-2.0 asks you to publish changes to its own files, and the XL packages need GPL-3.0 or a paid license.

**Pick it if** you want a Notion-like block editor in React with little setup.

### 7. [Tiptap](https://tiptap.dev)

A headless, framework-agnostic editor built on ProseMirror and extended through extensions.

![Tiptap demo](/articles/open-source-block-editors-compared/tiptap.webp)

- **License:** MIT
- **GitHub stars:** ≈39.3k as of 2026-12-14
- **Data format:** JSON or HTML
- **Saves as:** JSON or HTML
- **Works with:** Plain JS, React, Vue 2, Vue 3
- **Frameworks:** Plain JavaScript, plus official `@tiptap/react`, `@tiptap/vue-2` and `@tiptap/vue-3`.
- **Collaboration:** Yes, on Yjs, through `@tiptap/extension-collaboration` and the open-source Hocuspocus backend.
- **Maintained:** yes. Last npm release `@tiptap/core` 3.35.2 on 2026-12-07.
- **What you get:** Nested blocks: yes. Ready-made UI: none, you build the controls. Paid parts: yes. Block types: 11 of Notion's 23, 4 of 10 points. Free live collaboration: yes.
- **Score:** 17 of 28 (block 2, maintenance 2, adoption 3, license 2, reach 2, nesting 1, ui 0, free 0, blocks 4, collab 1)

Tiptap ships no UI, so you design every control yourself. The README counts over 100 extensions, and `getJSON()` and `getHTML()` give you either format. The document is a ProseMirror node tree, not a list of blocks. The README lists Pro Extensions for commenting, versioning, document conversion and AI. The screenshot shows the Notion-like template on tiptap.dev, which Tiptap's docs mark as paid.

**Pick it if** you want a widely used headless core with first-party React and Vue packages.

### 8. [Univer](https://univer.ai)

An Office SDK from DreamNum. Next to its better-known spreadsheet, it has an open-source Docs editor that draws pages on a canvas.

![Univer demo](/articles/open-source-block-editors-compared/univer.webp)

- **License:** Apache-2.0 for the open-source packages. Collaboration, file conversion and other commercial plugins are licensed separately.
- **GitHub stars:** ≈32.6k as of 2026-12-14 (one repo for Sheets and Docs)
- **Data format:** JSON (`IDocumentData`: one text stream, with paragraphs, styles, tables and block ranges marked by offsets)
- **Saves as:** JSON (one text stream with ranges)
- **Works with:** Plain JS
- **Frameworks:** Plain JavaScript: `createUniver` mounts it into a container. Its UI is built on React, which is a peer dependency. The docs have setup guides for React, Vue and Angular, but no official wrapper package was found on npm (`@univerjs/react` and `@univerjs/vue` do not exist).
- **Collaboration:** Yes, but paid. `@univerjs/preset-docs-collaboration` depends on `@univerjs-pro` packages under the "Univer Office SDK Licensing" license. The README puts real-time collaboration in the separately licensed Server SDK.
- **Maintained:** yes. Last npm release `@univerjs/preset-docs-core` 1.6.3 on 2026-12-05.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: yes. Block types: 10 of Notion's 23, 4 of 10 points. Free live collaboration: no.
- **Score:** 17 of 28 (block 2, maintenance 2, adoption 3, license 2, reach 1, nesting 1, ui 2, free 0, blocks 4, collab 0)

Univer is best known as a spreadsheet, and its star count covers the whole repo, Sheets included. The Docs editor lays text out in pages, with headers, footers and section breaks. It saves one text stream with ranges for paragraphs, styles and tables, not a list of blocks. The core preset ships a ribbon toolbar and a paragraph handle you can drag, with a menu that inserts lists, tables and lines. The screenshot shows the official demo, which Univer's README says includes commercial features. Its callouts, quotes and code blocks are not in the open-source repo, and collaboration needs a commercial license.

**Pick it if** you want a page-based document editor next to an open-source spreadsheet, and can pay for collaboration.

### 9. [Yiitap](https://yiitap.pileax.ai)

A Notion-style block editor for Vue, built on Tiptap, with AI features.

![Yiitap demo](/articles/open-source-block-editors-compared/yiitap.webp)

- **License:** MIT
- **GitHub stars:** 137 as of 2026-12-14
- **Data format:** JSON (Tiptap node tree), HTML or Markdown
- **Saves as:** JSON (Tiptap node tree), HTML or Markdown
- **Works with:** Vue 3
- **Frameworks:** Vue 3 (`@yiitap/vue`). Its docs say the React components are still under construction, and `@yiitap/react` is not on npm.
- **Collaboration:** Yes, on Yjs, through Tiptap's collaboration extensions. The official demo connects to a Hocuspocus server you run.
- **Maintained:** yes. Last npm release `@yiitap/vue` 0.21.1 on 2026-12-02.
- **What you get:** Nested blocks: yes. Ready-made UI: full: insert menu, formatting toolbar and a way to move blocks. Paid parts: none. Block types: 14 of Notion's 23, 5 of 10 points. Free live collaboration: yes.
- **Score:** 16 of 28 (block 2, maintenance 2, adoption 0, license 2, reach 0, nesting 1, ui 2, free 1, blocks 5, collab 1)

Yiitap wraps Tiptap in a ready Vue component, `YiiEditor`, with a slash menu, bubble menu and side menu with a drag handle. `@yiitap/vue` ships callouts, tables, columns, toggles, math, video, audio, embeds and AI blocks. The document is a Tiptap node tree, not a list of blocks, and you can read it as JSON, HTML or Markdown. React support is not published yet. It is on 0.x versions and has few stars.

**Pick it if** you build in Vue and want a Notion-style editor with AI blocks, under MIT.

### 10. [notectl](https://samyssmile.github.io/notectl/)

A rich text editor shipped as a Web Component, the `<notectl-editor>` element.

![notectl demo](/articles/open-source-block-editors-compared/notectl.webp)

- **License:** MIT
- **GitHub stars:** 214 as of 2026-12-14
- **Data format:** JSON (blocks with nested children) or HTML
- **Saves as:** JSON (blocks with nested children) or HTML
- **Works with:** Plain JS (custom element), Angular
- **Frameworks:** Plain JavaScript (a custom element), plus official `@notectl/angular`. The `@notectl/react`, `@notectl/vue` and `@notectl/svelte` packages stopped at 0.0.4 in October 2025 and are no longer in the repo.
- **Collaboration:** No official package found.
- **Maintained:** yes. Last npm release `@notectl/core` 2.5.0 on 2026-11-19.
- **What you get:** Nested blocks: yes. Ready-made UI: some, such as a toolbar. Paid parts: none. Block types: 9 of Notion's 23, 3 of 10 points. Free live collaboration: no.
- **Score:** 15 of 28 (block 4, maintenance 2, adoption 0, license 2, reach 1, nesting 1, ui 1, free 1, blocks 3, collab 0)

`getJSON()` returns a list of blocks, each with an id, a type, attributes and children, and a quote can hold other blocks. `getContentHTML()` gives sanitized HTML too. The full preset adds a two-row toolbar, tables, code blocks, images, formulas and video embeds. Its one production dependency is `dompurify`. It is a young project with few stars.

**Pick it if** you want one editor element that drops into any framework, with JSON blocks under an MIT license.

## Who did not make the list

None of the reasons below is about quality. Most of these editors are maintained and scored lower. The rest stopped releasing.

**Maintained, but scored lower.** These 53 editors placed 11th to 63rd. Ties are broken the same way as in the ranking.

| # | Editor | Score | Stars | What it is |
| --- | --- | --- | --- | --- |
| 11 | [wangEditor-next](https://github.com/wangeditor-next/wangEditor-next) | 15 | 863 | A maintained fork of wangEditor, a toolbar-driven rich text editor built on Slate |
| 12 | [reactjs-tiptap-editor](https://github.com/hunghg255/reactjs-tiptap-editor) | 15 | 750 | A Tiptap-based React rich text editor with ready-made shadcn-style controls |
| 13 | [Milkdown](https://github.com/Milkdown/milkdown) | 15 | ≈12.1k | A plugin-driven WYSIWYG Markdown editor inspired by Typora, built on ProseMirror and remark |
| 14 | [Mina Rich Editor](https://github.com/Mina-Massoud/Mina-Rich-Editor) | 14 | 356 | A block-based React editor in the style of Notion, with AI generation and collaboration built in |
| 15 | [Lexical](https://github.com/meta/lexical) | 14 | ≈24.1k | An extensible text editor framework from Meta |
| 16 | [Umo Editor](https://github.com/umodoc/editor) | 14 | ≈1.6k | A Word-like Vue 3 document editor on Tiptap 3, with pagination and many inserts |
| 17 | [ProseKit](https://github.com/prosekit/prosekit) | 14 | ≈1.2k | A headless, type-safe ProseMirror toolkit with bindings for six UI frameworks |
| 18 | [Lobe Editor](https://github.com/lobehub/lobe-editor) | 14 | 189 | A Lexical-based React rich text editor for AI chat composers and documents |
| 19 | [ReactPage](https://github.com/react-page/react-page) | 13 | ≈9.5k | A React page builder of drag-and-drop rows and cells filled by content plugins |
| 20 | [Trix](https://github.com/basecamp/trix) | 13 | ≈20.0k | A WYSIWYG editor from Basecamp for messages, comments, articles and lists |
| 21 | [Edra](https://github.com/Tsuzat/Edra) | 13 | 681 | A Notion-style Tiptap editor for Svelte 5, installed through a shadcn-svelte registry |
| 22 | [Domternal](https://github.com/domternal/domternal) | 13 | 236 | A ProseMirror editor toolkit with Angular, React, Vue and vanilla components |
| 23 | [Vditor](https://github.com/Vanessa219/vditor) | 13 | ≈11.5k | A browser Markdown editor with WYSIWYG, Typora-like instant rendering and split view modes |
| 24 | [Gravity UI Markdown Editor](https://github.com/gravity-ui/markdown-editor) | 13 | 428 | A React Markdown editor with WYSIWYG and markup modes, from Gravity UI |
| 25 | [TinyMCE](https://github.com/tinymce/tinymce) | 13 | ≈16.3k | An HTML WYSIWYG editor with official framework components |
| 26 | [ProseMirror](https://github.com/ProseMirror/prosemirror) | 12 | ≈8.7k | A toolkit for building schema-based rich text editors, and the base under Tiptap, BlockNote and Milkdown |
| 27 | [Canvas Editor](https://github.com/Hufe921/canvas-editor) | 12 | ≈5.3k | A Word-like document editor drawn on canvas, with pagination, tables and form controls |
| 28 | [AiEditor](https://github.com/aieditor-team/AiEditor) | 12 | ≈1.8k | An AI-focused rich text editor on Tiptap, packaged as a web component |
| 29 | [svelte-lexical](https://github.com/umaranis/svelte-lexical) | 12 | 602 | A rich text editor for Svelte, built on Meta's Lexical |
| 30 | [SmartBlock](https://github.com/appleple/smartblock) | 12 | 317 | A block-based React WYSIWYG editor on ProseMirror, built for phone editing |
| 31 | [Deditor](https://github.com/ximing/deditor) | 12 | 106 | A pageless Google Docs-style document editor SDK on ProseMirror with comments |
| 32 | [Portable Text Editor](https://github.com/portabletext/editor) | 11 | 290 | A headless React editor for Portable Text, a JSON spec for structured block content |
| 33 | [Slate](https://github.com/ianstormtaylor/slate) | 11 | ≈31.8k | A framework for building editors in React, on a nested JSON tree |
| 34 | [Dante](https://github.com/michelson/Dante) | 11 | ≈2.0k | A Medium-style React editor built on Tiptap, with media and recorder blocks |
| 35 | [Rhino Editor](https://github.com/KonnorRogers/rhino-editor) | 11 | 336 | A Tiptap-based web component editor for Rails ActionText, a drop-in for Trix |
| 36 | [Vuetify Pro Tiptap](https://github.com/yikoyu/vuetify-pro-tiptap) | 11 | 277 | A Vue 3 and Vuetify WYSIWYG editor built on Tiptap, with ready toolbar |
| 37 | [LexKit](https://github.com/novincode/lexkit) | 11 | 118 | A type-safe, headless React rich text editor built on Lexical |
| 38 | [CKEditor 5](https://github.com/ckeditor/ckeditor5) | 11 | ≈10.5k | A TypeScript rich text editor with paid premium features |
| 39 | [SunEditor](https://github.com/JiHong88/suneditor) | 11 | ≈2.0k | A modular WYSIWYG HTML editor with toolbar, tables and media built in |
| 40 | [HugeRTE](https://github.com/hugerte/hugerte) | 11 | 645 | An MIT-licensed fork of TinyMCE that edits HTML |
| 41 | [Textbus](https://github.com/textbus/textbus) | 10 | ≈1.4k | A component-based rich text framework that renders through Viewfly, Vue or React adapters |
| 42 | [RoosterJs](https://github.com/microsoft/roosterjs) | 10 | ≈1.3k | Microsoft's framework-independent HTML rich text editor built on a Content Model layer |
| 43 | [Banger Editor](https://github.com/bangle-io/banger-editor) | 10 | 679 | Batteries-included ProseMirror components, vanilla JS at the core, with shadcn-like styling |
| 44 | [TinyEditor](https://github.com/opentiny/tiny-editor) | 10 | 538 | A Quill 2 based rich text editor with tables, files, math and a slash menu |
| 45 | [ngx-editor](https://github.com/sibiraj-s/ngx-editor) | 10 | 502 | A ProseMirror-based rich text editor for Angular |
| 46 | [MDXEditor](https://github.com/mdx-editor/editor) | 10 | ≈3.7k | A Markdown editor for React |
| 47 | [Jodit](https://github.com/xdan/jodit) | 10 | ≈2.0k | An HTML editor with paid Pro plugins |
| 48 | [mui-tiptap](https://github.com/sjdemartini/mui-tiptap) | 9 | 476 | A Material UI styled rich text editor built on Tiptap, for React |
| 49 | [Tipex](https://github.com/friendofsvelte/tipex) | 9 | 434 | A styled Tiptap-based rich text editor for Svelte 5 and SvelteKit |
| 50 | [Typist](https://github.com/todoist/typist) | 9 | 603 | Todoist's Tiptap-based React rich text editor that reads and writes Markdown |
| 51 | [Stacks-Editor](https://github.com/StackExchange/Stacks-Editor) | 9 | 443 | Stack Overflow's combined rich text and Markdown post editor |
| 52 | [SuperDoc](https://github.com/superdoc/docx-editor) | 9 | ≈1.2k | A browser DOCX editor and agent SDK that edits Word files natively |
| 53 | [SCEditor](https://github.com/samclarke/SCEditor) | 9 | 708 | A lightweight WYSIWYG BBCode and XHTML editor that turns a textarea into an editor |
| 54 | [DOCX Editor (EigenPal)](https://github.com/eigenpal/docx-editor) | 9 | 632 | A WYSIWYG .docx editor for React and Vue, with paid Pro modules |
| 55 | [BlockKit](https://github.com/WindRunnerMax/BlockKit) | 8 | 110 | A WYSIWYG editor framework built from scratch on a flat Delta data model |
| 56 | [AngularEditor](https://github.com/kolkov/angular-editor) | 8 | 721 | A simple native WYSIWYG rich text editor component for Angular |
| 57 | [Lexxy](https://github.com/basecamp/lexxy) | 8 | ≈1.3k | A Rails editor built on Lexical |
| 58 | [TEX](https://github.com/marcellov7/tex) | 8 | 236 | A tiny dependency-free WYSIWYG editor for textarea or div elements |
| 59 | [Squire](https://github.com/fastmail/Squire) | 7 | ≈4.9k | A lightweight HTML rich text engine for email composing, with no UI of its own |
| 60 | [DOMD](https://github.com/do-md/domd) | 6 | 595 | A Markdown-native WYSIWYG editor kernel for React, built for streaming AI output |
| 61 | [editable.js](https://github.com/livingdocsIO/editable.js) | 6 | 242 | A low-level, browser-consistent contenteditable API for single block elements |
| 62 | [LiteEditor](https://github.com/appleple/lite-editor) | 6 | 177 | A small WYSIWYG editor for inline formatting such as bold and links |
| 63 | [ngx-wig](https://github.com/bampakoa/ngx-wig) | 5 | 238 | A small Angular WYSIWYG HTML editor component |

ProseMirror's star count is frozen on its archived GitHub mirror.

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

## Sources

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
- <https://ckeditor.com/docs/ckeditor5/latest/features/footnotes.html> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/features/html-embed.html> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/features/media-embed.html> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/features/table-of-contents.html> (read 2026-12-14)
- <https://ckeditor.com/docs/ckeditor5/latest/features/todo-lists.html> (read 2026-12-14)
- <https://ckeditor.com/pricing/> (read 2026-12-14)
- <https://developer.wordpress.org/block-editor/explanations/architecture/data-flow/> (read 2026-12-14)
- <https://developers.notion.com/reference/block> (read 2026-12-14)
- <https://docs.slatejs.org/concepts/02-nodes> (read 2026-12-14)
- <https://docs.univer.ai/guides/docs/getting-started/installation> (read 2026-12-14)
- <https://domternal.dev/v1/pro/columns/> (read 2026-12-14)
- <https://editor.mina-massoud.com/demo> (read 2026-12-14)
- <https://editor.mina-massoud.com/manifest.webmanifest> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/blob/main/src/extensions/attachment/Attachment.ts> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/blob/main/src/extensions/audio/Audio.ts> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/blob/main/src/extensions/details/Details.ts> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/blob/main/src/extensions/highlight-block/HighlightBlock.ts> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/blob/main/src/extensions/mathematics/BlockMath.ts> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/blob/main/src/extensions/video/Video.ts> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/blob/main/src/extensions/youtube/Youtube.ts> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/tree/main/src/extensions/blockquote> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/tree/main/src/extensions/code-block> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/tree/main/src/extensions/horizontal-rule> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/tree/main/src/extensions/image> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/tree/main/src/extensions/table> (read 2026-12-14)
- <https://github.com/aieditor-team/AiEditor/tree/main/src/extensions/task-list> (read 2026-12-14)
- <https://github.com/appleple/smartblock/blob/master/src/extensions/blockquote.tsx> (read 2026-12-14)
- <https://github.com/appleple/smartblock/blob/master/src/extensions/embed/index.tsx> (read 2026-12-14)
- <https://github.com/appleple/smartblock/tree/master/src/extensions/code> (read 2026-12-14)
- <https://github.com/appleple/smartblock/tree/master/src/extensions/image> (read 2026-12-14)
- <https://github.com/appleple/smartblock/tree/master/src/extensions/table> (read 2026-12-14)
- <https://github.com/bangle-io/banger-editor/blob/dev/packages/banger-editor/src/blockquote.ts> (read 2026-12-14)
- <https://github.com/bangle-io/banger-editor/blob/dev/packages/banger-editor/src/code-block.ts> (read 2026-12-14)
- <https://github.com/bangle-io/banger-editor/blob/dev/packages/banger-editor/src/horizontal-rule.ts> (read 2026-12-14)
- <https://github.com/bangle-io/banger-editor/blob/dev/packages/banger-editor/src/list.ts> (read 2026-12-14)
- <https://github.com/basecamp/lexxy#readme> (read 2026-12-14)
- <https://github.com/basecamp/lexxy/blob/main/src/elements/editor.js> (read 2026-12-14)
- <https://github.com/basecamp/lexxy/blob/main/src/extensions/tables_extension.js> (read 2026-12-14)
- <https://github.com/basecamp/lexxy/blob/main/src/nodes/action_text_attachment_node.js> (read 2026-12-14)
- <https://github.com/basecamp/lexxy/blob/main/src/nodes/horizontal_divider_node.js> (read 2026-12-14)
- <https://github.com/basecamp/lexxy/blob/main/test/browser/tests/paste/paste_into_quote.test.js> (read 2026-12-14)
- <https://github.com/basecamp/trix#readme> (read 2026-12-14)
- <https://github.com/basecamp/trix/blob/HEAD/src/test/test_helpers/fixtures/fixtures.js> (read 2026-12-14)
- <https://github.com/basecamp/trix/blob/main/src/trix/config/attachments.js> (read 2026-12-14)
- <https://github.com/basecamp/trix/blob/main/src/trix/config/block_attributes.js> (read 2026-12-14)
- <https://github.com/basecamp/trix/blob/main/src/trix/models/attachment.js> (read 2026-12-14)
- <https://github.com/basecamp/trix> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5#readme> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5-mermaid> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/blob/master/docs/features/mermaid.md> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/blob/master/packages/ckeditor5-block-quote/src/blockquoteediting.ts> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/blob/master/packages/ckeditor5/LICENSE.md> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/tree/master/packages/ckeditor5-block-quote> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/tree/master/packages/ckeditor5-code-block> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/tree/master/packages/ckeditor5-horizontal-line> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/tree/master/packages/ckeditor5-image> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5/tree/master/packages/ckeditor5-table> (read 2026-12-14)
- <https://github.com/ckeditor/ckeditor5> (read 2026-12-14)
- <https://github.com/codex-team/editor.js#readme> (read 2026-12-14)
- <https://github.com/codex-team/editor.js/blob/HEAD/types/data-formats/output-data.d.ts> (read 2026-12-14)
- <https://github.com/codex-team/editor.js> (read 2026-12-14)
- <https://github.com/do-md/domd/blob/main/.packages/@do-md/core/src/data-parse/parse/parseBlockquote.ts> (read 2026-12-14)
- <https://github.com/do-md/domd/blob/main/.packages/@do-md/core/src/data-parse/parse/parseCheckboxes.ts> (read 2026-12-14)
- <https://github.com/do-md/domd/blob/main/.packages/@do-md/core/src/data-parse/parse/parseCode.ts> (read 2026-12-14)
- <https://github.com/do-md/domd/blob/main/.packages/@do-md/core/src/data-parse/parse/parseDetail.ts> (read 2026-12-14)
- <https://github.com/do-md/domd/blob/main/.packages/@do-md/core/src/data-parse/parse/parseTable.ts> (read 2026-12-14)
- <https://github.com/do-md/domd/tree/main/.packages/@do-md/core/src/editor/render/react/components/Renderer/elements/HrElement> (read 2026-12-14)
- <https://github.com/domternal/domternal/blob/main/packages/core/src/nodes/Blockquote.ts> (read 2026-12-14)
- <https://github.com/domternal/domternal/blob/main/packages/core/src/nodes/CodeBlock.ts> (read 2026-12-14)
- <https://github.com/domternal/domternal/blob/main/packages/core/src/nodes/DocumentNote.ts> (read 2026-12-14)
- <https://github.com/domternal/domternal/blob/main/packages/core/src/nodes/HorizontalRule.ts> (read 2026-12-14)
- <https://github.com/domternal/domternal/blob/main/packages/core/src/nodes/TaskList.ts> (read 2026-12-14)
- <https://github.com/domternal/domternal/blob/main/packages/extension-math/src/MathBlock.ts> (read 2026-12-14)
- <https://github.com/domternal/domternal/blob/main/packages/extension-toc/src/TableOfContentsBlock.ts> (read 2026-12-14)
- <https://github.com/domternal/domternal/tree/main/packages/extension-details> (read 2026-12-14)
- <https://github.com/domternal/domternal/tree/main/packages/extension-image> (read 2026-12-14)
- <https://github.com/domternal/domternal/tree/main/packages/extension-table> (read 2026-12-14)
- <https://github.com/dream-num/univer#readme> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/core/src/docs/data-model/types.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/core/src/types/interfaces/i-document-data.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/commands/commands/doc-block-move.command.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/commands/commands/doc-horizontal-line.command.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/commands/commands/list.command.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/commands/commands/table/doc-table-create.command.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/menu/paragraph-menu.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/menu/schema.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/views/__tests__/ParagraphMenu.spec.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/docs-ui/src/views/ParagraphMenu.tsx> (read 2026-12-14)
- <https://github.com/dream-num/univer/blob/dev/packages/drawing-ui/src/services/ole-ui.service.ts> (read 2026-12-14)
- <https://github.com/dream-num/univer/tree/dev/packages/docs-drawing-ui> (read 2026-12-14)
- <https://github.com/dream-num/univer/tree/dev/packages/docs-toc> (read 2026-12-14)
- <https://github.com/dream-num/univer/tree/dev/packages/docs-ui/src/commands/commands/table> (read 2026-12-14)
- <https://github.com/dream-num/univer> (read 2026-12-14)
- <https://github.com/editor-js/attaches> (read 2026-12-14)
- <https://github.com/editor-js/checklist> (read 2026-12-14)
- <https://github.com/editor-js/code> (read 2026-12-14)
- <https://github.com/editor-js/delimiter> (read 2026-12-14)
- <https://github.com/editor-js/embed> (read 2026-12-14)
- <https://github.com/editor-js/footnotes-tune> (read 2026-12-14)
- <https://github.com/editor-js/image> (read 2026-12-14)
- <https://github.com/editor-js/link> (read 2026-12-14)
- <https://github.com/editor-js/list> (read 2026-12-14)
- <https://github.com/editor-js/quote> (read 2026-12-14)
- <https://github.com/editor-js/simple-image> (read 2026-12-14)
- <https://github.com/editor-js/table> (read 2026-12-14)
- <https://github.com/editor-js/warning> (read 2026-12-14)
- <https://github.com/eigenpal/docx-editor/blob/main/packages/core/src/editor/chrome-insert-menu.ts> (read 2026-12-14)
- <https://github.com/facebook/lexical#readme> (read 2026-12-14)
- <https://github.com/facebook/lexical/blob/HEAD/packages/lexical/src/nodes/LexicalElementNode.ts> (read 2026-12-14)
- <https://github.com/facebook/lexical/blob/main/packages/lexical-code-core/src/CodeNode.ts> (read 2026-12-14)
- <https://github.com/facebook/lexical/blob/main/packages/lexical-extension/src/HorizontalRuleExtension.ts> (read 2026-12-14)
- <https://github.com/facebook/lexical/blob/main/packages/lexical-list/src/LexicalListNode.ts> (read 2026-12-14)
- <https://github.com/facebook/lexical/blob/main/packages/lexical-rich-text/src/index.ts> (read 2026-12-14)
- <https://github.com/facebook/lexical/tree/main/packages/lexical-table> (read 2026-12-14)
- <https://github.com/fastmail/Squire/blob/master/source/Editor.ts> (read 2026-12-14)
- <https://github.com/friendofsvelte/tipex/blob/main/src/lib/tipex/default.ts> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/blob/main/packages/editor-yfm-latex-extension/README.md> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/blob/main/packages/editor/src/wysiwyg/extensions/yfm/Video/VideoSpecs/index.ts> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor-yfm-html-block-extension> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor-yfm-mermaid-extension> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/markdown/Blockquote> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/markdown/CodeBlock> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/markdown/HorizontalRule> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/markdown/Image> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/yfm/Checkbox> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/yfm/YfmCut> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/yfm/YfmFile> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/yfm/YfmNote> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/yfm/YfmTable> (read 2026-12-14)
- <https://github.com/gravity-ui/markdown-editor/tree/main/packages/editor/src/wysiwyg/extensions/yfm/YfmTabs> (read 2026-12-14)
- <https://github.com/Hufe921/canvas-editor-plugin/tree/main/packages/codeblock> (read 2026-12-14)
- <https://github.com/Hufe921/canvas-editor-plugin/tree/main/packages/diagram> (read 2026-12-14)
- <https://github.com/Hufe921/canvas-editor/blob/main/src/editor/core/command/Command.ts> (read 2026-12-14)
- <https://github.com/Hufe921/canvas-editor/blob/main/src/editor/dataset/enum/Block.ts> (read 2026-12-14)
- <https://github.com/Hufe921/canvas-editor/blob/main/src/editor/dataset/enum/Element.ts> (read 2026-12-14)
- <https://github.com/Hufe921/canvas-editor/blob/main/src/editor/dataset/enum/List.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/HEAD/modules/hugerte/src/core/main/ts/schema/SchemaLookupTable.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/main/modules/hugerte/src/core/main/ts/api/commands/ContentCommands.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/main/modules/hugerte/src/core/main/ts/fmt/DefaultFormats.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/main/modules/hugerte/src/plugins/accordion/main/ts/core/Actions.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/main/modules/hugerte/src/plugins/media/main/ts/core/Types.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/blob/main/modules/hugerte/src/plugins/media/main/ts/core/UrlPatterns.ts> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/tree/main/modules/hugerte/src/plugins/codesample> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/tree/main/modules/hugerte/src/plugins/image> (read 2026-12-14)
- <https://github.com/hugerte/hugerte/tree/main/modules/hugerte/src/plugins/table> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/Attachment/Attachment.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/Callout/Callout.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/Column/Column.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/Details/Details.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/Iframe/Iframe.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/Mermaid/Mermaid.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/TableOfContents/TableOfContents.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/blob/main/src/extensions/Video/Video.ts> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/tree/main/src/extensions/Blockquote> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/tree/main/src/extensions/CodeBlock> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/tree/main/src/extensions/HorizontalRule> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/tree/main/src/extensions/Image> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/tree/main/src/extensions/Table> (read 2026-12-14)
- <https://github.com/hunghg255/reactjs-tiptap-editor/tree/main/src/extensions/TaskList> (read 2026-12-14)
- <https://github.com/ianstormtaylor/slate#readme> (read 2026-12-14)
- <https://github.com/ianstormtaylor/slate> (read 2026-12-14)
- <https://github.com/JackUait/blok/blob/main/src/components/modules/paste/notion-blocks-v3.ts> (read 2026-12-14)
- <https://github.com/JackUait/blok/blob/main/src/tools/code/index.ts> (read 2026-12-14)
- <https://github.com/JackUait/blok/blob/main/src/tools/code/mermaid-loader.ts> (read 2026-12-14)
- <https://github.com/JackUait/blok/blob/main/src/tools/file/preview-modal.ts> (read 2026-12-14)
- <https://github.com/JackUait/blok/blob/main/src/tools/list/types.ts> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/audio> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/callout> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/code> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/column-list> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/database> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/divider> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/file> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/image> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/link/bookmark> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/link/embed> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/page-link> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/quote> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/spacer> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/table-of-contents> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/table> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/tabs> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/toggle> (read 2026-12-14)
- <https://github.com/JackUait/blok/tree/main/src/tools/video> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/blob/master/src/plugins/command/blockquote.js> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/blob/master/src/plugins/command/codeBlock.js> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/blob/master/src/plugins/command/fileUpload.js> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/blob/master/src/plugins/dropdown/hr.js> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/blob/master/src/plugins/modal/audio.js> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/blob/master/src/plugins/modal/drawing.js> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/blob/master/src/plugins/modal/embed.js> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/tree/master/src/plugins/dropdown/table> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/tree/master/src/plugins/modal/image> (read 2026-12-14)
- <https://github.com/JiHong88/suneditor/tree/master/src/plugins/modal/video> (read 2026-12-14)
- <https://github.com/kolkov/angular-editor/blob/main/projects/angular-editor/src/lib/ae-toolbar/ae-toolbar.component.html> (read 2026-12-14)
- <https://github.com/kolkov/angular-editor/blob/main/projects/angular-editor/src/lib/ae-toolbar/ae-toolbar.component.ts> (read 2026-12-14)
- <https://github.com/KonnorRogers/rhino-editor/blob/main/src/exports/elements/tip-tap-editor-base.ts> (read 2026-12-14)
- <https://github.com/KonnorRogers/rhino-editor/blob/main/src/exports/elements/tip-tap-editor.ts> (read 2026-12-14)
- <https://github.com/KonnorRogers/rhino-editor/blob/main/src/exports/extensions/attachment.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/alert/index.mdx> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/codemirror-block/node/CodeMirrorNode.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/codemirror-block/react/CodemirrorNode.tsx> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/collapsible/node/CollapsibleNode.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/common/command/index.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/footnote/index.mdx> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/hr/node/HorizontalRuleNode.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/image/node/block-image-node.tsx> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/link/node/LinkBlockCardNode.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/link/node/LinkIframeNode.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/list/plugin/checkList.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/math/node/index.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/blob/master/src/plugins/video/node/VideoNode.ts> (read 2026-12-14)
- <https://github.com/lobehub/lobe-editor/tree/master/src/plugins/table> (read 2026-12-14)
- <https://github.com/marcellov7/tex/blob/main/src/tex.js> (read 2026-12-14)
- <https://github.com/mdx-editor/editor#readme> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/blob/main/docs/admonitions.md> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/blob/main/src/directive-editors/AdmonitionDirectiveDescriptor.tsx> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/blob/main/src/plugins/lists/index.ts> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/tree/main/src/plugins/codeblock> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/tree/main/src/plugins/image> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/tree/main/src/plugins/quote> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/tree/main/src/plugins/table> (read 2026-12-14)
- <https://github.com/mdx-editor/editor/tree/main/src/plugins/thematic-break> (read 2026-12-14)
- <https://github.com/mdx-editor/editor> (read 2026-12-14)
- <https://github.com/meta/lexical> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/audioRecorder.tsx> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/code.tsx> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/divider.tsx> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/embed.tsx> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/file.tsx> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/image.tsx> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/video.tsx> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/blocks/videoRecorder/index.js> (read 2026-12-14)
- <https://github.com/michelson/Dante/blob/main/packages/dante3/src/editor/index.tsx> (read 2026-12-14)
- <https://github.com/microsoft/roosterjs/blob/master/packages/roosterjs-content-model-api/lib/publicApi/block/insertHorizontalLine.ts> (read 2026-12-14)
- <https://github.com/microsoft/roosterjs/blob/master/packages/roosterjs-content-model-api/lib/publicApi/block/toggleBlockQuote.ts> (read 2026-12-14)
- <https://github.com/microsoft/roosterjs/blob/master/packages/roosterjs-content-model-api/lib/publicApi/image/insertImage.ts> (read 2026-12-14)
- <https://github.com/microsoft/roosterjs/blob/master/packages/roosterjs-content-model-api/lib/publicApi/table/insertTable.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown#readme> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/components/src/image-block/schema.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/crepe/src/feature/latex/block-latex.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-commonmark/src/node/blockquote.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-commonmark/src/node/code-block.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-commonmark/src/node/hr.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-gfm/src/node/footnote/definition.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-gfm/src/node/table/schema.ts> (read 2026-12-14)
- <https://github.com/Milkdown/milkdown/blob/main/packages/plugins/preset-gfm/src/node/task-list-item.ts> (read 2026-12-14)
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
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/nodes/blockquote.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/nodes/code-block.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/nodes/horizontal-rule.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/nodes/image.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/nodes/table.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/nodes/video.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/extensions/starter-kit.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/index.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor/blob/main/src/lib/types.ts> (read 2026-12-14)
- <https://github.com/Mina-Massoud/Mina-Rich-Editor> (read 2026-12-14)
- <https://github.com/nhn/tui.editor#readme> (read 2026-12-14)
- <https://github.com/novincode/lexkit/blob/main/packages/editor/src/extensions/formatting/BlockFormatExtension.tsx> (read 2026-12-14)
- <https://github.com/novincode/lexkit/blob/main/packages/editor/src/extensions/formatting/CodeExtension.tsx> (read 2026-12-14)
- <https://github.com/novincode/lexkit/blob/main/packages/editor/src/extensions/formatting/HorizontalRuleExtension.tsx> (read 2026-12-14)
- <https://github.com/novincode/lexkit/blob/main/packages/editor/src/extensions/formatting/TableExtension.tsx> (read 2026-12-14)
- <https://github.com/novincode/lexkit/blob/main/packages/editor/src/extensions/media/HTMLEmbedExtension.tsx> (read 2026-12-14)
- <https://github.com/novincode/lexkit/blob/main/packages/editor/src/extensions/media/ImageExtension.tsx> (read 2026-12-14)
- <https://github.com/opentiny/tiny-editor/blob/dev/packages/fluent-editor/src/config/editor.config.ts> (read 2026-12-14)
- <https://github.com/opentiny/tiny-editor/blob/dev/packages/fluent-editor/src/formats/video.ts> (read 2026-12-14)
- <https://github.com/opentiny/tiny-editor/blob/dev/packages/fluent-editor/src/modules/divider.ts> (read 2026-12-14)
- <https://github.com/opentiny/tiny-editor/tree/dev/packages/fluent-editor/src/modules/table-up> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap#readme> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/apps/vue/package.json> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/apps/vue/src/pages/Demo.vue> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/LICENSE> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/extensions/callout/src/callout.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/extensions/multi-column/src/extensions/column.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/react/package.json> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/constants/block.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/extensions/audio/index.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/extensions/code-block/view.vue> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/extensions/embed/view.vue> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/extensions/extensions.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/blob/main/packages/vue/src/extensions/starter-kit.ts> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/blockquote> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/callout> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/code-block> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/embed> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/image> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/multi-column> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/table> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/task-item> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/toggle-block> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/extensions/video> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/vue/src/components/common/o-side-menu> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/vue/src/extensions/block-math> (read 2026-12-14)
- <https://github.com/pileax-ai/yiitap/tree/main/packages/vue/src/extensions/horizontal-rule> (read 2026-12-14)
- <https://github.com/portabletext/editor/blob/main/packages/plugin-table/README.md> (read 2026-12-14)
- <https://github.com/prosekit/prosekit/blob/master/packages/extensions/src/list/list-types.ts> (read 2026-12-14)
- <https://github.com/prosekit/prosekit/blob/master/packages/extensions/src/math/math-block.ts> (read 2026-12-14)
- <https://github.com/prosekit/prosekit/tree/master/packages/extensions/src/blockquote> (read 2026-12-14)
- <https://github.com/prosekit/prosekit/tree/master/packages/extensions/src/code-block> (read 2026-12-14)
- <https://github.com/prosekit/prosekit/tree/master/packages/extensions/src/horizontal-rule> (read 2026-12-14)
- <https://github.com/prosekit/prosekit/tree/master/packages/extensions/src/image> (read 2026-12-14)
- <https://github.com/prosekit/prosekit/tree/master/packages/extensions/src/table> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror#readme> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror-schema-basic/blob/HEAD/src/schema-basic.ts> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror-schema-basic/blob/master/src/schema-basic.ts> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror-tables/blob/master/src/schema.ts> (read 2026-12-14)
- <https://github.com/ProseMirror/prosemirror> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/markdown/guide/collab.md> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/markdown/guide/intro.md> (read 2026-12-14)
- <https://github.com/ProseMirror/website/blob/master/pages/index.html> (read 2026-12-14)
- <https://github.com/react-page/react-page/blob/master/docs/builtin_plugins.md> (read 2026-12-14)
- <https://github.com/react-page/react-page/blob/master/packages/editor/src/core/components/Row/index.tsx> (read 2026-12-14)
- <https://github.com/react-page/react-page/blob/master/packages/plugins/content/slate/src/plugins/code/index.tsx> (read 2026-12-14)
- <https://github.com/react-page/react-page/blob/master/packages/plugins/content/slate/src/plugins/quotes.tsx> (read 2026-12-14)
- <https://github.com/react-page/react-page/blob/master/packages/plugins/content/video/src/default/settings.tsx> (read 2026-12-14)
- <https://github.com/react-page/react-page/tree/master/packages/plugins/content/html5-video> (read 2026-12-14)
- <https://github.com/react-page/react-page/tree/master/packages/plugins/content/image> (read 2026-12-14)
- <https://github.com/samclarke/SCEditor/blob/master/src/lib/defaultCommands.js> (read 2026-12-14)
- <https://github.com/samclarke/SCEditor/blob/master/src/lib/templates.js> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl#readme> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/blockquote.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/code-block.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/formula.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/horizontal-rule.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/image.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/list.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/table.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/docs-site/src/content/docs/plugins/video.md> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/media/logo.svg> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/editor/NotectlEditor.ts> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/model/Document.ts> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/plugins/blockquote/BlockquotePlugin.ts> (read 2026-12-14)
- <https://github.com/Samyssmile/notectl/blob/main/packages/core/src/presets/FullPreset.ts> (read 2026-12-14)
- <https://github.com/sibiraj-s/ngx-editor/blob/master/projects/ngx-editor/schema/nodes.ts> (read 2026-12-14)
- <https://github.com/sibiraj-s/ngx-editor/blob/master/projects/ngx-editor/src/lib/commands/TaskList.ts> (read 2026-12-14)
- <https://github.com/sibiraj-s/ngx-editor/tree/master/projects/ngx-editor/src/lib/modules/menu/table> (read 2026-12-14)
- <https://github.com/sjdemartini/mui-tiptap/blob/main/src/extensions/ResizableImage.ts> (read 2026-12-14)
- <https://github.com/sjdemartini/mui-tiptap/blob/main/src/extensions/TableImproved.ts> (read 2026-12-14)
- <https://github.com/StackExchange/Stacks-Editor/blob/main/src/rich-text/commands/index.ts> (read 2026-12-14)
- <https://github.com/StackExchange/Stacks-Editor/blob/main/src/rich-text/schema.ts> (read 2026-12-14)
- <https://github.com/superdoc/docx-editor/blob/main/apps/docs/content/docs/document-api/rich-content.mdx> (read 2026-12-14)
- <https://github.com/superdoc/docx-editor/blob/main/packages/document-api/src/contract/__snapshots__/contract-schema/operations/create.image.txt> (read 2026-12-14)
- <https://github.com/superdoc/docx-editor/blob/main/packages/document-api/src/contract/__snapshots__/contract-schema/operations/create.table.txt> (read 2026-12-14)
- <https://github.com/superdoc/docx-editor/blob/main/packages/document-api/src/contract/__snapshots__/contract-schema/operations/create.tableOfContents.txt> (read 2026-12-14)
- <https://github.com/superdoc/docx-editor/blob/main/packages/document-api/src/contract/__snapshots__/contract-schema/operations/footnotes.insert.txt> (read 2026-12-14)
- <https://github.com/textbus/xnote/tree/master/packages/editor/src/textbus/components/blockqoute> (read 2026-12-14)
- <https://github.com/textbus/xnote/tree/master/packages/editor/src/textbus/components/highlight-box> (read 2026-12-14)
- <https://github.com/textbus/xnote/tree/master/packages/editor/src/textbus/components/mermaid> (read 2026-12-14)
- <https://github.com/textbus/xnote/tree/master/packages/editor/src/textbus/components/source-code> (read 2026-12-14)
- <https://github.com/textbus/xnote/tree/master/packages/editor/src/textbus/components/table> (read 2026-12-14)
- <https://github.com/textbus/xnote/tree/master/packages/editor/src/textbus/components/todolist> (read 2026-12-14)
- <https://github.com/tinymce/tinymce#readme> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/LICENSE.md> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/modules/tinymce/src/core/main/ts/api/commands/ContentCommands.ts> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/modules/tinymce/src/core/main/ts/schema/SchemaLookupTable.ts> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/modules/tinymce/src/plugins/media/main/ts/core/Types.ts> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/blob/main/modules/tinymce/src/themes/silver/main/ts/ui/core/SimpleControls.ts> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/tree/main/modules/tinymce/src/plugins/accordion> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/tree/main/modules/tinymce/src/plugins/codesample> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/tree/main/modules/tinymce/src/plugins/image> (read 2026-12-14)
- <https://github.com/tinymce/tinymce/tree/main/modules/tinymce/src/plugins/table> (read 2026-12-14)
- <https://github.com/tinymce/tinymce> (read 2026-12-14)
- <https://github.com/todoist/typist/blob/main/src/extensions/rich-text/rich-text-image.ts> (read 2026-12-14)
- <https://github.com/todoist/typist/blob/main/src/extensions/rich-text/rich-text-kit.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/commands/commands.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/extensions.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/shadcn/editor.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/tiptap/extensions/audio/index.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/tiptap/extensions/Callout.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/tiptap/extensions/iframe/index.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/tiptap/extensions/mermaid/index.ts> (read 2026-12-14)
- <https://github.com/Tsuzat/Edra/blob/next/src/lib/edra/tiptap/extensions/video/VideoExtended.ts> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote#readme> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/docs/content/docs/foundations/document-structure.mdx> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/LICENSE.txt> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/blob/main/packages/core/src/blocks/defaultBlocks.ts> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/tree/main/packages/diagram-block/src/block> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/tree/main/packages/math-block/src/block> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote/tree/main/packages/xl-multi-column> (read 2026-12-14)
- <https://github.com/TypeCellOS/BlockNote> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/main/content/docs/installation/next.mdx> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/main/LICENSE> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/next/apps/www/src/registry/components/editor/breadcrumb-plugin.ts> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/next/apps/www/src/registry/components/editor/breadcrumb.tsx> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/next/apps/www/src/registry/components/editor/synced-block.tsx> (read 2026-12-14)
- <https://github.com/udecode/plate/blob/next/content/docs/(plugins> (read 2026-12-14)
- <https://github.com/udecode/plate/tree/next/packages/platejs/src/workspace/synced-block> (read 2026-12-14)
- <https://github.com/udecode/plate> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap#readme> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap-docs/blob/main/content/docs/diagrams/getting-started/install.mdx> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap-docs/blob/main/content/docs/editor/getting-started/install/react.mdx> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap-docs/blob/main/content/docs/pages/core-concepts/footnotes.mdx> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap-docs/blob/main/content/docs/ui-components/node-components/table-of-contents-node.mdx> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/HEAD/packages/core/src/types.ts> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/HEAD/packages/starter-kit/src/starter-kit.ts> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/main/packages/extension-horizontal-rule/src/horizontal-rule.ts> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/blob/main/packages/extension-mathematics/src/extensions/BlockMath.ts> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-audio> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-blockquote> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-code-block> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-details> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-horizontal-rule> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-image> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-list/src/task-list> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-table> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-twitch> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap/tree/main/packages/extension-youtube> (read 2026-12-14)
- <https://github.com/ueberdosis/tiptap> (read 2026-12-14)
- <https://github.com/umaranis/svelte-lexical/blob/master/packages/svelte-lexical/src/lib/core/plugins/CheckListPlugin.svelte> (read 2026-12-14)
- <https://github.com/umaranis/svelte-lexical/blob/master/packages/svelte-lexical/src/lib/core/plugins/ComponentPicker/getOptions.ts> (read 2026-12-14)
- <https://github.com/umaranis/svelte-lexical/blob/master/packages/svelte-lexical/src/lib/core/plugins/HorizontalRuleNode.ts> (read 2026-12-14)
- <https://github.com/umaranis/svelte-lexical/blob/master/packages/svelte-lexical/src/lib/index.ts> (read 2026-12-14)
- <https://github.com/umaranis/svelte-lexical/tree/master/packages/svelte-lexical/src/lib/core/plugins/CodeBlock> (read 2026-12-14)
- <https://github.com/umaranis/svelte-lexical/tree/master/packages/svelte-lexical/src/lib/core/plugins/ColumnsLayout> (read 2026-12-14)
- <https://github.com/umaranis/svelte-lexical/tree/master/packages/svelte-lexical/src/lib/core/plugins/Image> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/components/menus/toolbar/base/quote.vue> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/components/menus/toolbar/insert/details.vue> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/components/menus/toolbar/tools/math.vue> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/components/menus/toolbar/tools/mermaid.vue> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/audio/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/callout/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/code-block/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/columns/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/file/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/foonotes/footnotes.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/horizontal-rule.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/iframe/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/image/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/table.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/toc/index.js> (read 2026-12-14)
- <https://github.com/umodoc/editor/blob/main/src/extensions/video/index.js> (read 2026-12-14)
- <https://github.com/Vanessa219/vditor/blob/master/README_en_US.md> (read 2026-12-14)
- <https://github.com/Vanessa219/vditor/blob/master/src/ts/markdown/codeRender.ts> (read 2026-12-14)
- <https://github.com/Vanessa219/vditor/blob/master/src/ts/markdown/mathRender.ts> (read 2026-12-14)
- <https://github.com/Vanessa219/vditor/blob/master/src/ts/markdown/mediaRender.ts> (read 2026-12-14)
- <https://github.com/Vanessa219/vditor/blob/master/src/ts/upload/index.ts> (read 2026-12-14)
- <https://github.com/Vanessa219/vditor/tree/master/src/ts/markdown> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/.vitepress/config/shared.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/content.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/for-frame.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/index.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/docs/blob/HEAD/docs/en/guide/plugins.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next#readme> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/basic-modules/src/modules/todo/custom-types.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/editor/src/init-default-config/config/toolbar.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/editor/src/register-builtin-modules/index.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/plugin-link-card/src/module/plugin.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/table-module/src/module/custom-types.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/video-module/src/module/elem-to-html.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/video-module/src/module/plugin.ts> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/packages/yjs/package.json> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/blob/master/README-en.md> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/tree/master/packages/basic-modules/src/modules/blockquote> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/tree/master/packages/basic-modules/src/modules/code-block> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/tree/master/packages/basic-modules/src/modules/divider> (read 2026-12-14)
- <https://github.com/wangeditor-next/wangEditor-next/tree/master/packages/table-module> (read 2026-12-14)
- <https://github.com/WindRunnerMax/BlockKit/blob/master/packages/plugin/src/divider/index.tsx> (read 2026-12-14)
- <https://github.com/WindRunnerMax/BlockKit/blob/master/packages/plugin/src/image/index.tsx> (read 2026-12-14)
- <https://github.com/WindRunnerMax/BlockKit/tree/master/packages/plugin/src/quote> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/HEAD/packages/block-editor/README.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/HEAD/packages/block-serialization-default-parser/README.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/trunk/LICENSE.md> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/trunk/packages/block-library/src/block/block.json> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/trunk/packages/block-library/src/breadcrumbs/block.json> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/trunk/packages/block-library/src/file/save.tsx> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/blob/trunk/packages/block-library/src/table-of-contents/block.json> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/audio> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/code> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/columns> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/details> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/embed> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/file> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/footnotes> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/image> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/math> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/quote> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/separator> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/spacer> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/table> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/tabs> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src/video> (read 2026-12-14)
- <https://github.com/WordPress/gutenberg> (read 2026-12-14)
- <https://github.com/xdan/jodit#readme> (read 2026-12-14)
- <https://github.com/xdan/jodit/blob/main/src/plugins/dtd/README.md> (read 2026-12-14)
- <https://github.com/xdan/jodit/blob/main/src/plugins/format-block/config.ts> (read 2026-12-14)
- <https://github.com/xdan/jodit/blob/main/src/plugins/hr/README.md> (read 2026-12-14)
- <https://github.com/xdan/jodit/blob/main/src/plugins/video/README.md> (read 2026-12-14)
- <https://github.com/xdan/jodit/tree/main/src/plugins/image> (read 2026-12-14)
- <https://github.com/xdan/jodit/tree/main/src/plugins/table> (read 2026-12-14)
- <https://github.com/xdan/jodit> (read 2026-12-14)
- <https://github.com/ximing/deditor/blob/master/packages/preset-docs/src/extensions/nodes.ts> (read 2026-12-14)
- <https://github.com/ximing/deditor/blob/master/packages/preset-docs/src/nodes/blockquote.ts> (read 2026-12-14)
- <https://github.com/ximing/deditor/blob/master/packages/preset-docs/src/nodes/code-block.ts> (read 2026-12-14)
- <https://github.com/ximing/deditor/blob/master/packages/preset-docs/src/nodes/horizontal-rule.ts> (read 2026-12-14)
- <https://github.com/ximing/deditor/blob/master/packages/preset-docs/src/nodes/image.ts> (read 2026-12-14)
- <https://github.com/ximing/deditor/blob/master/packages/preset-docs/src/nodes/task-list.ts> (read 2026-12-14)
- <https://github.com/yikoyu/vuetify-pro-tiptap/blob/master/src/extensions/blockquote.ts> (read 2026-12-14)
- <https://github.com/yikoyu/vuetify-pro-tiptap/blob/master/src/extensions/code-block.ts> (read 2026-12-14)
- <https://github.com/yikoyu/vuetify-pro-tiptap/blob/master/src/extensions/horizontal-rule.ts> (read 2026-12-14)
- <https://github.com/yikoyu/vuetify-pro-tiptap/blob/master/src/extensions/image.ts> (read 2026-12-14)
- <https://github.com/yikoyu/vuetify-pro-tiptap/blob/master/src/extensions/table.ts> (read 2026-12-14)
- <https://github.com/yikoyu/vuetify-pro-tiptap/blob/master/src/extensions/task-list.ts> (read 2026-12-14)
- <https://github.com/yikoyu/vuetify-pro-tiptap/blob/master/src/extensions/video.ts> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor#readme> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/HEAD/web/next-app-example/components/playground/examples/inject-plugins/initial-value.ts> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/accordion/src/plugin/accordion-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/callout/src/plugin/callout-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/code/src/plugin/code-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/divider/src/plugin/divider-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/embed/src/utils/providers.ts> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/file/src/plugin/file-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/lists/src/plugin/todo-list.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/math/src/plugin/math-block-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/table-of-contents/src/plugin/toc-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/blob/master/packages/plugins/tabs/src/plugin/tabs-plugin.tsx> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/tree/master/packages/plugins/blockquote> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/tree/master/packages/plugins/image> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/tree/master/packages/plugins/table> (read 2026-12-14)
- <https://github.com/yoopta-editor/Yoopta-Editor/tree/master/packages/plugins/video> (read 2026-12-14)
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
- <https://www.notion.com/help/guides/types-of-content-blocks> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/basic-nodes> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/callout> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/code-block> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/code-drawing> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/excalidraw> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/footnote> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/layout> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/list> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/math> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/media> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/table> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/toc> (read 2026-12-14)
- <https://www.npmjs.com/package/@platejs/toggle> (read 2026-12-14)
- <https://www.npmjs.com/package/@univerjs-pro/docs-callout> (read 2026-12-14)
- <https://www.npmjs.com/package/@univerjs-pro/docs-code> (read 2026-12-14)
- <https://www.npmjs.com/package/@univerjs-pro/docs-column> (read 2026-12-14)
- <https://www.npmjs.com/package/@univerjs-pro/docs-quote> (read 2026-12-14)
- <https://www.npmjs.com/package/@univerjs-pro/docs-reference> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/apis/tinymce.editor/> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/checklist/> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/footnotes/> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/introduction-to-mediaembed/> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/math/> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/pageembed/> (read 2026-12-14)
- <https://www.tiny.cloud/docs/tinymce/latest/tableofcontents/> (read 2026-12-14)
- <https://www.tiny.cloud/pricing/> (read 2026-12-14)
- <https://xdsoft.net/jodit/pro/> (read 2026-12-14)
- <https://xdsoft.net/jodit/pro/docs/plugin/iframe-editor/> (read 2026-12-14)
- <https://xdsoft.net/jodit/pro/docs/plugin/math/> (read 2026-12-14)
- <https://xdsoft.net/jodit/pro/docs/plugin/paste-code/> (read 2026-12-14)
- <https://xdsoft.net/jodit/pro/docs/plugin/todo-list/> (read 2026-12-14)
- <https://yiitap.pileax.ai/api/component/overview> (read 2026-12-14)
- <https://yiitap.pileax.ai/api/component/react/yii-editor> (read 2026-12-14)
- <https://yiitap.pileax.ai/demo/vue> (read 2026-12-14)
- <https://yiitap.pileax.ai/guide/getting-started> (read 2026-12-14)
- <https://yiitap.pileax.ai/guide/introduction> (read 2026-12-14)
- <https://yiitap.pileax.ai/logo.svg> (read 2026-12-14)
- <https://yoopta.dev> (read 2026-12-14)

## A note on Blok

This article is published on Blok's own site. To keep the ranking fair, Blok was scored with the same ten measures and read from the same kind of sources as every other editor: its repo, its npm package and its docs. The five measures of what you get were added after the first draft and were then applied to all 63 maintained editors the same way. So was the block-types measure, which counts the block types Notion offers, official add-ons included, and weighs each by what it lets you build. Blok places first on them. On adoption it scores zero, and the editors around it have tens of thousands of stars.
