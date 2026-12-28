import type { BlockToolData } from '../../../types';
import type { BlockToolAdapter } from '../tools/block';
import { convertStringToBlockData } from './blocks';
import { generateBlockId } from './id-generator';
import { safeHref } from './sanitize-url';

/** What a block with `copyAsLink` copies as. */
export interface CopyLink {
  url: string;
  text: string;
}

/**
 * An unsafe URL never becomes an href. An empty text shows the url.
 * @param link - the link to write
 */
export const linkToHtml = (link: CopyLink): string => {
  const anchor = document.createElement('a');
  const href = safeHref(link.url);

  if (href !== null) {
    anchor.setAttribute('href', href);
  }
  anchor.textContent = link.text === '' ? link.url : link.text;

  return anchor.outerHTML;
};

/**
 * The default block holding the link. Goes through the default tool's import,
 * so a host's default tool need not store text under `text`.
 * @param link - the link to hold
 * @param defaultTool - the editor's default block tool
 */
export const linkToBlock = (link: CopyLink, defaultTool: BlockToolAdapter): { tool: string; data: BlockToolData } => ({
  tool: defaultTool.name,
  data: convertStringToBlockData(linkToHtml(link), defaultTool.conversionConfig, defaultTool.settings),
});

/** Cuts not yet pasted in this tab, each with the history that can undo it. Another tab or a reload never sees them. */
const pendingCuts = new Map<string, Record<string, unknown>>();

/**
 * Mint a token for a cut. Its first paste may recreate the block.
 * @param history - the undo history the cut is a step of
 */
export const rememberCut = (history: Record<string, unknown> = {}): string => {
  const token = generateBlockId();

  pendingCuts.set(token, history);

  return token;
};

/**
 * Whether a cut that is still to be pasted is a step of this history. In any
 * other document undo could bring the blocks back while the pasted ones stay.
 * @param token - the `cut` field of a pasted entry
 * @param history - the undo history of the document the paste goes to
 */
export const isCutOf = (token: unknown, history: Record<string, unknown>): boolean =>
  typeof token === 'string' && pendingCuts.get(token) === history;

/**
 * True only the first time for a token this tab minted.
 * @param token - the `cut` field of a pasted entry
 */
export const takeCut = (token: unknown): boolean =>
  typeof token === 'string' && pendingCuts.delete(token);
