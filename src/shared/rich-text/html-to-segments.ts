import { parsePresetColorVar } from '../color-presets';
import { PAGE_REFERENCE_ATTR } from '../page-reference';
import { DATE_MENTION_ATTR } from '../date-mention';
import { PERSON_MENTION_ATTR } from '../person-mention';
import { EQUATION_SOURCE_ATTR } from '../equation-mark';
import { ANNOTATION_ATTR, ANNOTATION_SUBTITLE_ATTR } from '../annotation-mark';
import type { InlineNode } from './inline-tree';
import { readEmbed } from './guards';
import { hasUnsafeUrlProtocol } from '../url-policy';
import type { RichText, RichTextAnnotation, RichTextLink, RichTextMarks, RichTextSegment, RichTextTextSegment } from '../../../types/rich-text';

const SIMPLE_MARKS: Record<string, keyof RichTextMarks> = {
  strong: 'bold', b: 'bold', em: 'italic', i: 'italic', u: 'underline',
  s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough',
  code: 'code', sup: 'sup', sub: 'sub',
};

/**
 * Block-level, void or replaced tags the run model cannot hold; kept verbatim as
 * an html embed. Explicit on purpose: a tag missing here is walked as a mark, so
 * a text-less one vanishes (that is right for an empty `<b></b>`).
 */
export const OPAQUE_TAGS = new Set([
  'img', 'p', 'ul', 'ol', 'li', 'div', 'table', 'hr',
  'input', 'video', 'audio', 'iframe', 'svg', 'math', 'canvas', 'object', 'embed', 'picture', 'wbr', 'source', 'track',
]);


/** Fixed key order: it keeps saved output stable, and the echo check compares it. */
const MARK_ORDER: Array<keyof RichTextMarks> = [
  'annotation', 'link', 'color', 'background', 'highlight', 'bold', 'italic', 'underline', 'strikethrough', 'code', 'sup', 'sub',
];

const readColor = (value: string | undefined, mode: 'text' | 'bg'): string | undefined => {
  if (value === undefined || value === '' || value === 'transparent') {
    return undefined;
  }

  const preset = parsePresetColorVar(value);

  return preset !== null && preset.mode === mode ? preset.name : value;
};

const parseStyle = (style: string): Record<string, string> => Object.fromEntries(
  style.split(';')
    .map(rule => rule.split(':'))
    .filter(parts => parts.length >= 2)
    .map(([prop, ...rest]) => [prop.trim().toLowerCase(), rest.join(':').trim()])
);

const sortedRecord = (record: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));

const BOOLEAN_MARKS = new Set<keyof RichTextMarks>(['highlight', 'bold', 'italic', 'underline', 'strikethrough', 'code', 'sup', 'sub']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Segments write a link `{ href, target, rel }`; Yjs stores the keys sorted.
 * The two orders differ on purpose: readers rebuild this one, and the echo
 * check and the C# export compare it. A link without a string href is dropped.
 */
const canonicalLink = (link: unknown): RichTextLink | undefined => {
  if (!isRecord(link) || typeof link.href !== 'string') {
    return undefined;
  }

  return {
    href: link.href,
    ...(typeof link.target === 'string' ? { target: link.target } : {}),
    ...(typeof link.rel === 'string' ? { rel: link.rel } : {}),
  };
};

const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** `{ text, subtitle }` in that order. An annotation without a non-empty text is dropped. */
const canonicalAnnotation = (annotation: unknown): RichTextAnnotation | undefined => {
  if (!isRecord(annotation) || !isFilled(annotation.text)) {
    return undefined;
  }

  return {
    text: annotation.text,
    ...(isFilled(annotation.subtitle) ? { subtitle: annotation.subtitle } : {}),
  };
};

const stringEntries = (record: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

/** Off marks are absent: `null` (a Yjs format removal) counts as `undefined`. */
const markValue = (key: string, value: unknown): unknown => {
  if (key === 'link') {
    return canonicalLink(value);
  }
  if (key === 'annotation') {
    return canonicalAnnotation(value);
  }
  if (BOOLEAN_MARKS.has(key as keyof RichTextMarks)) {
    // A host may write `bold: false`; only `true` is a mark.
    return value === true ? true : undefined;
  }
  if (value === null) {
    return undefined;
  }
  // A peer or host can store any value; a non-string attribute or colour would crash the writer.
  if (key === 'color' || key === 'background') {
    return typeof value === 'string' ? value : undefined;
  }
  if (key.startsWith('tag:')) {
    return isRecord(value) ? sortedRecord(stringEntries(value)) : undefined;
  }

  return value;
};

const inMarkOrder = (names: string[]): string[] => {
  const unknownKeys = names.filter(name => !MARK_ORDER.includes(name as keyof RichTextMarks)).sort();

  return unknownKeys.length === 0 ? MARK_ORDER : [...MARK_ORDER, ...unknownKeys];
};

const orderMarks = (marks: RichTextMarks): RichTextMarks | undefined => {
  const record = marks as Record<string, unknown>;
  const names = Object.keys(record);

  if (names.length === 0) {
    return undefined;
  }

  const ordered: Record<string, unknown> = {};

  // One mark is in order already.
  for (const key of names.length === 1 ? names : inMarkOrder(names)) {
    const value = record[key] === undefined ? undefined : markValue(key, record[key]);

    if (value !== undefined) {
      ordered[key] = value;
    }
  }

  return Object.keys(ordered).length === 0 ? undefined : ordered as RichTextMarks;
};

/** One run's marks as `canonicalizeSegments` writes them; `{}` when none are on. */
export const canonicalMarks = (marks: Record<string, unknown> | undefined): Record<string, unknown> =>
  (orderMarks((marks ?? {}) as RichTextMarks) ?? {}) as Record<string, unknown>;

const withMarks = (segment: RichTextSegment, marks: unknown): RichTextSegment => {
  const ordered = isRecord(marks) ? orderMarks(marks as RichTextMarks) : undefined;

  return ordered === undefined ? segment : { ...segment, marks: ordered };
};

/** The marks a `<mark>` adds, in the order they are written. */
const readMarkStyle = (attrs: Record<string, string>): RichTextMarks => {
  const style = parseStyle(attrs.style ?? '');
  const color = readColor(style.color, 'text');
  const background = readColor(style['background-color'], 'bg');
  const next: RichTextMarks = {};

  if (color !== undefined) {
    next.color = color;
  }
  if (background !== undefined) {
    next.background = background;
  }
  if (color === undefined && background === undefined) {
    next.highlight = true;
  }

  return next;
};

/**
 * The marks in force at one level: what the level adds over the one below.
 * Merged into one record only when a segment needs it, so a deep chain of
 * wrappers that each add a mark does not copy every mark at every level.
 */
const NO_MARKS: RichTextMarks = {};

interface MarkLayer {
  below: MarkLayer | null;
  adds: RichTextMarks;
  /** The merged marks, once a segment asked for them. */
  merged?: RichTextMarks;
}

/** The layer's marks: the nearest merged layer below it, with each later layer's additions over it. */
const marksOf = (top: MarkLayer): RichTextMarks => {
  if (top.merged !== undefined) {
    return top.merged;
  }

  const chain: MarkLayer[] = [ top ];

  // The root layer is always merged, so this stops.
  while (chain[chain.length - 1].merged === undefined) {
    chain.push(chain[chain.length - 1].below as MarkLayer);
  }

  const base = chain.pop() as MarkLayer;
  // Only the top layer keeps its record; keeping every layer's would be quadratic again.
  const merged: RichTextMarks = { ...base.merged };

  chain.reverse().forEach((layer) => Object.assign(merged, layer.adds));

  chain[chain.length - 1].merged = merged;

  return merged;
};

/**
 * Segments of the nodes in document order. An explicit stack, not recursion:
 * stored markup can nest deeper than the call stack.
 */
const walk = (roots: InlineNode[], rootMarks: RichTextMarks, out: RichTextSegment[]): void => {
  const root: MarkLayer = { below: null, adds: {}, merged: rootMarks };
  const stack: Array<{ nodes: InlineNode[]; index: number; layer: MarkLayer }> = [ { nodes: roots, index: 0, layer: root } ];
  const descend = (nodes: InlineNode[], layer: MarkLayer, adds?: RichTextMarks): void => {
    stack.push({ nodes, index: 0, layer: adds === undefined ? layer : { below: layer, adds } });
  };

  while (stack.length > 0) {
    const level = stack[stack.length - 1];

    if (level.index === level.nodes.length) {
      stack.pop();
      continue;
    }

    const node = level.nodes[level.index++];
    const { layer } = level;

    if (node.kind === 'text') {
      // HTML renders a raw newline as a space; only <br> is a line break.
      // Match whole runs, then test for \n: `\s*\n\s*` backtracks to quadratic on a long run with no \n.
      out.push(withMarks({ text: node.value.includes('\n') ? node.value.replace(/[ \t\n\r\f]+/g, (run) => (run.includes('\n') ? ' ' : run)) : node.value }, marksOf(layer)));
      continue;
    }

    const { tag, attrs } = node;

    if (tag === 'br') {
      out.push(withMarks({ text: '\n' }, marksOf(layer)));
    } else if (SIMPLE_MARKS[tag] !== undefined) {
      descend(node.children, layer, { ...NO_MARKS, [SIMPLE_MARKS[tag]]: true });
    } else if (tag === 'a' && attrs[PAGE_REFERENCE_ATTR] !== undefined) {
      out.push(withMarks({ embed: { page: { id: attrs[PAGE_REFERENCE_ATTR] } } }, marksOf(layer)));
    } else if (tag === 'a' && attrs.href !== undefined && !hasUnsafeUrlProtocol(attrs.href, 'href')) {
      const link = { href: attrs.href, ...(attrs.target === undefined ? {} : { target: attrs.target }), ...(attrs.rel === undefined ? {} : { rel: attrs.rel }) };

      descend(node.children, layer, { link });
    } else if (tag === 'a') {
      // No usable href (the sanitizer's policy strips an unsafe one): keep the text, not a junk `tag:a` mark.
      descend(node.children, layer);
    } else if (tag === 'span' && isFilled(attrs[ANNOTATION_ATTR])) {
      descend(node.children, layer, { annotation: { text: attrs[ANNOTATION_ATTR], subtitle: attrs[ANNOTATION_SUBTITLE_ATTR] } });
    } else if (tag === 'span' && attrs[EQUATION_SOURCE_ATTR] !== undefined) {
      out.push(withMarks({ embed: { equation: { expression: attrs[EQUATION_SOURCE_ATTR] } } }, marksOf(layer)));
    } else if (tag === 'mark') {
      descend(node.children, layer, readMarkStyle(attrs));
    } else if (OPAQUE_TAGS.has(tag) || (tag === 'time' && attrs[DATE_MENTION_ATTR] !== undefined) ||
      (tag === 'span' && isFilled(attrs[PERSON_MENTION_ATTR]))) {
      out.push(withMarks({ embed: { html: node.outerHtml } }, marksOf(layer)));
    } else {
      descend(node.children, layer, { [`tag:${tag}`]: sortedRecord(attrs) });
    }
  }
};

const sortKeys = (value: unknown): unknown => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;

  return Object.fromEntries(Object.keys(record).sort().map(key => [key, sortKeys(record[key])]));
};

/**
 * Key order inside nested values (`tag:*` attrs, link) must not split equal
 * marks. Takes only what `withMarks` made: a run without marks has no `marks`.
 */
const sameMarks = (a: RichTextSegment, b: RichTextSegment): boolean => {
  if (a.marks === undefined || b.marks === undefined) {
    return a.marks === b.marks;
  }

  return JSON.stringify(sortKeys(a.marks)) === JSON.stringify(sortKeys(b.marks));
};

// `'text' in` alone is true for a present-but-undefined key that an embed item may carry.
export const isTextSegment = (segment: RichTextSegment): segment is RichTextTextSegment =>
  'text' in segment && typeof segment.text === 'string';

/** The segment without its marks; `undefined` for an item no reader can show. */
const contentOf = (item: unknown): RichTextSegment | undefined => {
  if (!isRecord(item)) {
    return undefined;
  }
  if (typeof item.text === 'string') {
    return { text: item.text };
  }

  const embed = readEmbed(item.embed);

  return embed === undefined ? undefined : { embed };
};

/** The run with its marks in order; `undefined` for an item no reader can show. */
const canonicalRun = (raw: unknown): RichTextSegment | undefined => {
  const content = contentOf(raw);

  return content === undefined ? undefined : withMarks(content, (raw as { marks?: unknown }).marks);
};

/** Drops empty runs and joins neighbors with equal marks. Takes runs that are canonical one by one. */
const mergeRuns = (runs: RichTextSegment[]): RichText => {
  const out: RichTextSegment[] = [];

  for (const segment of runs) {
    const previous = out[out.length - 1];

    if (isTextSegment(segment) && segment.text === '') {
      continue;
    }
    if (isTextSegment(segment) && previous !== undefined && isTextSegment(previous) && sameMarks(previous, segment)) {
      out[out.length - 1] = { ...previous, text: previous.text + segment.text };
      continue;
    }
    out.push(segment);
  }

  return out;
};

/**
 * One spelling per document: marks in fixed order, empty marks and empty runs
 * dropped, adjacent runs with equal marks merged. Malformed items, embeds
 * and mark values are dropped, never thrown on. The echo check in
 * `blocks.render` compares this output, so it must be stable.
 * @param rich - segments in any spelling
 */
export const canonicalizeSegments = (rich: RichText): RichText =>
  mergeRuns((rich as unknown[]).map(canonicalRun).filter((run): run is RichTextSegment => run !== undefined));

/** A lone trailing `<br>` is the contenteditable placeholder, not a typed line. */
const dropPlaceholderBreak = (rich: RichText): RichText => {
  const last = rich[rich.length - 1];

  if (last === undefined || !isTextSegment(last) || !last.text.endsWith('\n')) {
    return rich;
  }

  const text = last.text.slice(0, -1);

  return text === '' ? rich.slice(0, -1) : [...rich.slice(0, -1), { ...last, text }];
};

/**
 * Parsed inline HTML → canonical segments.
 * @param nodes - parser-neutral tree
 */
export const inlineTreeToSegments = (nodes: InlineNode[]): RichText => {
  const out: RichTextSegment[] = [];

  walk(nodes, {}, out);

  // The walk writes each text run canonical. An embed's value is the page's own, so it is checked.
  const runs = out.map(run => (isTextSegment(run) ? run : canonicalRun(run)));

  return dropPlaceholderBreak(mergeRuns(runs.filter((run): run is RichTextSegment => run !== undefined)));
};
