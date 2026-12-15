# @bloklabs/mcp

An MCP server for [Blok](https://blokeditor.com). It lets outside agents read and edit Blok documents.

## What it is

The server exposes six tools.

| Tool | What it does |
|---|---|
| `blok_list_documents` | Lists documents the caller may open, if the source can list them. |
| `blok_open` | Opens a document and returns a `handle`. Every other tool takes it. Without `documentId` it opens the only document, or the one whose id or title equals `query`; otherwise it returns the list to choose from. |
| `blok_read` | Returns the document view for a handle. |
| `blok_describe` | Returns the command contract, or one tool or command. |
| `blok_execute` | Runs one batch of commands on a handle. |
| `blok_close` | Closes a handle. Live: leaves the room. Stored: optional, since every batch already saved. |

A document opens in one of two modes:

- **Live**: the agent joins the document's sync room as a participant. People see it work.
- **Stored**: the agent loads the saved document, edits it, and saves it back after every batch.

Agents write rich text with commands. They never write Markdown or HTML into block data. On initialize the server sends `instructions`:

- The rich-text rules: the marks, colour presets, link defaults, and equation and page embeds.
- The editing rules the in-app assistant gets too, such as "change only the blocks the request is about" and "put related edits in one `blok_execute` call".
- How to reach a sub-page: open the page block's `data.pageId` with `blok_open`.
- How to make a sub-page, where the server can: insert a page block. See `--page-titles page-map`.

## Prompts

The server also offers the built-in Ask AI buttons as MCP prompts. A client lists them with `prompts/list` and shows them, for example as slash commands. The prompt text is the one Ask AI sends.

| Prompt | What it does |
|---|---|
| `improve` | Improve writing |
| `proofread` | Fix spelling and grammar |
| `shorter` | Make shorter |
| `longer` | Make longer |
| `simplify` | Simplify language |
| `explain` | Explain |
| `summarize` | Summarize |
| `actionItems` | Find action items |
| `continue` | Continue writing |

The arguments:

- `documentId`: the document to work on. Without it, `blok_open` lists the documents to choose from.
- `selection`: the selected text, word for word. `improve`, `shorter`, `longer`, `simplify` and `explain` need it. With it, `proofread` fixes only that text; without it, the whole document.
- `blockId`: the block the selection is in, or, for `continue`, the block to write after.

The prompt tells the model to open the document with `blok_open`, find the text with `doc.find` and edit with `blok_execute`. Host buttons set in `agent.assistant.actions` are not served.

## Install and run locally

Run it against a folder of JSON documents:

```sh
npx @bloklabs/mcp --source files:./docs
```

It speaks MCP over stdio by default. Add it to Claude Code or Claude Desktop like this:

```json
{
  "mcpServers": {
    "blok": {
      "command": "npx",
      "args": ["@bloklabs/mcp", "--source", "files:/abs/path/to/docs"]
    }
  }
}
```

Over stdio, credentials come from environment variables, not from the MCP client.

## Live rooms

Pass `--sync-url` to join rooms on a Blok sync service.

- `--origin` sets the `Origin` header the server sends to the room.
  - A sync service in ticket mode checks `Origin` on every client, browser or not.
  - So a backend must send an origin the service allows (its `--allow-origin` list).
  - `Origin` is a cross-site guard, not proof of identity. The ticket is what authenticates.
- Tickets come from one of two places:
  - `BLOK_SECRET`: the MCP server signs tickets itself with the sync service's secret.
  - `--ticket-url` with `BLOK_MCP_HOST_TOKEN`: the MCP server asks your host for a ticket. The host checks the human's rights. This is the recommended hosted mode.
- `--sync-url` needs one of the two. Without a ticket the room cannot name the agent, so the server refuses to start.
- `BLOK_SECRET` over `--http` also needs `--authorize`. Otherwise any caller could get a ticket for any document. Over stdio it is allowed alone.
- The ticket's `user` must equal the agent's actor id, not the human's id. Otherwise the open is refused.
- The ticket route answers 403 when the human may not open the document. The agent gets `FORBIDDEN`, and a live handle ends. A 401 means the host token was refused; the agent gets a retryable error.
- `blok_open` reports the handle's `durability`:
  - `acknowledged`: the server has a journal, and each batch waits for its acks.
  - `best-effort`: the server has no journal and makes no durability claim.
  - `saved-on-execute`: a stored document, saved after every batch.
- `blok_open` lists the commands a live handle refuses in `unavailableCommands`, each with a `reason`. `blok_describe` marks them `available: false` too.
- `history.undo` and `history.redo` take back and redo the handle's own batches. They never touch what other people wrote. When someone else changed what a batch added, removed or moved, they answer `CONFLICT` and change nothing.
- Each `blok_execute` result says what happened to that batch in `delivery`.
- `blok_close` reports `hostRecordLags`. The host's stored record lags the agent's edits until the room writes it back.

## Stored documents

Pick a source with `--source`.

**`--source endpoint:<url>`** reuses the document endpoint contract the sync service already uses.

- Load: `GET <url>/<doc>`. Save: `PUT <url>/<doc>` with `Blok-Doc-Version`.
- A document the host never saved (`null`, or `{"data": null}`) opens empty, and `blok_open` reports `exists: false`. So does a missing file under `files:`. The first save creates it.
- `BLOK_DOC_ENDPOINT_AUTH` is sent as the `Authorization` header. It opens every document, so run this source only from a trusted backend.
- Answer a stale `PUT` with `409`. Without it, saves are last-writer-wins.
- `--source-list <url>` turns on `blok_list_documents`. The route contract:
  - Request: `GET <url>?query=&cursor=&limit=`.
  - Response: `{ "documents": [{ "id": "...", "title": "..." }], "nextCursor": "..." }`. `title` and `nextCursor` are optional.

**`--source files:<dir>`** stores each document as `<dir>/<id>.json`. It is meant for local use.

- An id uses letters, digits, `.`, `_` and `-`, does not start with `.`, and is at most 200 characters.
- Ids are case-sensitive. An id that matches a stored file only when case is ignored is refused.
  - On a disk that ignores case (the macOS and Windows default), two ids that differ only by case cannot both exist. Whichever is saved first owns the name.
- Saves are atomic: a temp file, then a rename. The file keeps its permissions, and the data is flushed to disk before the rename.
- A save checks a SHA-256 hash of the file first. If the file changed since it was opened, the save is refused.
- Saves of one file run one at a time, across processes too. Each save holds a lock file beside the file it writes, named after it in lower case: `.<file name>.lock`, like `.doc.json.lock`.
  - Only blok-mcp honors the lock. Another program writing the file is still caught by the hash check, except in the moment between the check and the rename.
  - A lock older than 30 seconds is treated as left by a crashed process and removed.
- A document that is a symlink is saved through to its target, so the link stays. The lock sits beside the target, so saves through the link and saves of the target wait for each other.
  - A link to a missing file is refused, on open and on save.
  - `page.rename` and `page.setIcon` refuse a page block whose id links to the open document, as they do for the open document's own id.

Stored mode is refused when `--sync-url` is set. A sync service owns those documents, and a stored write would fight the room.

## Hosted

- `--http <host:port>` serves Streamable HTTP instead of stdio.
- A non-loopback address needs `--public`. `--public` needs `--auth oauth`.
- Over HTTP the server also needs a per-document check, or it refuses to start. OAuth says who is calling, not which documents they may open.
  - Pass `--authorize`, or
  - serve live rooms only: `--ticket-url` with no `--source`, so your host decides each ticket.
- `--auth oauth` makes the server an OAuth resource server. It needs `--oauth-issuer`, `--oauth-audience` and `--oauth-jwks`.
  - Tokens are checked against the issuer's JWKS. The audience must name this server.
  - Tokens must be JWT access tokens (RFC 9068): the header `typ` must be `at+jwt` or `application/at+jwt`. Tokens with any other `typ`, or none, are refused, so an ID token cannot pass as an access token.
  - Scopes: `blok.read` (list, open read-only, read, describe) and `blok.write` (open for writing, execute).
  - Protected Resource Metadata is served at `/.well-known/oauth-protected-resource`.
  - The principal is the token's `sub`. A token with no `sub` gets `client:<client_id>` (or its `azp`), so a machine client never shares a user's handles or `--authorize` answers.
  - A `sub` that is not a non-empty string, or that starts with `client:`, is refused. So is a token that names no `sub`, `client_id` or `azp`.
- A request with a non-loopback `Origin` header is refused.
- Live handles hold sockets, so run it as a long-lived process.
- To scale out stored mode, give every process one shared handle store (`handleStore`, or `--handle-store files:<dir>` for processes on one machine). Any process can then serve any call for a stored handle. See "Shared handle store" below.
- Live handles hold sockets and never go into the store. To scale out live mode, route on the `Mcp-Param-Blok-Handle` header, so every call for a live handle reaches the process that holds it. Some clients do not mirror `x-mcp-header` parameters into headers; to serve them in live mode, run a single instance.

## Shared handle store

By default each process keeps its stored handles in memory. With a handle store, a stored handle lives in the store as a record (`BlokMcpHandleRecord`, JSON, `v: 1`): the opener (principal, client name, scopes, actor), the document id, write access, the source version, whether it must reload, the document itself and its undo steps.

- Each call leases the handle, rebuilds the session from the record, runs, saves the batch to the source, saves the record, and releases the lease.
- If the record cannot be saved after the source save, the batch still answers, the error goes to stderr, and the handle is closed: the next call answers `UNKNOWN_HANDLE`.
- A record opened under another tool contract (a rolling deploy) answers `VERSION_SKEW`; open the document again.
- A call from another principal answers `UNKNOWN_HANDLE`. Blok checks this, not the store.
- A process that stops drops only its own leases. It never clears the store.
- The per-principal cap (`--max-handles`) counts the stored handles plus this process's live handles.

What a store must do (`BlokMcpHandleStore`):

- `count(principal, idleMs)` answers the principal's handles that have not expired.
- `tryAdd(handle, record, maxPerPrincipal, idleMs)` counts the principal's handles and adds the new one as one atomic step. A plain `COUNT` then `INSERT` is not atomic: hold a per-principal lock (SQL `SELECT … FOR UPDATE` on a principal row, or a Redis Lua script).
- `acquire(handle, idleMs, timeoutMs)` gives one lease per handle across all processes. It waits up to the timeout, then answers `busy`; Blok answers `SOURCE_UNAVAILABLE` (retryable). `unknown` means no such handle, or it expired.
- The lease has `renew()`, `save(record)`, `release()` and `remove()`. Each one checks that the lease still holds the handle (a lease token: SQL `UPDATE … WHERE lease_token = ?`, Redis compare in a Lua script). A lost lease must make `renew`, `save` and `remove` throw and change nothing. `release` after the lease is gone does nothing.
- There is no `remove` without a lease. `blok_close` and a record that could not be saved both remove through the lease.
- `sweep(idleMs)` deletes every handle idle longer than `idleMs` that nobody leases, of every principal. Blok calls it every 60 seconds, and stops at shutdown. A store that expires records by itself (Redis `PEXPIRE` at release, `PERSIST` while leased) may do nothing. A SQL store needs it, or the records stay forever.
- A handle expires after the idle time without a lease. A leased handle never expires; `release` restarts its idle time.
- Leases need a time limit. A holder that dies must not hold a handle forever, so a lease ends unless it is renewed. Blok calls `renew()` every 5 seconds while a call holds the lease, so the store needs no timer of its own: give the lease a TTL of 30 seconds and extend it on each `renew`. A failed `renew` is logged, and the call goes on; if the lease was lost, its `save` or `remove` is refused.
- Blok passes only handles of 1–128 characters of `[A-Za-z0-9_-]`. Any other handle from a client answers `UNKNOWN_HANDLE` before the store is called.
- Records can be large: the undo steps are whole documents, and the newest step is always kept, so a record has no fixed size limit. In MySQL use `LONGTEXT` or `JSON`, not `TEXT` (64 KiB).
- Keep the record exactly as given. `scopes: null` and `scopes: []` mean different things, so a serializer must not drop nulls (no `omitempty` in Go, no `WhenWritingNull` in C#).
- A record of another format (`v` other than `1`) answers `UNKNOWN_HANDLE`.
- Any error the store throws is logged in full, and the agent sees `SOURCE_UNAVAILABLE` (retryable). It is not answered as a protocol error, even when Blok runs inside a host's server: a store outage passes.

Records are trusted. Blok checks only the principal and the tool contract of a record. Anyone who can write the store can forge the actor, scopes, client name, document and undo steps, and so write any content the principal may write. Keep the store writable by Blok's processes only.

Exclusivity is best effort. Leases are time-limited, so a paused holder (a frozen process, a suspended VM) can lose its lease while it still runs, and two processes can run one call each on the same handle. The lost holder's own `save` and `remove` then fail, and the batch it already saved still answers. What keeps a save from being lost is the source's version check: a stale save must answer `409` (`DOCUMENT_CHANGED`). A source that does not check versions can lose writes across processes.

`--handle-store files:<dir>` is the reference store. It keeps each handle in `<dir>` and locks with lock files, so several processes on one machine can share it. Its files are not meant to be shared with the C#, Go or Rust servers.

- It refuses to start on Windows, where its privacy checks cannot be made. Use your own store there.
- The directory must be owned by the process's effective user, with no group or world access (`chmod 700`), and must not be a link. A server running as root refuses a directory another user owns.

## Host duties

- On an ASP.NET host, `IBlokAuthorization` sees the agent's actor id, not the human's. Map it back to the human for your document checks.
- `--authorize <module|url>` decides who may open what:
  - A URL is a webhook. It gets `POST { "principal", "documentId", "write" }` and must answer `200 { "allowed": true | false }`. Any other answer means no.
  - Anything else is a module path. Its default export is `(principal, documentId, write) => Promise<boolean>`. Node only: the C#, Go and Rust builds take only a webhook URL and refuse a module path at startup.
  - It runs before every open, and again on each later call.
  - `blok_list_documents` shows only the documents it allows the caller to read. Without it, the list is unfiltered.
- `--page-titles page-map` lets agents rename other pages and set their icons. It shows up only if your host reads each page's title from that page document's title.
  - It also lets agents make sub-pages. Inserting a page block creates a document under a new id, and the block's `data.pageId` names it. The agent then names it with `page.rename` and fills it with `blok_open`.
  - The new id must pass `--authorize` as a write first. If it does not, nothing is created and the insert fails with `FORBIDDEN`.
  - In stored mode the server saves an empty document there.
  - With `--sync-url` the server joins the new page's room once and leaves. The sync service loads it empty and seeds it, so its ticket and `IBlokAuthorization` must let the agent open an id it has never seen, and your document endpoint must answer `null` for it. If the room is refused, the insert fails with `FORBIDDEN` or `SOURCE_UNAVAILABLE`.
  - In live mode your document endpoint gets no PUT for the new page yet. It gets one when someone writes in the page, or under a journal when the room is opened again.
  - The document stays, empty, if the batch fails after it was made or the insert is undone. When a later command in that batch fails, `error.details.orphaned` lists it. A save or a room that refuses the batch does not. Delete it yourself if you do not want it.
  - To make each page yourself, for example as your own article, pass `createPage` (library) or `--create-page <url>` (webhook). It needs a stored `--source` and cannot be used with `--sync-url`: the server refuses to start. Without `page-map` it is never called.
    - It gets `{ parentDocumentId, principal, actor, suggestedPageId }` and answers the new page id, or `null` to refuse. Use `suggestedPageId` or your own id: 1 to 512 characters, no control characters.
    - Blok then does not run `--authorize` on the new id and saves nothing for it. You make the document your source loads for that id. A later `blok_open` of it runs `--authorize` as usual.
    - `null` fails the insert with `FORBIDDEN` "You may not create a page document here.", and nothing is saved.
    - A throw or a bad id is logged in full to stderr. The agent sees `SOURCE_UNAVAILABLE` "The host could not create the page.". When the batch already made pages, it sees `ORPHANED_SIDE_EFFECT` instead: `details.orphaned` lists them, and `details.cause` is `APPLY_FAILED` "The batch stopped on a server error. Nothing was written.". The parent is not saved.
    - The webhook gets `POST` with `Content-Type: application/json` and the body `{ "parentDocumentId", "principal", "actor": { "id", "name", "onBehalfOf" }, "suggestedPageId" }`. `200 { "pageId": "<id>" }` makes the page; `200 { "pageId": null }` refuses. Any other status, a redirect, a body without `pageId`, a network error or no answer within 10 seconds is a host error, not a refusal.
    - Undo, redo and `block.delete` never call it. An undone or failed insert leaves your page in place, with no parent pointing at it. Keep a new page hidden until a saved parent names its `pageId`.
  - Without `page-map`, a page insert fails with `COMMAND_UNAVAILABLE`, reason `host`. The page entry in `blok_describe` says the same: `insertUnavailableReason: "host"`.
  - One batch inserts at most 25 pages. A longer batch fails with `INVALID_ARGS` before any page is made.
  - Insert each page with its own `block.insert`. A page inside another block's `children` fails with `INVALID_ARGS`. A `block.update` that changes `data.pageId` fails with `FIELD_NOT_WRITABLE`.
  - `block.delete` on a page block removes only the link, as a person's Move to Trash does. The page document is never opened or changed, so trash and clean-up stay with your host. Undo brings back the same `pageId`, and redo makes no new page.
- An agent never deletes a database a person locked, or a block that holds one. That delete fails with `PRECONDITION_FAILED`, reason `locked`. A person can still delete it in the editor.

## Uploads

An agent can upload a file with `image.uploadFile`, `video.uploadFile`, `audio.uploadFile` or `file.uploadFile`. Each inserts a new block, the same block a person's upload gives.

- Only when you embed the server and pass `uploads` to `createBlokMcpServer`. There is no flag for it. Without it, these commands answer `COMMAND_UNAVAILABLE` with reason `host`.
- `uploads.uploader.uploadByFile(file, { kind, tool })` is your own uploader. It gets a `File` and returns `{ url, fileName? }`. A file card also keeps `size` and `mimeType` when you return them.
- The agent sends the bytes as base64 `data` with a `fileName`. Over HTTP the request body is capped at 4 MiB, so large files need stdio.
- `uploads.root` lets the agent send a `path` instead. The server reads only regular files under that folder.
  - A path that leaves the folder, through `..`, an absolute path or a symlink, is refused.
  - FIFOs, devices and folders are refused.
  - It works over stdio only. Over HTTP the caller is remote, so the server refuses to start with it.
- The type comes from the file name's extension, as a browser sets it. A `mimeType` that disagrees is refused.
- `uploads.limits` sets `types` and `maxSize` per kind, like a media tool's own config. The defaults are the tools' defaults: `image/*`, `audio/*` and `video/*`, any type for files; 30 MiB, and 100 MiB for video.
  - The size is checked before the bytes are decoded.
- An SVG is sent unchanged, as a person's upload sends it. Leave `image/svg+xml` out of `types` if your storage serves it on your own origin.
- When your uploader throws, the agent sees `TOOL_ACTION_FAILED` with the message "The upload failed." Your error's own message never reaches the agent, because it may name hosts, paths or credentials. The server logs the full error to stderr.
  - To tell the agent something, set a string `agentMessage` on the error you throw. The agent sees that text instead: `throw Object.assign(new Error('quota exceeded for tenant 42'), { agentMessage: 'The storage is full.' })`.
- An upload runs alone in its batch. When the batch fails after the upload, `error.details.orphaned` names the stored file. Delete it yourself.
- The server does not compress images, turn GIFs into video, read audio tags or make variants. The editor does those in the browser.

## Media origins

`--media-origins` (or `BLOK_MCP_MEDIA_ORIGINS`, or `mediaOrigins` in the library) limits where agent-written media may load from. It does what the editor's `agent.assistant.allowMediaUrl` does.

- Give a comma-separated list. Each entry is an origin, like `https://cdn.example.com`, or a scheme, like `https:`, for any host on it.
- An entry with a path, query, fragment or user name, or a scheme other than http and https, is refused at startup.
- A block that would load a URL from elsewhere fails with `DATA_REJECTED`, reason `media-url`. This covers images, video, audio, files, bookmark previews, row covers and file cells, and `src`, `srcset`, `poster` and CSS `url()` in inline HTML.
- Copying a file by URL (`image.setSource` with `uploads.uploader.uploadByUrl`) is refused the same way, before your uploader fetches it.
- `data:`, `blob:` and relative URLs are not checked. A URL that cannot be parsed is refused.
- A scheme-relative URL, like `//cdn.example.com/a.png`, counts as `https:`.
- Inline HTML is read only where it renders as HTML. Typed text in a paragraph is not read as HTML, and neither is a code block, unless it is Mermaid.
- The check cannot read some HTML, such as a CSS escape or `image-set()` in a style. It refuses that HTML, with `details.url` set to `blok:html-the-media-check-cannot-read`.
- So this check is stricter than the editor's `allowMediaUrl`, which lets such HTML through.
- Without it, or with an empty list, every URL loads.
- An empty `--media-origins` counts as not given, so `BLOK_MCP_MEDIA_ORIGINS` still applies.

## Locked databases

An agent unlocks a database a person locked only after a person says yes.

- If your client supports MCP elicitation, the server asks there. The person sees which database it is, and only ticking Unlock lets the agent go on. If they say no, nothing in that call is applied.
- If your client does not support elicitation, the unlock fails with `APPROVAL_REQUIRED`. The person can unlock it in the editor.
- Blok trusts the client to show the question to a person. The model cannot answer it through tool arguments.

## Custom tools

- `--manifest <file>` loads your custom block and inline tools, as a `BlokCustomToolsFile`.
- List each custom inline tool under `inlineTools`. Give its `name`, an optional `title`, and its `sanitize` rules.
  - Copy `sanitize` from the tool's `static sanitize`. Each tag maps to `true` or to its attributes, like `{"kbd":{"data-key":true}}`.
  - Function rules cannot go in a JSON file. Write the attributes out instead.
  - Its marks are `tag:<tag>` keys. Agents see them in the schema, and `blok_describe` answers for the tool by name.
  - Without this entry, the server removes the tool's marks when it writes the block.
  - The tool applies to every built-in block but code, and to your custom blocks. The file cannot limit it to some blocks.
  - Only text-formatting tags are allowed: `kbd`, `abbr`, `cite`, `dfn`, `q`, `small`, `samp`, `var`, `time`, `data`, `span`, `mark`, `code`, `a`, `ruby`, `rt`, `rp`, `bdi`, `bdo`, `ins`, `del`, `s`, `u`, `b`, `i`, `strong`, `em`, `sup`, `sub`.
  - Only plain attributes are allowed: `class`, `id`, `title`, `lang`, `dir`, `role`, `translate`, `datetime`, `value`, `data-*` and `aria-*`. A link (`a`) may also have `href`, `target` and `rel`. Its `href` gets the same unsafe-URL check as Blok's own links.
  - Anything else is refused, because the server cannot check it for unsafe URLs. That includes `style`, `on*`, `cite`, `xlink:href` and `data-blok-*`.

```json
{
  "formatVersion": 1,
  "blocks": [],
  "inlineTools": [{ "name": "kbd", "title": "Keyboard", "sanitize": { "kbd": { "data-key": true } } }]
}
```

- `--manifest-overrides <file>` hides tools or actions, or adds guidance.
- `--rich-text-fields` (or `BLOK_RICH_TEXT_FIELDS`) names rich text fields as JSON, like `{"callout":["title"]}`. It is used only for block types missing from the manifest.
- Custom tool action handlers do not run here. Custom tools get structural commands and field writes.

### Export both files from your editor

Without these files, the server serves every built-in block, even ones your editor does not have. `editor.agent.mcpConfig()` writes both files from the editor's own tools:

```js
const { manifest, overrides, warnings } = await editor.agent.mcpConfig();
// Save manifest as manifest.json and overrides as overrides.json.
```

- `manifest` lists your own block and inline tools.
- `overrides` keeps your `agent.overrides` and hides each built-in tool the editor does not have.
- `warnings` names what the server cannot serve the way the editor does:
  - A built-in block registered under another name becomes a custom block. Its built-in actions do not run.
  - An inline tool whose `sanitize` rules are functions is left out. The server erases its marks.
- Run it again after you add or remove a tool.

## All flags

A flag wins over its environment variable.

Pass a value as the next argument: `--auth oauth`, not `--auth=oauth`. An unknown flag or a stray argument is refused at startup.

| Flag | Env var | Default | What it does |
|---|---|---|---|
| `--source files:<dir>` / `endpoint:<url>` | | none | Where stored documents live. |
| `--source-list <url>` | | none | List route for the `endpoint` source. |
| | `BLOK_DOC_ENDPOINT_AUTH` | empty | `Authorization` header for the `endpoint` source. |
| `--sync-url <url>` | `BLOK_SYNC_URL` | none | Sync service for live rooms. |
| `--origin <origin>` | `BLOK_MCP_ORIGIN` | none | `Origin` sent to the sync service. |
| | `BLOK_SECRET` | none | Signs room tickets locally. |
| `--ticket-url <url>` | `BLOK_TICKET_URL` | none | Host route that mints room tickets. |
| | `BLOK_MCP_HOST_TOKEN` | none | Bearer token for `--ticket-url`. Required with it. |
| `--http <host:port>` | `BLOK_MCP_HTTP` | stdio | Serve Streamable HTTP. |
| `--public` | | off | Allow a non-loopback `--http` address. |
| `--auth none\|oauth` | | `none` | How HTTP callers authenticate. |
| `--oauth-issuer <url>` | | none | Expected token issuer. |
| `--oauth-audience <url>` | | none | This server's resource id. |
| `--oauth-jwks <url>` | | none | Issuer's JWKS URL. |
| `--authorize <module\|url>` | | none | Per-document access hook. A module path works in Node only. |
| `--create-page <url>` | | none | Webhook that makes each new sub-page document. Needs `--page-titles page-map` to run, and `--source`; refused with `--sync-url`. |
| `--principal <name>` | | `local` | Who the caller is over stdio. |
| `--manifest <file>` | | none | Custom block and inline tools. |
| `--manifest-overrides <file>` | | none | Tool and action overrides. |
| `--rich-text-fields <json>` | `BLOK_RICH_TEXT_FIELDS` | none | Rich text fields for unknown block types. |
| `--page-titles off\|page-map` | | `off` | Headless page rename and icon, and new sub-pages. |
| `--schema mixed\|envelope\|full` | | `mixed` | How `blok_execute` describes its commands. `mixed` gives the full arguments of the common commands, so the model needs no `blok_describe` call for them. |
| `--handle-idle-ms <ms>` | | `600000` | Idle time before a handle expires. |
| `--max-handles <n>` | | `8` | Open handles per principal. |
| `--handle-store memory\|files:<dir>` | | `memory` | Where stored handles live. `files:<dir>` shares them between processes on one machine. |
| `--media-origins <list>` | `BLOK_MCP_MEDIA_ORIGINS` | any | Where agent-written media may load from. See Media origins. |
| `--no-comments` | | comments on | Turn off the database comment commands. A host that keeps comments in its own system (a `comments` hook) must pass it, or agent comments stay invisible to people. `--comments` is accepted and changes nothing. |

## Other builds: C#, Go and Rust

The same server is also written in C#, Go and Rust. They take the same flags and environment variables, and one shared conformance suite checks each against this package. Each ships with every release, at the same version as this package.

| Build | Install | In your app | README |
|---|---|---|---|
| C# | `dotnet tool install -g Blok.Mcp`, or `dnx Blok.Mcp` | `builder.Services.AddBlokMcp(...)` and `app.MapBlokMcp("/mcp")`, from the `Blok.Server.Mcp` NuGet package | `packages/server/dotnet/Blok.Mcp`, `packages/server/dotnet/Blok.Server.Mcp` |
| Go | `go install github.com/JackUait/blok/packages/server/go/v3/cmd/blok-mcp@latest` | `blokmcp.New(blokmcp.Options{...})`, then `Handler()` or `ServeStdio` | `packages/server/go/blokmcp` |
| Rust | `cargo install blok-mcp` (Rust 1.99 or later) | `cargo add blok-mcp`, then `blok_mcp::Embedded::new(...)` | `packages/server/rust/crates/mcp` |

Each library's options change faster than this page. Its README lists them.

Where they differ from this package, on purpose:

- `--authorize` takes only an http(s) webhook URL. A module path is JavaScript, so they refuse it at startup.
- Uploads work only through the library API, as here: give the library your uploader. There is no flag for them.
- Each call runs in an embedded JavaScript engine, with a 60 second limit per call. Node has no such limit.
- Each engine also has a memory budget. C# counts 2 GiB of allocations per call, Go stops a call whose heap grows by about 1 GiB, and Rust lets one call hold 256 MiB.
- The C# library checks the `Host` header only when you list `AllowedHosts`. Without it, use ASP.NET Core's own `AllowedHosts` host filtering. `blok-mcp --http` here answers 403 to a `Host` that is not loopback, unless `--public`.
- In the Rust library, naming `hosts` in `Embedded::http` also serves callers from other machines, even without OAuth. Here a caller from another machine needs `--public`, and `--public` needs `--auth oauth`.
- The libraries can also open live handles on the rooms of their own app, in the same process, with no socket and no ticket: `LiveRooms` in C#, `Options.Rooms` in Go and `rooms` in Rust. They join a remote sync service too, as `--sync-url` does here (`SyncUrl` in C#).

## Limits

- Uploads need an embedded server with `uploads` (see Uploads). The CLI adds media by URL only.
- No Docker image.
- A handle expires after 10 minutes idle.
- A principal may hold 8 open handles.
- Call arguments, and the documents it opens and saves, may nest at most 48 levels of objects and arrays. Deeper ones are refused, in every build: the C#, Go and Rust engines read JSON only 64 levels deep.

## Versions

Upgrade `@bloklabs/core`, `@bloklabs/server` and `@bloklabs/mcp` together. They share the room format. A room in a format this server does not know fails with `VERSION_SKEW`.

## Embedding

`createBlokMcpServer(options)` runs the same server inside your own Node backend. Its options are typed as `BlokMcpOptions`.

### Add Blok to your own MCP server

`createBlok(options, hooks)` serves Blok's `blok_*` tools and prompts on an MCP server you build with `@modelcontextprotocol/server`. Your server keeps its own name, instructions, tools, prompts, transport and sign-in. A working example is in [`examples/embed/server.mjs`](examples/embed/server.mjs).

```js
import { createMcpHandler, Server } from '@modelcontextprotocol/server';
import { createBlok } from '@bloklabs/mcp';

const blok = createBlok({ source: { kind: 'files', dir: './docs' }, authorize: async (principal, documentId, write) => true });
const handler = createMcpHandler(() => {
  const server = new Server({ name: 'my-app', version: '1.0.0' }, { instructions: `My instructions.\n\n${blok.instructions}` });

  blok.attach(server, { tools: myTools, callTool: myCallTool, prompts: myPrompts, getPrompt: myGetPrompt });

  return server;
});
// Pass the signed-in user as authInfo: handler.fetch(request, { authInfo: { ..., extra: { sub: userId } } }).
```

- Options are `BlokMcpOptions`; `transport` and `auth` are not needed. `parseBlokMcpArgs(argv, env)` reads the `blok-mcp` flags into them.
- `authorize` is required, as over HTTP: Blok cannot see your transport. `auth: oauth` and `principal` are refused; your server signs callers in.
- Who calls: by default the `authInfo` you passed to the SDK, named by `extra.sub`. Pass `hooks.caller(ctx)` to read it yourself. An anonymous caller gets the protocol error `-32600` "Blok needs a signed-in caller."; a caller with no name gets "Blok needs a named caller (sub or NameIdentifier).". `hooks.anonymousPrincipal` serves anonymous callers as that principal instead. All anonymous callers then share it: its handles and its handle limit. Pick a principal no real user can have.
- Scopes: by default Blok ignores the token's scopes, since your server owns sign-in; make read-only agents in `authorize`. When `hooks.caller` returns `scopes`, Blok checks `blok.read` and `blok.write` as the standalone server does.
- A handle belongs to the caller that opened it. Another principal gets `UNKNOWN_HANDLE`.
- `attach` throws when one of your tool or prompt names is a Blok name, or when the server already answers `tools/list`, `tools/call`, `prompts/list` or `prompts/get`. It also throws when you list tools without `callTool`, or prompts without `getPrompt`. Other names reach your `callTool` and `getPrompt`. To install those four handlers yourself, use `blok.handlers(server, { tools, prompts })`; it checks your names the same way.
- Blok's tools answer exactly as the standalone server's, including its protocol errors and the approval question (`input_required`, or elicitation for 2025 clients).
- An error Blok did not expect, in a tool call, such as a throw from your `caller` hook, goes to stderr in full. The client gets `-32603` "Blok could not run this call.", never the error's text. Errors from your source or handle store answer `SOURCE_UNAVAILABLE` instead.
- Origin and Host checks, a body size cap and OAuth are your server's job. Stateless HTTP (a server per request) is supported; stateful sessions are not promised.
- `blok.close()` waits for calls in flight and closes every handle.

### Your own document store

Pass `source: { kind: 'custom', source }` to load and save stored documents through your own code. It replaces `files` and `endpoint`, and works with `createBlokMcpServer` too.

```js
import { BlokMcpSourceError } from '@bloklabs/mcp';

const source = {
  // One read for the text and its version, so they always match. Null: never saved.
  load: async (caller, documentId) => {
    const row = await db.read(documentId); // { text, version } or null

    return row === null ? null : { documentText: row.text, version: row.version };
  },
  // ifVersion null: the document must not exist yet. Otherwise it must equal the stored version.
  // writeIf compares and writes in one step and answers the new version, or null on a mismatch.
  save: async (caller, documentId, documentText, ifVersion) => {
    const version = await db.writeIf(documentId, documentText, ifVersion, caller.actor);

    if (version === null) {
      throw new BlokMcpSourceError('changed');
    }

    return { version };
  },
  // Optional: turns on blok_list_documents.
  list: async (caller, { query, cursor, limit }) => ({ documents: [{ id: 'doc', title: 'Notes' }], nextCursor: null }),
};
```

- `caller` is the caller that opened the handle: `{ principal, clientName, scopes, actor }`. Blok still runs `authorize` before every open and on every listed id.
- `load` answers the document as JSON text, as you store it. Blok parses it as it parses a file: a `blocks` array, at most 48 levels deep, a repeated key keeps its last value, lone surrogates read as U+FFFD.
- Ids are any string `authorize` allows, except `""`, `.` and `..`, which Blok refuses with `INVALID_ARGS` before it calls you. With `pageTitles: 'page-map'` and no `createPage`, Blok makes up the ids of new pages, so your store must take ids it did not choose.
- A save answered without a version is a host bug: the agent sees `SOURCE_UNAVAILABLE` "The host may have saved this document but did not say which version. Read it before you retry.", and the handle reloads.
- Refuse with `new BlokMcpSourceError(kind, agentMessage?)`: `changed` is `DOCUMENT_CHANGED`, `unavailable` is `SOURCE_UNAVAILABLE`, `forbidden` is `FORBIDDEN`, `invalidId` is `INVALID_ARGS`. The agent sees `agentMessage`, or Blok's own words when it is empty.
- Any other throw, and a bad load or save answer, goes to stderr in full. The agent sees `SOURCE_UNAVAILABLE` in generic words.
- A failed save drops the batch: the handle reloads your document, and the batch's undo step is gone.
- A custom source counts as a source everywhere: with `--ticket-url` it still needs `authorize`.
