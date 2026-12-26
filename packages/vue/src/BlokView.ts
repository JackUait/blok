import { defineComponent, h, type PropType } from 'vue';
import type { BlocksToHtmlOptions } from '@bloklabs/core/view';
import type { LooseOutputData, OutputData } from '@bloklabs/core';

import { useBlokView } from './useBlokView';

/**
 * Shows a saved document without an editor, in one `<div>`. Works on a server
 * too. The markup is sanitized and built element by element.
 *
 * With `classes` on, import `@bloklabs/core/view.css`: the document then looks
 * like a read-only editor.
 */
export const BlokView = defineComponent({
  name: 'BlokView',
  props: {
    /** The saved document. */
    data: { type: Object as PropType<OutputData | LooseOutputData | null>, default: undefined },
    /** The view schema from `defineBlokSchema`, for a document made with custom tools. */
    schema: { type: Object as PropType<BlocksToHtmlOptions['schema']>, default: undefined },
    /** Your own renderers by tool name. They win over the built-in ones. */
    renderers: { type: Object as PropType<BlocksToHtmlOptions['renderers']>, default: undefined },
    /** What to do with a block of an unknown tool. The default is to skip it. */
    onUnknownBlock: { type: String as PropType<BlocksToHtmlOptions['onUnknownBlock']>, default: undefined },
    /** Put `data-blok-tool="<type>"` on each block, for your CSS. */
    toolAttributes: { type: Boolean, default: false },
    /** Put `data-blok-id="<id>"` on each block, for links to a block. */
    blockIds: { type: Boolean, default: false },
    /** Rewrites the URL of blocks and links. Unsafe URLs are removed after it. */
    transformUrl: { type: Function as PropType<BlocksToHtmlOptions['transformUrl']>, default: undefined },
    /** Your own renderers for inline elements, by lowercase tag name. */
    inlineRenderers: { type: Object as PropType<BlocksToHtmlOptions['inlineRenderers']>, default: undefined },
    /** Makes the link of a `page` block. Without it a page card is not a link. */
    pageHref: { type: Function as PropType<BlocksToHtmlOptions['pageHref']>, default: undefined },
    /** The title, icon and access of a `page` block. */
    pageInfo: { type: Function as PropType<BlocksToHtmlOptions['pageInfo']>, default: undefined },
    /** Use the classes of the editor. `false` gives plain semantic markup. */
    classes: { type: Boolean, default: true },
    /** Text direction, also set as `dir` on the wrapper. */
    direction: { type: String as PropType<BlocksToHtmlOptions['direction']>, default: undefined },
    /** Also show the page title of the document. `title` stays the tooltip of the wrapper. */
    documentTitle: { type: Boolean, default: false },
  },
  setup(props) {
    const content = useBlokView(
      () => props.data,
      () => ({
        schema: props.schema,
        renderers: props.renderers,
        onUnknownBlock: props.onUnknownBlock,
        toolAttributes: props.toolAttributes,
        blockIds: props.blockIds,
        transformUrl: props.transformUrl,
        inlineRenderers: props.inlineRenderers,
        pageHref: props.pageHref,
        pageInfo: props.pageInfo,
        classes: props.classes,
        direction: props.direction,
        title: props.documentTitle,
      })
    );

    // The value is never `blok`: that one resets all styles of the host page.
    return () => h('div', { 'data-blok-interface': 'view', dir: props.direction }, [content()]);
  },
});
