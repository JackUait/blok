import type { Blok, BlockRenderedPayload, BlocksRenderedPayload, BreadcrumbsOptions } from '@bloklabs/core';
import type { Component } from 'solid-js';
import type { JSX } from '@solidjs/web';
import type { BlokEditorHandle, BlokViewContentProps, CreateBlokConfig } from './common.js';

export * from './common.js';

/** Div attributes without the ones that write content: the div belongs to Blok. */
export type ContainerAttributes = Omit<
  JSX.IntrinsicElements['div'],
  'children' | 'innerHTML' | 'innerText' | 'textContent'
>;

export interface BlokContentProps extends ContainerAttributes {
  /** The editor, or null while it is not ready. */
  editor: Blok | null;
}

/** The div an editor from `createBlok` lives in. Other attributes go on the div. */
export declare const BlokContent: Component<BlokContentProps>;

export type BlokTitleProps = BlokContentProps;

/**
 * Puts the page title of an editor in a div of your own. The editor needs
 * `pageTitle` set. On unmount the title goes back above the first block.
 *
 * @example
 * ```tsx
 * const editor = createBlok(() => ({ tools, pageTitle: true }));
 *
 * return <><BlokTitle editor={editor()} /><BlokContent editor={editor()} /></>;
 * ```
 */
export declare const BlokTitle: Component<BlokTitleProps>;

export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'> & ContainerAttributes;

/**
 * A breadcrumb bar in a div of your own. A changed `trail` is drawn in place, and
 * `pages` hooks are read live. A change to `look`, `navigator`, `label`,
 * `messages` or `nonce` rebuilds the bar.
 */
export declare const Breadcrumbs: Component<BreadcrumbsProps>;

/** Every `createBlok` config key, div attributes, and the props below. `style` is the editor's. */
export interface BlokEditorProps
  extends Omit<CreateBlokConfig, 'onReady'>,
    Omit<ContainerAttributes, keyof CreateBlokConfig | 'ref'> {
  /** The editor's methods. It is set at once, before the editor is ready. */
  ref?: BlokEditorHandle | ((handle: BlokEditorHandle) => void);
  /** When this changes, a new editor replaces the old one. Use it for the document id. */
  recreateKey?: unknown;
  /** Called once per editor, when it is ready. */
  onReady?: (editor: Blok) => void;
  /** Short for `i18n={{ locale }}`, and wins over it. */
  locale?: string;
  /** Called after a whole document was drawn. */
  onBlocksRendered?: (payload: BlocksRenderedPayload) => void;
  /** Called for each block that was drawn. */
  onBlockRendered?: (payload: BlockRenderedPayload) => void;
}

/**
 * The whole editor in one component. Other props go on its div.
 *
 * @example
 * ```tsx
 * <Show when={id()} keyed>
 *   {(docId) => <BlokEditor tools={tools} data={docs[docId]} onSave={(doc) => save(docId, doc)} />}
 * </Show>
 * ```
 */
export declare const BlokEditor: Component<BlokEditorProps>;

export interface BlokProviderProps {
  defaults: Partial<CreateBlokConfig>;
  children?: JSX.Element;
}

/**
 * Sets defaults for every `createBlok` and `BlokEditor` below it. They are live.
 * An editor's own config wins; `tools` and `migrations` are merged by name.
 */
export declare const BlokProvider: Component<BlokProviderProps>;

/** The options of `blocksToHtml`, plus div attributes. */
export interface BlokViewProps extends BlokViewContentProps, Omit<ContainerAttributes, keyof BlokViewContentProps> {}

/**
 * Shows a saved document without an editor. Works in SSR. Import
 * `@bloklabs/core/view.css` for the styles, or set `classes={false}` for bare
 * markup.
 */
export declare const BlokView: Component<BlokViewProps>;
