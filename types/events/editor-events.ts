/**
 * Public payloads and name map for editor lifecycle events observable via
 * `blok.events.on(...)`.
 *
 * These complement the mutation events delivered through the `onChange`
 * config callback ({@link ./block}). Use together with the exported event-name
 * constants `BlockRendered` (`'block:rendered'`) and `BlocksRendered`
 * (`'blocks:rendered'`).
 */

import type { ThemeMode } from '../api/theme';
import type { EditorWidth } from '../api/width';

export interface BlockReplayNative {
  readonly type: string;
  readonly parent: Readonly<{ present: false } | { present: true; value: string }>;
  readonly template: Readonly<{ present: false } | { present: true; value: boolean }>;
}

/** after is absent when the key was deleted. */
export interface BlockReplayChange {
  readonly path: readonly (string | number)[];
  readonly beforePresent: boolean;
  readonly afterPresent: boolean;
  readonly after?: unknown;
}

/**
 * A row this editor's own undo or redo moved from one parent to another.
 * `row` is the whole row after the move, read before any subscriber ran.
 */
export interface BlockReplayRelocation {
  readonly before: BlockReplayNative;
  readonly after: BlockReplayNative;
  readonly row: Readonly<{
    /** A person, relation or file list is an array of string-field records. */
    properties: Readonly<Record<string, string | number | boolean | null | ReadonlyArray<Readonly<Record<string, string>>>>>;
    position: string;
  }>;
}

/**
 * A sparse transaction record, not a current-state snapshot.
 *
 * `changes[].after` and `relocation.row` are raw document values. Blok has
 * not sanitized them, and a collaborator may have written them. Do not render
 * them as HTML or use them as a link without your own check.
 */
export interface BlockReplayCapture {
  readonly blockId: string;
  readonly type: 'add' | 'remove' | 'update';
  readonly origin:
    | 'local'
    | 'undo'
    | 'redo'
    | 'load'
    | 'remote'
    | 'move'
    | 'move-undo'
    | 'move-redo';
  readonly scope: 'keys' | 'replacement' | 'unknown';
  readonly native?: BlockReplayNative;
  readonly changes: readonly BlockReplayChange[];
  readonly relocation?: BlockReplayRelocation;
}

/**
 * Payload for the `block:rendered` event.
 */
export interface BlockRenderedPayload {
  /**
   * Id of the block that has just been rendered into the DOM.
   * Use `blok.blocks.getById(blockId)` to access it.
   */
  blockId: string;
}

/**
 * Payload for the `blocks:rendered` event.
 */
export interface BlocksRenderedPayload {
  /**
   * Number of top-level blocks rendered in the completed batch.
   */
  count: number;
}

/**
 * Payload for the `block:childrenMounted` event.
 */
export interface BlockChildrenMountedPayload {
  /**
   * Id of the CONTAINER block whose child slot has just been reconciled.
   */
  blockId: string;

  /**
   * Ids of that container's children, in model order — the blocks whose
   * holders now live inside the slot.
   */
  childIds: string[];
}

/**
 * One person visible in the shared session, as surfaced to the host.
 *
 * One entry per PERSON, not per connection: two browser tabs signed in as the
 * same user collapse into one entry with two `clientIds`. Without a verified
 * identity from the room the two cannot be recognised as one, so each keys on
 * its own client id.
 */
export interface CollaborationParticipant {
  /**
   * Server-verified identity of this person, or null when the room could not
   * verify one. NEVER what the peer claims about itself.
   *
   * The room's identity frame and this person's awareness state arrive on
   * independent schedules, so this can read null right after joining for a
   * peer who does have one, until a later status catches up. Do not use this
   * as a map key without a fallback (e.g. `clientIds[0]`), or every
   * participant collapses under the key `null`.
   */
  userId: string | null;

  /** In the document right now. Blok reports only people currently in the room, never someone who has left. */
  present: boolean;

  /** This editor's own reader. */
  self: boolean;

  /** Awareness client ids behind this entry, ascending. At least one. */
  clientIds: number[];

  /**
   * When this person last did something, in epoch ms on THIS browser's clock
   * after clamping for the peer's clock. Null when they published none.
   *
   * Blok does not decide who counts as idle and carries no threshold: compare
   * against your own clock with whatever window your product wants.
   */
  lastActiveAt: number | null;

  /**
   * The block this person's caret is in, or null when they have none. For an
   * entry that collapsed two tabs, the block of the more recently active one;
   * on an exact tie, the lowest `clientId`. A connection that never published
   * `activeAt` ranks older than any real stamp, so it only wins the tie when
   * neither tab has ever been active.
   */
  blockId: string | null;

  /** Display identity. Host-rendered, so treat every field as untrusted text. */
  user: {
    /** Published display name, trimmed and capped. Empty when they published none. */
    name: string;
    /** Resolved hex colour, never empty. */
    color: string;
    /** Space silhouette for a nameless participant, else null. */
    glyph: string | null;
    /** Localized anonymous phrase for that silhouette, else null. */
    label: string | null;
  };

  /**
   * Set when this participant is an agent connected through MCP, and its
   * `agent` awareness field passed Blok's checks. `onBehalfOf` is the user id
   * the agent works for. Treat every field as untrusted text.
   */
  agent?: {
    via: string;
    onBehalfOf: string;
    onBehalfOfName: string | null;
  };
}

/**
 * Why a collaboration session stopped for good. Every value means the same
 * thing operationally: the editor will NOT reconnect on its own, and it stays
 * read-only until the host recreates it.
 *
 * - `bad-request` — the document id or the connection request is unusable.
 * - `unauthorized` — the connection ticket was refused twice; it is not accepted.
 * - `forbidden` — this user may not open this document.
 * - `unsupported-format` — the document is stored in a schema this editor cannot read.
 * - `handshake-timeout` — repeated connections went unanswered; not a Blok sync endpoint.
 * - `oversized-update` — the document cannot be shipped: a frame the editor must
 *   send is larger than the server accepts. The content is still in the tab, so
 *   offer the user a copy before the page is closed.
 * - `apply-failed` — an incoming DOCUMENT frame could not be applied, so the
 *   document never materialised. A presence frame that fails to apply is
 *   dropped with a warning and is never terminal.
 *
 * A reset room is deliberately NOT here: the editor drops its copy and
 * reconnects, reporting `offline` while it does.
 */
export type CollaborationTerminalReason =
  | 'bad-request'
  | 'unauthorized'
  | 'forbidden'
  | 'unsupported-format'
  | 'handshake-timeout'
  | 'oversized-update'
  | 'apply-failed';

/**
 * Payload for the `collaboration:status` event.
 */
export interface CollaborationStatusChangedPayload {
  /**
   * Connection state of the collaboration session.
   *
   * - `connecting` — establishing the session, before the first sync.
   * - `connected` — synced and live with the server.
   * - `offline` — disconnected, and RETRYING: local edits (if the doc has
   *   server lineage) stay pending until it reconnects. `retryInMs` says when
   *   the next attempt is.
   * - `error` — stopped for good; nothing is pending because nothing will be
   *   sent. The editor stays read-only until the host recreates it. `error`
   *   says why.
   */
  status: 'connecting' | 'connected' | 'offline' | 'error';

  /**
   * People in the session, the reader included. Blok reports nobody who has
   * left: presence is ephemeral, and durable activity is the host's own record.
   */
  participants: CollaborationParticipant[];

  /**
   * Set on `error` only: why the session stopped for good.
   */
  error?: CollaborationTerminalReason;

  /**
   * WebSocket close code behind the transition, when there was one.
   */
  code?: number;

  /**
   * Human-readable explanation of the transition. Server-supplied close reasons
   * reach this field verbatim, so treat it as untrusted text — log it, do not
   * render it as markup.
   */
  reason?: string;

  /**
   * Set on `offline` only: milliseconds until the next reconnect attempt.
   */
  retryInMs?: number;

  /**
   * Whether this browser's edits are safely with the server, INDEPENDENT of
   * `status`: a `connected` session can still be holding work nobody has taken,
   * and an `offline` one can have nothing left to send.
   *
   * - `saved` — nothing is waiting and nothing is being written.
   * - `pending` — edits are journalled locally and not acknowledged yet.
   * - `blocked` — the local copy is broken, so nothing more may be sent.
   * - `quarantined` — edits were moved out of the queue and will never be sent;
   *   `quarantinedOperations` counts them. With `offline` on they stay in this
   *   browser's copy; in memory mode only the count survives, and nothing reads
   *   either of them back out today.
   * - `unavailable` — no durable save can be reported at all: the server speaks
   *   the legacy protocol, or nothing has been negotiated yet.
   *
   * Persistence reasons live HERE, never in `error`: that union means "the
   * editor will not reconnect", and a broken local store or a refused edit does
   * not stop the socket.
   *
   * DELIVERY. This is published whether or not the connection changed: a save
   * state that moves on its own emits an event, and an identical payload emits
   * none. A reconnect attempt still reports its own `offline` and `connecting`
   * states, each carrying the current save state; what it does not do is invent
   * a save change per retry. One replay lands shortly after the
   * editor is ready, so a host that subscribes once `isReady` resolves still
   * hears the state it is already in.
   *
   * The counts are a report, not a verdict. A local queue that cannot be read
   * at all answers zero rows, so zero under `blocked` means unknown rather than
   * nothing waiting.
   */
  save?: {
    state: 'saved' | 'pending' | 'blocked' | 'quarantined' | 'unavailable';
    reason?: 'local-storage-failed' | 'operation-rejected' | 'legacy-protocol';

    /**
     * An edit is over the server's message limit. With `pending` the editor is
     * read-only: the edit stays in the document and in `save()`, and goes out by
     * itself on a connection that takes its size. With `quarantined` it was left
     * by an earlier page load and is set aside, and the page opened without it.
     */
    cause?: 'oversized-update';
    pendingOperations: number;
    pendingBytes: number;
    quarantinedOperations: number;

    /**
     * Where the server journalled the last acknowledged edit. A DECIMAL
     * STRING: the ceiling is 2^64 - 1, which no `number` holds exactly.
     */
    serverSequence?: string;
  };
}

/**
 * Payload for the `i18n:changed` event.
 */
export interface I18nChangedPayload {
  /**
   * Locale in effect after the update.
   */
  locale: string;

  /**
   * Text direction of that locale, after any explicit override.
   */
  direction: 'ltr' | 'rtl';
}

/** Fired when `theme.set`, `width.set` or `width.toggle` changes a setting at runtime. Never for the boot config. */
export type SettingChangedPayload =
  | { setting: 'theme'; value: ThemeMode }
  | { setting: 'width'; value: EditorWidth };

/**
 * Payload for the `database:rowNotMoved` event: a row should have become
 * a page, by a drag or by "Move to", and stayed in its database. It is typed on `events.on` itself:
 * a new key in `BlokEditorEventMap` breaks hosts that list every event.
 */
export interface DatabaseRowNotMovedPayload {
  databaseId: string;
  rowId: string;
  /**
   * `comments`: the row has comments, which a page would lose. Comments your
   * own `comments` hook keeps count only when it gives `count`.
   * `changed`: the row was edited while your `create` made the page.
   * `discard` got that page.
   */
  reason: 'comments' | 'changed';
}

/**
 * Payload for the `blocks:cutPasted` event: blocks that were cut are pasted, and
 * had to get new ids, for instance in another document. A host that keeps things
 * by block id, such as comments, can move them along. It is not sent for a copy,
 * or for a paste that keeps its ids.
 *
 * All of it but the new ids comes from the clipboard, which a page can forge:
 * check that the person may change the old blocks before you act on it.
 */
export interface BlocksCutPastedPayload {
  /** The same for every paste of one cut. A second paste of it is a copy. */
  readonly cut: string;

  /** Old block id to new block id, children too. */
  readonly blocks: Readonly<Record<string, string>>;

  /** Old database id to its views, old view id to new view id. */
  readonly views: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/**
 * Payload for the `layer:changed` event: something opened over the page, or went away.
 */
export interface LayerChangedPayload {
  /** The same when the layer opens and when it closes, and never used again. */
  readonly id: string;

  /**
   * `sheet`: slides in from the bottom of a phone. A page inside a sheet is a layer of its own.
   * `preview`: a file shown large.
   * `dialog`: any other dialog.
   */
  readonly kind: 'dialog' | 'sheet' | 'preview';

  /** The layer fills the window, instead of a card over it. As it was when the layer opened. */
  readonly coversWindow: boolean;

  /** `true` when it opens. `false` when it starts to close, whatever closed it. */
  readonly open: boolean;

  /**
   * Closes the layer as its own Close button does. For a page inside a sheet: goes back to the page before it.
   * @returns `false` when the layer stays, for instance because it asks about unsaved changes
   */
  readonly close: () => boolean;
}

/**
 * Map of editor lifecycle event name -> payload.
 *
 * Subscribers get fully typed payloads for these well-known events while the
 * `Events` API still accepts arbitrary string event names for custom events.
 */
export interface BlokEditorEventMap {
  'block:rendered': BlockRenderedPayload;
  'blocks:rendered': BlocksRenderedPayload;
  'block:childrenMounted': BlockChildrenMountedPayload;
  'i18n:changed': I18nChangedPayload;
  'setting:changed': SettingChangedPayload;
  'collaboration:status': CollaborationStatusChangedPayload;
}
