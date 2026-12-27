import type { AgentPorts } from './types';

type MarkdownPort = AgentPorts['blocksToMarkdown'];

const READERS = new WeakSet<MarkdownPort>();

/** Marks a Markdown port that writes nothing into its document. It gets the draft's own values; any other gets a copy. */
export const onlyReads = (port: MarkdownPort): MarkdownPort => {
  READERS.add(port);

  return port;
};

export const readsOnly = (port: MarkdownPort): boolean => READERS.has(port);
