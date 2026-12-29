/**
 * Asked before blocks leave for a page the host just made. A tool with text for
 * one of them that the document lacks (an open cell editor) calls `keep`, and
 * the blocks stay: the page was made without that text.
 */
export const BlocksLeave = 'blocks leave';

export interface BlocksLeavePayload {
  /** Whether this block is one of those that leave. */
  leaves: (blockId: string) => boolean;
  keep: () => void;
}
