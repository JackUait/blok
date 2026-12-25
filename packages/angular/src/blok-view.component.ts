import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  Renderer2,
  ViewEncapsulation,
  inject,
  type OnChanges,
} from '@angular/core';
import { blocksToViewNodes, type BlocksToHtmlOptions } from '@bloklabs/core/view';
import type { LooseOutputData, OutputData } from '@bloklabs/core';

import { drawViewNodes } from './draw-view-nodes';

/**
 * Shows a saved document without an editor. Works on the server too. The markup
 * is sanitized and built element by element, never through `innerHTML`.
 *
 * With `classes` on, import `@bloklabs/core/view.css`: the document then looks
 * like a read-only editor.
 *
 * ```html
 * <blok-view [data]="article"></blok-view>
 * ```
 */
@Component({
  selector: 'blok-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  // Emulated styles would put an attribute on every element made here.
  encapsulation: ViewEncapsulation.None,
  styles: 'blok-view { display: block; }',
  host: {
    // The value is never `blok`: that one resets all styles of the host page.
    'data-blok-interface': 'view',
    // Angular did not make the content, so it cannot match it on hydration.
    ngSkipHydration: 'true',
    '[attr.dir]': 'direction',
  },
})
export class BlokViewComponent implements OnChanges {
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly renderer = inject(Renderer2);

  /** The saved document. */
  @Input() data: OutputData | LooseOutputData | null | undefined;
  /** The view schema from `defineBlokSchema`, for a document made with custom tools. */
  @Input() schema?: BlocksToHtmlOptions['schema'];
  /** Your own renderers by tool name. They win over the built-in ones. */
  @Input() renderers?: BlocksToHtmlOptions['renderers'];
  /** What to do with a block of an unknown tool. The default is to skip it. */
  @Input() onUnknownBlock?: BlocksToHtmlOptions['onUnknownBlock'];
  /** Put `data-blok-tool="<type>"` on each block, for your CSS. */
  @Input() toolAttributes?: BlocksToHtmlOptions['toolAttributes'];
  /** Put `data-blok-id="<id>"` on each block, for links to a block. */
  @Input() blockIds?: BlocksToHtmlOptions['blockIds'];
  /** Rewrites the URL of blocks and links. Unsafe URLs are removed after it. */
  @Input() transformUrl?: BlocksToHtmlOptions['transformUrl'];
  /** Your own renderers for inline elements, by lowercase tag name. */
  @Input() inlineRenderers?: BlocksToHtmlOptions['inlineRenderers'];
  /** Makes the link of a `page` block. Without it a page card is not a link. */
  @Input() pageHref?: BlocksToHtmlOptions['pageHref'];
  /** The title, icon and access of a `page` block. */
  @Input() pageInfo?: BlocksToHtmlOptions['pageInfo'];
  /** Text direction, also set as `dir` on this element. */
  @Input() direction?: BlocksToHtmlOptions['direction'];
  /** Use the classes of the editor. On by default; `false` gives plain semantic markup. */
  @Input() classes?: BlocksToHtmlOptions['classes'];
  /** Also show the page title of the document. */
  @Input() documentTitle?: BlocksToHtmlOptions['title'];

  ngOnChanges(): void {
    const nodes = blocksToViewNodes(this.data, {
      schema: this.schema,
      renderers: this.renderers,
      onUnknownBlock: this.onUnknownBlock,
      toolAttributes: this.toolAttributes,
      blockIds: this.blockIds,
      transformUrl: this.transformUrl,
      inlineRenderers: this.inlineRenderers,
      pageHref: this.pageHref,
      pageInfo: this.pageInfo,
      direction: this.direction,
      classes: this.classes ?? true,
      title: this.documentTitle,
    });

    drawViewNodes(this.renderer, this.host, nodes);
  }
}
