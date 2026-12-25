import { blocksToHtml, blocksToViewNodes } from '@bloklabs/core/view';
import type { BlocksToHtmlOptions } from '@bloklabs/core/view';
import { toPlain } from './plain';
import type { Accessor } from './runtime-contract';
import { solid } from './solid-runtime';
import type { BlokViewContentProps, BlokViewProps } from './types';
import { drawViewNodes } from './view-nodes';

type Option = Exclude<keyof BlokViewContentProps, 'data' | 'documentTitle'>;

/** An object, so a new option of core does not compile until it is here. */
const OPTIONS: Record<Option, true> = {
  schema: true,
  renderers: true,
  onUnknownBlock: true,
  toolAttributes: true,
  blockIds: true,
  transformUrl: true,
  inlineRenderers: true,
  pageHref: true,
  pageInfo: true,
  classes: true,
  direction: true,
};
const OPTION_KEYS = Object.keys(OPTIONS) as Option[];
const OWN_KEYS = [...OPTION_KEYS, 'data', 'documentTitle', 'children', 'ref'] as const;

interface ViewInput {
  data: BlokViewContentProps['data'];
  options: BlocksToHtmlOptions;
}

/** Call it in a component body. The result is tracked, also inside a store. */
const readInput = (props: BlokViewContentProps): Accessor<ViewInput> => {
  // One memo per prop: a parent that spreads its props tells about every prop when one changes.
  const data = solid.memo(() => props.data);
  const title = solid.memo(() => props.documentTitle);
  const options = OPTION_KEYS.map((key) => [key, solid.memo<unknown>(() => props[key])] as const);

  return () => ({
    data: toPlain(data()),
    options: { ...Object.fromEntries(options.map(([key, read]) => [key, read()])), title: title() },
  });
};

/** Shows a saved document without an editor, also on a server. */
export const BlokView = (props: BlokViewProps): unknown => {
  const input = readInput(props);
  // `blocksToHtml` strips unsafe markup.
  const html = solid.memo(() => {
    const { data, options } = input();

    return blocksToHtml(data, { ...options, classes: options.classes ?? true });
  });

  return solid.div(
    solid.merge(
      {
        'data-blok-interface': 'view',
        get dir() {
          return props.direction;
        },
      },
      solid.omit(props, OWN_KEYS),
      {
        get innerHTML() {
          return html();
        },
      }
    ),
    (element) =>
      solid.giveRef(
        solid.untrack(() => props.ref),
        element
      )
  );
};

/** `BlokView` without the div around it, for a label or a table cell. */
export const BlokViewContent = (props: BlokViewContentProps): unknown => {
  const input = readInput(props);

  return solid.memo(() => {
    const { data, options } = input();

    return drawViewNodes(blocksToViewNodes(data, options));
  });
};
