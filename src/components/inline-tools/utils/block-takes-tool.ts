import type { API } from '../../../../types';

/**
 * Whether the block of an editing host has the named inline tool.
 * @param api - the editor's API
 * @param host - the editing host, or null when there is none
 * @param toolName - the inline tool's name
 */
export const blockTakesTool = ({ blocks, tools }: Pick<API, 'blocks' | 'tools'>, host: HTMLElement | null, toolName: string): boolean => {
  const name = host === null ? undefined : blocks.getBlockByElement(host)?.name;
  const inlineTools = tools.getBlockTools().find((tool) => tool.name === name)?.inlineTools;

  // The public type of a tools collection does not say that it is a Map.
  return inlineTools instanceof Map && inlineTools.has(toolName);
};
