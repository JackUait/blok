/**
 * What {@link Collaboration.connect} did.
 *
 * - `started`: a try to connect begins now.
 * - `running`: one is under way already. It may be receiving the document, so
 *   it is left alone.
 * - `connected`: the session is live.
 * - `stopped`: there is no session to connect. It ended for good
 *   (`collaboration:status` said `error`), or the editor has no `collaboration`.
 */
export type CollaborationConnectResult = 'started' | 'running' | 'connected' | 'stopped';

/**
 * Describes Blok`s collaboration API
 */
export interface Collaboration {
  /**
   * Starts the next try to connect now, instead of after the pause that
   * `retryInMs` names. For a "Try again" button; Blok also tries by itself.
   *
   * The next try waits for the document at least as long as the last one did,
   * and unsent edits stay in the queue. Opening the editor anew would start from
   * the shortest wait again.
   *
   * Do not call it on every `offline`: that takes away the pause that protects
   * a busy server.
   */
  connect(): CollaborationConnectResult;
}
