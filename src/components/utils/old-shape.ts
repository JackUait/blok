import type { BlockToolData, OutputBlockData } from '../../../types';
import type { StubData } from '../../tools/stub';
import { blockDataToHtml, richTextFieldsFor } from '../../shared/rich-text/block-data';
import { matchLegacyRule } from '../migration/legacy-grammar.mjs';
import { expandToHierarchical } from './data-model-transform';
import { htmlToPlainText } from './plain-text';
import { humanizeToolName } from './string';

/** The fields of a converted block that hold words, in the order they are read. */
const WORD_FIELDS = ['text', 'title', 'code', 'latex', 'caption', 'description', 'fileName', 'url'];

const PLAIN_FIELDS = new Set(['code', 'latex', 'fileName', 'url']);

const LIST_TITLE_KEYS: Readonly<Record<string, string>> = {
  checklist: 'toolNames.todoList',
  ordered: 'toolNames.numberedList',
};

const TITLE_KEYS: Readonly<Record<string, string>> = {
  callout: 'toolNames.callout',
  header: 'toolNames.toggleList',
  quote: 'toolNames.quote',
  toggle: 'toolNames.toggleList',
};

const isFilled = (value: unknown): boolean =>
  (typeof value === 'string' || Array.isArray(value)) && value.length > 0;

/**
 * Whether the block holds words that today's shape keeps in blocks of their
 * own. A table is not one: its tool makes and writes its own cell blocks.
 */
export const holdsWordsOfOthers = (block: Pick<OutputBlockData, 'type' | 'data'>): boolean => {
  const rule = matchLegacyRule(block);

  if (rule === null || rule.cardinality === '1:1' || rule.legacyType === 'table') {
    return false;
  }

  const data = block.data as { title?: unknown; caption?: unknown; body?: { blocks?: unknown } | null };

  // Emptied ones have nothing to split off, and may have real children by now.
  if (rule.legacyType === 'callout') {
    return isFilled(data.title) || isFilled(data.body?.blocks);
  }

  return rule.legacyType !== 'quote' || isFilled(data.caption);
};

const wordsOf = ({ type, data }: OutputBlockData): string[] => {
  const html = blockDataToHtml(data, richTextFieldsFor(type), richTextFieldsFor);

  return WORD_FIELDS.flatMap((field) => {
    const value: unknown = html[field];

    if (typeof value !== 'string') {
      return [];
    }

    const words = PLAIN_FIELDS.has(field) ? value : htmlToPlainText(value);

    return words.trim() === '' ? [] : [words];
  });
};

const titleKeyOf = ({ type, data }: OutputBlockData): string | undefined =>
  type === 'list' ? LIST_TITLE_KEYS[String((data as { style?: unknown }).style)] ?? 'toolNames.bulletedList' : TITLE_KEYS[type];

/**
 * Data for the Stub tool that shows such a block. The converted blocks are
 * read for their words only and never reach the page.
 */
export const composeOldShapeData = (type: string, data: BlockToolData, id?: string): StubData => {
  const blocks = expandToHierarchical([{ id, type, data }], { warn: () => undefined });
  const depths = new Map<string, number>();
  const words = blocks.flatMap((block) => {
    const depth = typeof block.parent === 'string' ? (depths.get(block.parent) ?? 0) + 1 : 0;

    if (typeof block.id === 'string') {
      depths.set(block.id, depth);
    }

    return wordsOf(block).map((text) => ({ text, depth }));
  });

  return {
    savedData: { ...(id !== undefined && { id }), type, data },
    title: humanizeToolName(blocks[0]?.type ?? type),
    titleKey: blocks[0] === undefined ? undefined : titleKeyOf(blocks[0]),
    words,
  };
};
