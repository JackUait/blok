/**
 * Notion's clipboard flavors for a text selection, which carry no
 * `text/_notion-blocks-v3-production`:
 * - `text/_notion-text-production`: a range inside one block. It holds the
 *   block's whole rich text and the selected character range.
 * - `text/_notion-multi-text-production`: a range across blocks. Its
 *   `blockSelection` is a v3 payload whose blocks Notion already cut to the range.
 */
import { notionRichTextToHtml, parseNotionBlocksV3 } from './notion-blocks-v3';
import type { NotionParsedBlock } from './notion-blocks-v3';

export const NOTION_TEXT_MIME = 'text/_notion-text-production';
export const NOTION_MULTI_TEXT_MIME = 'text/_notion-multi-text-production';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseJson = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
};

/**
 * The selected slice of a one-block range as Blok inline HTML, or `null` when
 * the payload is not one. A mention or equation is one placeholder character
 * in Notion's text, so it is kept whole when the range touches it.
 */
export function parseNotionTextRange(json: string): string | null {
  const parsed = parseJson(json);
  const selection = isObject(parsed) ? parsed.selection : undefined;

  if (!isObject(parsed) || !Array.isArray(parsed.editing) || !isObject(selection)) {
    return null;
  }
  const { startIndex, endIndex } = selection;

  if (typeof startIndex !== 'number' || typeof endIndex !== 'number') {
    return null;
  }
  const segments: unknown[][] = parsed.editing.filter((segment: unknown): segment is unknown[] => Array.isArray(segment));
  const starts = segments.map((_, i) => segments.slice(0, i).reduce((sum, segment) => sum + segmentText(segment).length, 0));
  const sliced = segments.flatMap((segment, i): unknown[][] => {
    const text = segmentText(segment);
    const from = Math.max(startIndex - starts[i], 0);
    const to = Math.min(endIndex - starts[i], text.length);

    return from < to ? [[text.slice(from, to), ...segment.slice(1)]] : [];
  });

  return notionRichTextToHtml(sliced);
}

/**
 * The blocks of a range across blocks, or `null` when the payload is not one.
 * A range that starts or ends in another field (a file's caption) gives that
 * block's selected text as a plain line.
 */
export function parseNotionMultiTextRange(
  json: string,
  hasTool?: Parameters<typeof parseNotionBlocksV3>[1]
): NotionParsedBlock[] | null {
  const parsed = parseJson(json);

  if (!isObject(parsed) || !isObject(parsed.blockSelection)) {
    return null;
  }
  const blocks = parseNotionBlocksV3(JSON.stringify(parsed.blockSelection), hasTool);
  const ends = isObject(parsed.multiTextSelection) ? [parsed.multiTextSelection.start, parsed.multiTextSelection.end] : [];

  return blocks?.map((block) => {
    const end = ends.find((point) => isObject(point) && lastPointerId(point.pointerPath) === block.id);

    if (!isObject(end) || isTitlePath(end.attributePath)) {
      return block;
    }

    return { ...block, tool: 'paragraph', data: { text: notionRichTextToHtml(end.copiedText) } };
  }) ?? null;
}

const segmentText = (segment: unknown[]): string => (typeof segment[0] === 'string' ? segment[0] : '');

const lastPointerId = (path: unknown): unknown => {
  const last: unknown = Array.isArray(path) ? path[path.length - 1] : undefined;

  return isObject(last) ? last.id : undefined;
};

const isTitlePath = (path: unknown): boolean =>
  Array.isArray(path) && path.length === 2 && path[0] === 'properties' && path[1] === 'title';
