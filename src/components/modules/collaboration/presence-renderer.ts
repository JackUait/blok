import { oncePerFrame } from '../../utils/once-per-frame';

import { createAgentMarkerLayer, type AgentMarker } from './agent-marker-layer';
import { placeAgent, type AgentPlacement } from './agent-placement';
import {
  ANONYMOUS_LABEL_KEYS,
  assignAnonymousGlyphs,
  type AnonymousGlyph,
} from './anonymous-identity';
import { readCaret, type CaretPosition } from './caret-position';
import {
  agentColorFor,
  isPresenceColor,
  presenceColorFor,
  selectDrawableStates,
  type DrawableState,
  type PresenceState,
} from './presence';
import { createAvatarLayer, type AvatarLayer } from './presence-avatars';
import { createCaretLayer, type CaretLayer, type CaretPeer } from './presence-carets';
import { readAgentCursor, readAgentField, type RemoteAgent, type RemoteAgentCursor } from './remote-agents';

export interface PresenceRendererOptions {
  /**
   * The editor WRAPPER, not the redactor: the redactor is under the
   * modifications observer, and writes there would be a stream of records
   * for every block to filter. Watched for reflow so carets stay on the text
   * they point into.
   */
  host: HTMLElement;
  /** The holder of a block, or null when the id names nothing here. */
  resolveHolder: (blockId: string) => HTMLElement | null;
  /** That block's editable elements, in the order its own `inputs` reports. */
  resolveInputs: (blockId: string) => HTMLElement[];
  /**
   * Presence UI is suppressed while this is true (`readOnly.hideControls`).
   * Read on every pass rather than at construction — but only on a pass, so a
   * runtime toggle takes effect on the next awareness change, not instantly.
   */
  isHidden?: () => boolean;
  /** How long after its last move a peer's caret counts as still moving. */
  restAfterMs?: number;
  /**
   * Localizes an anonymous peer's label. Omit and they still get a silhouette,
   * just no tooltip — a label in the wrong language would be worse than none.
   */
  translate?: (key: string, vars?: Record<string, string>) => string;
  /**
   * Whether the READER published a name of their own.
   *
   * Their state is filtered out of the draw list but they are still in the
   * room, so their silhouette is still taken — and every other browser hands
   * it out to them. Without this the same peer is named differently in two
   * tabs, which is the one thing the scheme promises not to do.
   */
  isLocalAnonymous?: () => boolean;
  /** The display name of the participant with this verified user id, or null. */
  resolvePersonName?: (userId: string) => string | null;
  /** Which input of a block edits a data field, for drawing peers' agents. Omit: block level only. */
  resolveAgentInput?: (blockId: string, field: string) => number | null;
}

export interface PresenceRenderer {
  /**
   * Draw the peers. Every state is untrusted input from another browser, and
   * the pass re-selects them itself — presence already narrowed the list, but
   * this is the last gate before the DOM.
   * @param states - awareness states in map order
   * @param localClientId - this editor's own client id, never drawn
   */
  render(states: PresenceState[], localClientId: number | null): void;
  /**
   * Re-measure the carets already drawn. Local typing moves a remote caret
   * with no awareness traffic to ride on.
   */
  reposition(): void;
  /**
   * Somebody's state changed, and a later `render` will draw it. Holds nothing
   * for people who are not in `drawable`.
   * @param drawable - everybody that `render` would get now
   * @param news - the ones in it that were not heard yet
   */
  hear(drawable: DrawableState[], news: DrawableState[]): void;
  /**
   * A peer's edit to this block is on its way into the DOM. Their caret stops
   * being carried across local edits until it lands.
   * @param blockId - the block being rewritten from the wire
   */
  remoteEdit(blockId: string): void;
  /** Undo everything this renderer wrote. */
  clear(): void;
}

/** Longest name drawn. A peer can publish megabytes; the label shows a name. */
const MAX_NAME_LENGTH = 32;

/** A peer after every hostile field has been made safe. */
interface DrawablePeer {
  clientId: number;
  name: string;
  color: string;
  caret: CaretPosition | null;
  /** The block they are in: the caret's block, or `blockId` when they published no caret. */
  blockId: string | null;
  /** Their silhouette, for a peer who published no name; null for a named one. */
  glyph: AnonymousGlyph | null;
  /** Their gated `agent` field: an MCP agent, not a person. */
  agent: RemoteAgent | null;
  isAgent: boolean;
  /** The agent's own name, for its face's initials. */
  monogramName?: string;
}

/**
 * The block a peer named when they published NO caret — a peer on an image,
 * an embed or a table cell's native field, or a client from before carets
 * shipped. An absent caret is not a malformed one: a caret that is present
 * but rejected must not fall back to this, or a face would sit beside a block
 * whose caret this client refused to draw.
 * @param state - the peer's raw state
 */
const blockIdWithoutCaret = (state: Record<string, unknown>): string | null => {
  const { caret, blockId } = state;

  if (caret !== null && caret !== undefined) {
    return null;
  }

  return typeof blockId === 'string' && blockId !== '' ? blockId : null;
};

/**
 * Make one selected state safe to draw. Every field here is a value another
 * browser chose, so nothing but a string name, a hex colour and a well-formed
 * caret survives. An absent name is ordinary — `collaboration.user` is optional
 * — and becomes the empty string, which the pass draws as an anonymous peer.
 * @param entry - a state that passed the identity gate
 */
const readPeer = (entry: DrawableState): DrawablePeer => {
  const { name, color } = entry.state.user;
  const caret = readCaret(entry.state.caret);

  return {
    clientId: entry.clientId,
    // Cut by CODE POINT: slicing a string of astral characters in half leaves a
    // lone surrogate. The UTF-16 pre-slice bounds what `Array.from` has to
    // materialise — a peer can publish megabytes.
    name: typeof name === 'string'
      ? Array.from(name.trim().slice(0, 2 * MAX_NAME_LENGTH)).slice(0, MAX_NAME_LENGTH).join('')
      : '',
    color: isPresenceColor(color) ? color : presenceColorFor(entry.clientId),
    caret,
    blockId: caret?.blockId ?? blockIdWithoutCaret(entry.state),
    glyph: null,
    agent: readAgentField(entry.state.agent),
    isAgent: false,
  };
};

/**
 * Give every peer who published no name a silhouette and a localized label.
 *
 * The READER is counted too, though they are never drawn: the assignment has
 * to come out the same in every browser in the room, and each browser is the
 * one client missing from its own draw list.
 * @param peers - the peers this pass will draw
 * @param localClientId - this editor's own client id, or null before it is known
 * @param options - the label seam and whether the reader is nameless
 */
const nameTheNameless = (
  peers: DrawablePeer[],
  localClientId: number | null,
  options: Pick<PresenceRendererOptions, 'translate' | 'isLocalAnonymous'>
): DrawablePeer[] => {
  const anonymous = peers.flatMap(peer => (peer.name === '' ? [peer.clientId] : []));

  if (localClientId !== null && options.isLocalAnonymous?.() === true) {
    anonymous.push(localClientId);
  }

  if (anonymous.length === 0) {
    return peers;
  }

  const glyphs = assignAnonymousGlyphs(anonymous);

  return peers.map((peer) => {
    const glyph = peer.name === '' ? glyphs.get(peer.clientId) : undefined;

    return glyph === undefined
      ? peer
      : { ...peer, glyph, name: options.translate?.(ANONYMOUS_LABEL_KEYS[glyph]) ?? '' };
  });
};

/**
 * Name an MCP agent "<agent> for <person>". The person comes from the field's
 * own name, else the participant row with that verified id.
 * @param peers - peers after the anonymous pass
 * @param options - the label seam and the person lookup
 */
const labelAgents = (
  peers: DrawablePeer[],
  options: Pick<PresenceRendererOptions, 'translate' | 'resolvePersonName'>
): DrawablePeer[] => peers.map((peer) => {
  if (peer.agent === null) {
    return peer;
  }

  const person = peer.agent.onBehalfOfName ?? options.resolvePersonName?.(peer.agent.onBehalfOf) ?? null;
  const name = person === null || options.translate === undefined || peer.name === ''
    ? peer.name
    : options.translate('presence.agentFor', { agent: peer.name, person });

  return { ...peer, name, isAgent: true, monogramName: peer.name };
});

/**
 * Renders remote presence the way Notion splits it two ways: a face parked in
 * the gutter beside each peer's block, and a caret line at their exact
 * position.
 *
 * Each answers a different question — who is on this block, and where in the
 * sentence they are — which is why the caret carries no name. There is
 * deliberately NO block outline: an outline says only "somebody is in this
 * paragraph", which the gutter face says better and the caret says exactly.
 * Who is in the document at all is the HOST's to draw, from the
 * `collaboration:status` event's `participants` list.
 *
 * The caret write sits at a level the child-holder decoration law blesses — a
 * caret appended to a block's holder. It is inert for change tracking: for the
 * edited block, `isMutationBelongsToElement` compares against the TOOL ROOT,
 * and a node appended to the holder is not inside it — the childList escape
 * hatch only covers the tool root being added or removed. For a container
 * whose slot holds that holder, the record's nearest `data-blok-mutation-free`
 * ancestor is the container's own, so it scores mutation-free. Nothing is
 * written at or below a tool root, and no holder is ever wrapped.
 * @param options - host, block lookups, and the chromeless gate
 */
export const createPresenceRenderer = (options: PresenceRendererOptions): PresenceRenderer => {
  const { host } = options;

  const nearDraw = { run: (): void => undefined };
  // One pass for all the layers, however many blocks came near.
  const drawNear = oncePerFrame(() => nearDraw.run());

  const carets: CaretLayer = createCaretLayer({
    resolveHolder: options.resolveHolder,
    resolveInputs: options.resolveInputs,
    restAfterMs: options.restAfterMs,
    onNear: drawNear,
  });

  const avatars: AvatarLayer = createAvatarLayer({
    resolveHolder: options.resolveHolder,
    resolveInputs: options.resolveInputs,
    onNear: drawNear,
  });

  // Separate from `carets`: that layer is keyed by client id, and a person and
  // their in-app agent share one, so one layer would let the agent's caret
  // replace the person's.
  const agentCarets: CaretLayer = createCaretLayer({
    resolveHolder: options.resolveHolder,
    resolveInputs: options.resolveInputs,
    restAfterMs: options.restAfterMs,
    onNear: drawNear,
  });
  const agentMarkers = createAgentMarkerLayer({ resolveHolder: options.resolveHolder });

  /**
   * The flag on a peer's agent. An MCP agent's cursor is the agent itself,
   * already named "<agent> for <person>"; a person's in-app agent is named for them.
   * @param owner - the peer that published the cursor
   * @param agentName - the cursor's own, gated name
   */
  const agentLabel = (owner: DrawablePeer, agentName: string): string => {
    if (owner.isAgent) {
      return owner.name;
    }

    return options.translate === undefined || owner.name === ''
      ? agentName
      : options.translate('presence.agentFor', { agent: agentName, person: owner.name });
  };

  const placementOf = (cursor: RemoteAgentCursor): AgentPlacement => placeAgent(cursor, {
    resolveInputs: options.resolveInputs,
    inputIndexFor: options.resolveAgentInput ?? ((): null => null),
  });

  /**
   * What to draw for each peer's `agentCursor`. `selected` and `peers` share indexes.
   * @param selected - the states this pass draws
   * @param peers - the same states, made safe
   */
  const placeAgents = (
    selected: DrawableState[],
    peers: DrawablePeer[]
  ): { caretPeers: CaretPeer[]; markers: AgentMarker[] } => {
    const caretPeers: CaretPeer[] = [];
    const markers: AgentMarker[] = [];

    selected.forEach((entry, index) => {
      const cursor = readAgentCursor(entry.state.agentCursor);
      const owner = peers[index];

      if (cursor === null || owner === undefined) {
        return;
      }

      const name = agentLabel(owner, cursor.name);
      const color = cursor.color ?? agentColorFor(cursor.actorId);
      const placement = placementOf(cursor);

      if (placement.kind === 'caret') {
        caretPeers.push({ clientId: entry.clientId, name, color, caret: placement.caret });
      } else {
        markers.push({ key: entry.clientId, blockId: placement.blockId, name, color });
      }
    });

    return { caretPeers, markers };
  };

  /**
   * Every layer reads before any layer writes: a read after a write makes the
   * browser lay the page out again, once per person.
   */
  const repositionCarets = (): void => {
    [carets.measure(), agentCarets.measure()].forEach((write) => write());
  };

  /** Faces too: one of their blocks may have come near the screen. */
  const redrawAll = (): void => {
    [avatars.measure(), carets.measure(), agentCarets.measure()].forEach((write) => write());
  };

  nearDraw.run = redrawAll;

  const state = {
    reflow: null as ResizeObserver | null,
    fontsDone: null as (() => void) | null,
  };

  /**
   * Watch the editor for reflow, so carets follow the text they point into.
   *
   * A window resize rewraps every line under every remote caret and puts no
   * awareness traffic on the wire, so without this the carets sit at their old
   * coordinates until some peer happens to move. Attached lazily and dropped in
   * `clear()`, which is what a chromeless editor and a stopped session both go
   * through.
   */
  const watchReflow = (): void => {
    if (state.reflow !== null || typeof ResizeObserver === 'undefined') {
      return;
    }

    state.reflow = new ResizeObserver(redrawAll);
    state.reflow.observe(host);

    // A web font swapping in moves every line sideways without changing the
    // host's box, so the observer above never fires for it. Measured in
    // Chromium at 16px/24px: the caret moved a full character and the observer
    // did not run once. Undefined in jsdom, hence the guard.
    //
    // The event, not `fonts.ready`: that promise is REPLACED with a fresh
    // pending one every time the set re-enters loading, so a handle taken once
    // never hears the second cycle — and a second cycle is ordinary here, a
    // bold face arrives the first time somebody bolds text. `loadingdone`
    // fires once per cycle.
    const fonts: FontFaceSet | undefined = document.fonts;

    if (fonts !== undefined) {
      state.fontsDone = repositionCarets;
      fonts.addEventListener('loadingdone', state.fontsDone);
    }
  };

  const clear = (): void => {
    drawNear.cancel();
    carets.clear();
    avatars.clear();
    agentCarets.clear();
    agentMarkers.clear();
    state.reflow?.disconnect();
    state.reflow = null;

    if (state.fontsDone !== null) {
      document.fonts?.removeEventListener('loadingdone', state.fontsDone);
      state.fontsDone = null;
    }
  };

  return {
    render(states: PresenceState[], localClientId: number | null): void {
      if (options.isHidden?.() === true) {
        clear();

        return;
      }

      // Select, THEN cap — the order is the defence. `selectDrawableStates`
      // counts only peers it would actually draw against the cap, so junk
      // planted ahead of a real collaborator cannot take their place beside
      // their block or their caret off it.
      const selected = selectDrawableStates(states, localClientId);
      const peers = labelAgents(nameTheNameless(selected.map(readPeer), localClientId, options), options);

      const { caretPeers, markers } = placeAgents(selected, peers);

      [avatars.measure(peers), carets.measure(peers), agentCarets.measure(caretPeers)].forEach((write) => write());
      agentMarkers.render(markers);
      watchReflow();
    },

    reposition(): void {
      if (options.isHidden?.() === true) {
        return;
      }

      repositionCarets();
    },

    hear(drawable: DrawableState[], news: DrawableState[]): void {
      if (options.isHidden?.() === true) {
        return;
      }

      const agentSpots = new Map(news.map(({ clientId, state: published }) => {
        const cursor = readAgentCursor(published.agentCursor);
        const placement = cursor === null ? null : placementOf(cursor);

        return [clientId, placement?.kind === 'caret' ? placement.caret : null];
      }));
      const people = drawable.map(({ clientId }) => clientId);

      carets.retain(new Set(people));
      agentCarets.retain(new Set(people.filter((clientId) => agentSpots.get(clientId) !== null)));

      news.forEach(({ clientId, state: published }) => {
        carets.hear(clientId, readCaret(published.caret));
        agentCarets.hear(clientId, agentSpots.get(clientId) ?? null);
      });
    },

    // Not gated on `isHidden`: a chromeless editor has no carets drawn, so
    // this is already a no-op there, and a gate would mean a runtime toggle
    // back could un-hide a caret carrying a baseline from before the rewrite.
    remoteEdit(blockId: string): void {
      carets.remoteEdit(blockId);
      agentCarets.remoteEdit(blockId);
    },

    clear,
  };
};
