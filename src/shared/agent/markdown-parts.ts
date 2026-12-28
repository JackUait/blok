import type { AgentPorts } from './types';
import type { OutputBlockData } from '../../../types';

type MarkdownPort = AgentPorts['blocksToMarkdown'];

/** The Markdown of some whole trees of a document. A port keeps more in it, for its own `join`. */
export interface MarkdownPart { readonly text: string }

/** A Markdown port that can also write a document tree by tree, so that only the changed ones are written again. */
export interface MarkdownInParts<Part extends MarkdownPart = MarkdownPart> {
  write(blocks: OutputBlockData[]): Part;
  /** Undefined when a part reads a block of another one: then only the whole document gives its Markdown. */
  join(parts: readonly Part[]): ReturnType<MarkdownPort> | undefined;
}

const READERS = new WeakMap<MarkdownPort, MarkdownInParts | null>();

/** Marks a Markdown port that writes nothing into its document. It gets the draft's own values; any other gets a copy. */
export const onlyReads = (port: MarkdownPort, inParts: MarkdownInParts | null = null): MarkdownPort => {
  READERS.set(port, inParts);

  return port;
};

export const readsOnly = (port: MarkdownPort): boolean => READERS.has(port);

export const partsOf = (port: MarkdownPort): MarkdownInParts | null => READERS.get(port) ?? null;

