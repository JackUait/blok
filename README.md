<p align="center">
  <a href="https://blokeditor.com" target="_blank" rel="noopener noreferrer">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./static/blok-logo-dark.svg">
      <img width="220" alt="Blok" src="./static/blok-logo-light.svg">
    </picture>
  </a>
</p>

<p align="center"><b>The editor people know from Notion, inside your own app.</b></p>

<!-- art:buttons:start (drawn by scripts/generate-readme-art.mjs) -->
<p align="center">
<a href="https://blokeditor.com/demo"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/btn-demo-dark.svg"><img width="132" height="36" alt="Live demo" src="./static/readme/btn-demo-light.svg"></picture></a><a href="https://blokeditor.com"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/btn-docs-dark.svg"><img width="96" height="36" alt="Docs" src="./static/readme/btn-docs-light.svg"></picture></a><a href="https://blokeditor.com/docs"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/btn-api-dark.svg"><img width="156" height="36" alt="API reference" src="./static/readme/btn-api-light.svg"></picture></a><a href="https://blokeditor.com/migration"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/btn-migrate-dark.svg"><img width="206" height="36" alt="Coming from Editor.js" src="./static/readme/btn-migrate-light.svg"></picture></a>
</p>
<!-- art:buttons:end -->

<p align="center">
<a href="https://blokeditor.com/demo"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/stage-dark.png"><img width="100%" alt="Everything is a block. A sample page in the editor: a heading, a line of text, a callout, a to-do list, a code block and a table, each beside the JSON it is saved as." src="./static/readme/stage-light.png"></picture></a>
</p>

<!-- art:try:start (drawn by scripts/generate-readme-art.mjs) -->
<p align="center">
<a href="https://blokeditor.com/demo"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/try-dark.svg"><img width="208" height="46" alt="Try it yourself" src="./static/readme/try-light.svg"></picture></a>
</p>
<!-- art:try:end -->

## Start

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/step-1-dark.svg"><img width="100" height="24" alt="1. Install" src="./static/readme/step-1-light.svg"></picture></p>

```bash
npm install @bloklabs/core
```

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/step-2-dark.svg"><img width="190" height="24" alt="2. Create the editor" src="./static/readme/step-2-light.svg"></picture></p>

<table>
<tr>
<td width="62%">

```js
import { Blok, allTools } from '@bloklabs/core/full';

const editor = new Blok({
  holder: 'editor',   // the id of a <div> on your page
  tools: allTools,
});
```

That is a working editor. Write in it, type <code>/</code> for more blocks.

</td>
<td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/start-page-dark.png"><img width="300" alt="The editor with a heading, a line of text and two to-dos" src="./static/readme/start-page-light.png"></picture></td>
</tr>
</table>

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/step-3-dark.svg"><img width="230" height="24" alt="3. Save what was written" src="./static/readme/step-3-light.svg"></picture></p>

```js
const data = await editor.save();
```

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/step-4-dark.svg"><img width="150" height="24" alt="4. Load it back" src="./static/readme/step-4-light.svg"></picture></p>

```js
await editor.render(data);
```

## Packages

<!-- packages:start (drawn by scripts/generate-readme-packages.mjs) -->
<p>
<a href="https://www.npmjs.com/package/@bloklabs/core"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/core-dark.svg"><img width="100%" alt="@bloklabs/core: The editor. Works with any framework, or without one." src="./static/packages/core-light.svg"></picture></a>
</p>

<p>
<b>Frontend framework</b><br>
<a href="https://www.npmjs.com/package/@bloklabs/react"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/react-dark.svg"><img width="50.48%" alt="@bloklabs/react: React components and hooks" src="./static/packages/react-light.svg"></picture></a><a href="https://www.npmjs.com/package/@bloklabs/vue"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/vue-dark.svg"><img width="49.51%" alt="@bloklabs/vue: Vue 3 components, composables" src="./static/packages/vue-light.svg"></picture></a><br>
<a href="https://www.npmjs.com/package/@bloklabs/svelte"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/svelte-dark.svg"><img width="33.65%" alt="@bloklabs/svelte: Svelte 5 components and runes" src="./static/packages/svelte-light.svg"></picture></a><a href="https://www.npmjs.com/package/@bloklabs/solid"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/solid-dark.svg"><img width="33.65%" alt="@bloklabs/solid: Solid 2 and 1.9 components" src="./static/packages/solid-light.svg"></picture></a><a href="https://www.npmjs.com/package/@bloklabs/angular"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/angular-dark.svg"><img width="32.69%" alt="@bloklabs/angular: Standalone Angular components" src="./static/packages/angular-light.svg"></picture></a>
</p>

<p>
<b>Server</b><br>
<a href="https://www.npmjs.com/package/@bloklabs/server"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/server-dark.svg"><img width="50.48%" alt="@bloklabs/server: For any backend. Run with npx" src="./static/packages/server-light.svg"></picture></a><a href="https://github.com/JackUait/blok/pkgs/container/blok-server"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/docker-dark.svg"><img width="49.51%" alt="blok-server: For any backend, in Docker" src="./static/packages/docker-light.svg"></picture></a><br>
<a href="https://pkg.go.dev/github.com/JackUait/blok/packages/server/go/v3/blokserver"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/go-server-dark.svg"><img width="50.48%" alt="blokserver: For Go: a module or a binary" src="./static/packages/go-server-light.svg"></picture></a><a href="https://crates.io/crates/blok-server"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/rust-server-dark.svg"><img width="49.51%" alt="blok-server: For Rust: a crate or a binary" src="./static/packages/rust-server-light.svg"></picture></a><br>
<a href="https://www.nuget.org/packages/Blok.Server.AspNetCore"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/aspnetcore-dark.svg"><img width="50.48%" alt="Blok.Server.AspNetCore: The server's routes, mounted in your ASP.NET Core app" src="./static/packages/aspnetcore-light.svg"></picture></a><a href="https://www.nuget.org/packages/Blok.Server"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/dotnet-server-dark.svg"><img width="49.51%" alt="Blok.Server: Converts documents in any .NET app. No web server" src="./static/packages/dotnet-server-light.svg"></picture></a>
</p>

<p>
<b>MCP server</b><br>
<a href="https://www.npmjs.com/package/@bloklabs/mcp"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/mcp-dark.svg"><img width="33.65%" alt="@bloklabs/mcp: For Node. Run it with npx" src="./static/packages/mcp-light.svg"></picture></a><a href="https://pkg.go.dev/github.com/JackUait/blok/packages/server/go/v3/blokmcp"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/go-mcp-dark.svg"><img width="33.65%" alt="blokmcp: Go: install or embed" src="./static/packages/go-mcp-light.svg"></picture></a><a href="https://crates.io/crates/blok-mcp"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/rust-mcp-dark.svg"><img width="32.69%" alt="blok-mcp: Rust crate: install or embed" src="./static/packages/rust-mcp-light.svg"></picture></a><br>
<a href="https://www.nuget.org/packages/Blok.Server.Mcp"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/aspnetcore-mcp-dark.svg"><img width="50.48%" alt="Blok.Server.Mcp: An MCP endpoint, mounted in your ASP.NET Core app" src="./static/packages/aspnetcore-mcp-light.svg"></picture></a><a href="https://www.nuget.org/packages/Blok.Mcp"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/dotnet-mcp-dark.svg"><img width="49.51%" alt="Blok.Mcp: A ready program. Install it as a .NET tool and run it" src="./static/packages/dotnet-mcp-light.svg"></picture></a><br>
<a href="https://glama.ai/mcp/servers/JackUait/blok"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/glama-dark.svg"><img width="100%" alt="Glama: Blok's MCP server in the Glama directory" src="./static/packages/glama-light.svg"></picture></a>
</p>

<p>
<b>Helpers</b><br>
<a href="https://www.npmjs.com/package/@bloklabs/presets"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/presets-dark.svg"><img width="50.48%" alt="@bloklabs/presets: File uploads to S3, Supabase, Cloudinary or IndexedDB" src="./static/packages/presets-light.svg"></picture></a><a href="https://www.npmjs.com/package/@bloklabs/cli"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/cli-dark.svg"><img width="49.51%" alt="@bloklabs/cli: Turns old HTML and Google Docs into Blok blocks" src="./static/packages/cli-light.svg"></picture></a>
</p>
<!-- packages:end -->

## More

<details>
<summary><b>Edit together in real time</b></summary>

Blok has live collaboration built in, on [Yjs](https://github.com/yjs/yjs).
Everyone who opens the same document edits it together and sees each other's cursors.

Run a Blok server, then point the editor at it:

```js
new Blok({
  holder: 'editor',
  tools: allTools,
  server: '/api/blok',
  collaboration: {
    doc: 'article-42',
    user: { name: 'Ann', color: '#f60' },
  },
});
```

The server comes in Node, Go, Rust and .NET. See [the server page](https://blokeditor.com/server).

</details>

<details>
<summary><b>Use Blok without a bundler</b></summary>

Save this as `index.html` and open it. No install, no build.

```html
<!doctype html>
<title>My editor</title>

<div id="editor"></div>

<script src="https://unpkg.com/@bloklabs/core/dist/blok.iife.js"></script>
<script>
  const editor = new BlokEditor.Blok({
    holder: 'editor',
    tools: BlokEditor.allTools,
  });
</script>
```

The script puts everything under the `BlokEditor` global.

</details>

<details>
<summary><b>Show saved content without the editor</b></summary>

Turn a saved document into HTML. It needs no browser, so it runs on your server.

```js
import { blocksToHtml } from '@bloklabs/core/view';

const html = blocksToHtml(data);
```

You get:

```html
<h2>Hello</h2><p>A <strong>block</strong>-based editor.</p>
```

`blocksToPlainText(data)` gives the text alone. Add `@bloklabs/core/view.css` to match the editor's look.

</details>

<details>
<summary><b>Change how Blok looks</b></summary>

Blok's colors and spacing are `--blok-*` CSS variables. Set them when you create the editor:

```js
new Blok({
  holder: 'editor',
  tools: allTools,
  style: {
    tokens: {
      '--blok-text-primary': '#1f2937',
      '--blok-focus-ring': '#7c3aed',
    },
  },
});
```

Change them later with `editor.tokens.set()`, for example on a switch to a dark theme.\
Every variable is in the [API reference](https://blokeditor.com/docs).

Blok keeps a 56px gutter beside the text for its + and ⋮⋮ buttons. In a window up to 650px wide it keeps 24px on both sides. It drops the gutter when the buttons are hidden (`readOnly: { hideControls: true }`). To change it, set `--blok-editor-gutter-start` (or `--blok-editor-gutter-end`) in CSS. `style.tokens` skips these two.

```css
[data-blok-interface] {
  --blok-editor-gutter-start: 0px;
}
```

</details>

<details>
<summary><b>Other entry points</b></summary>

- `@bloklabs/core/markdown`: `markdownToBlocks(md)` turns Markdown into Blok data.
- `@bloklabs/core/migrate`: upgrades saved data, and converts saved Editor.js documents.
- `@bloklabs/core/locales`: the language files, if you want to load them yourself. `loadEmojiNames(code)` gives emoji names and search words.
- `@bloklabs/core/icons`: the editor's icons as SVG strings.

</details>

---

<!-- art:foot:start (drawn by scripts/generate-readme-art.mjs) -->
<p>
<a href="https://blokeditor.com"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-blok-dark.svg"><img width="39.18%" alt="Blok" src="./static/readme/foot-blok-light.svg"></picture></a><a href="https://blokeditor.com"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-docs-dark.svg"><img width="9.25%" alt="Docs" src="./static/readme/foot-docs-light.svg"></picture></a><a href="https://t.me/that_ai_guy"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-telegram-dark.svg"><img width="19.71%" alt="Telegram channel" src="./static/readme/foot-telegram-light.svg"></picture></a><a href="./CONTRIBUTING.md"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-contributing-dark.svg"><img width="15.38%" alt="Contributing" src="./static/readme/foot-contributing-light.svg"></picture></a><a href="./LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-license-dark.svg"><img width="16.46%" alt="Apache-2.0" src="./static/readme/foot-license-light.svg"></picture></a>
</p>
<!-- art:foot:end -->

<sub>Blok was forked from <a href="https://github.com/codex-team/editor.js">Editor.js</a> by <a href="https://codex.so/">CodeX</a> in November 2025 and reworked heavily since. See <a href="./NOTICE">NOTICE</a> for attribution.</sub>
