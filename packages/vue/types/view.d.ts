import type { DefineComponent, MaybeRefOrGetter, VNode } from 'vue';
import type { LooseOutputData, OutputData } from '@bloklabs/core';
import type { BlocksToHtmlOptions } from '@bloklabs/core/view';

export { getDirection, normalizeLocale } from '@bloklabs/core/locales';

/** Props of {@link BlokView}. Any other attribute goes to its `<div>`. */
export interface BlokViewProps {
  /** The saved document. */
  data?: OutputData | LooseOutputData | null;
  /** The view schema from `defineBlokSchema`, for a document made with custom tools. */
  schema?: BlocksToHtmlOptions['schema'];
  /** Your own renderers by tool name. They win over the built-in ones. */
  renderers?: BlocksToHtmlOptions['renderers'];
  /** What to do with a block of an unknown tool. The default is to skip it. */
  onUnknownBlock?: BlocksToHtmlOptions['onUnknownBlock'];
  /** Put `data-blok-tool="<type>"` on each block, for your CSS. */
  toolAttributes?: boolean;
  /** Put `data-blok-id="<id>"` on each block, for links to a block. */
  blockIds?: boolean;
  /** Rewrites the URL of blocks and links. Unsafe URLs are removed after it. */
  transformUrl?: BlocksToHtmlOptions['transformUrl'];
  /** Your own renderers for inline elements, by lowercase tag name. */
  inlineRenderers?: BlocksToHtmlOptions['inlineRenderers'];
  /** Makes the link of a `page` block. Without it a page card is not a link. */
  pageHref?: BlocksToHtmlOptions['pageHref'];
  /** The title, icon and access of a `page` block. */
  pageInfo?: BlocksToHtmlOptions['pageInfo'];
  /** Use the classes of the editor. On by default; `false` gives plain semantic markup. */
  classes?: boolean;
  /** Text direction, also set as `dir` on the wrapper. */
  direction?: BlocksToHtmlOptions['direction'];
  /** Also show the page title of the document. `title` stays the tooltip of the wrapper. */
  documentTitle?: boolean;
}

/**
 * Shows a saved document without an editor, in one `<div>`. Works on a server
 * too. The markup is sanitized and built element by element.
 *
 * With `classes` on, import `@bloklabs/core/view.css`: the document then looks
 * like a read-only editor.
 */
export declare const BlokView: DefineComponent<BlokViewProps>;

/**
 * Shows a saved document with no element around it, for places where a `<div>`
 * is not allowed, such as a `<label>`. Call the result in a render function, or
 * use it as a component: `<component :is="content" />`.
 *
 * `classes` is off by default: the classes of the editor need extra elements
 * around each block.
 */
export declare function useBlokView(
  data: MaybeRefOrGetter<OutputData | LooseOutputData | null | undefined>,
  options?: MaybeRefOrGetter<BlocksToHtmlOptions | undefined>
): () => VNode;
