import type { BlokConfig, Blok, BreadcrumbsOptions, EditorWidth, OutputData } from '@/types';

/** What `onSaveWithKey` and the `save-with-key` event get. */
export interface SavedWithKey {
  /** The whole document, as `onSave` gets it. */
  data: OutputData;
  /**
   * The `recreateKey` the saving editor was built with. After a document switch
   * it still names the old document, while your own id ref names the new one.
   */
  recreateKey: unknown;
}

/**
 * Configuration for the `useBlok` composable and the `<BlokEditor>` component.
 * Same as `BlokConfig` but without `holder` (managed by the adapter), plus a
 * reactive `width` prop.
 *
 * Reactive props (sync after mount without recreation). `hideToolbar`,
 * `toolbarPosition`, `inlineToolbar`, `theme`, `contrast`, `width` and
 * `style.tokens` go back to the default of core when they are taken away.
 * `placeholder` keeps its last text; pass `false` to clear it. While more than
 * one editor is open, the page keeps its last light or dark look when `theme`
 * goes back to `auto`; pass `light` or `dark` to change it:
 * - `readOnly` — calls `editor.readOnly.set(enabled, { hideControls })`; the
 *   object form's `hideControls` is live too (toggles in place — see
 *   `editor.readOnly.togglesInPlace`)
 * - `hideToolbar` — calls `editor.toolbar.setHidden(value)`
 * - `toolbarPosition` — calls `editor.toolbar.setPosition(value)`
 * - `inlineToolbar` — calls `editor.tools.setInlineToolbar(value)`
 *   (content-compared, so a fresh array with the same names is a no-op)
 * - `autofocus` — calls `editor.focus()` when changed to true
 * - `theme` — calls `editor.theme.set(value)`
 * - `contrast` — calls `editor.contrast.set(value)`
 * - `width` — calls `editor.width.set(value)`
 * - `placeholder` — calls `editor.placeholder.set(value)`
 * - `data` — re-renders via `editor.render(value)` when content changes
 *   (deep-equal–deduped and serialized; seeds the initial content at creation)
 *
 * The `onSave` config (inherited from `BlokConfig`) is the controlled output
 * half: it fires with the full serialized `OutputData` on every content change,
 * so `data` + `onSave` (or `v-model:data`) form a controlled component.
 */
export interface UseBlokConfig extends Omit<BlokConfig, 'holder'> {
  /**
   * Called on every save, with the `recreateKey` of the editor that saved. Turns
   * saving on by itself. When `onSave` is given too, `onSave` runs first.
   */
  onSaveWithKey?(saved: SavedWithKey): void;
  /** Editor content width mode. Synced reactively after mount via `editor.width.set()`. */
  width?: EditorWidth;
}

/** Props for the `BlokContent` component. */
export interface BlokContentProps {
  /** The Blok editor instance returned by `useBlok`. Pass null before it is ready. */
  editor: Blok | null;
}

/** Props for the `BlokTitle` component. Other attributes fall through to its `<div>`. */
export interface BlokTitleProps {
  /** The Blok editor instance, or null while it is not ready. */
  editor: Blok | null;
}

/** Props for the `Breadcrumbs` component: the core `Breadcrumbs` options without `holder`. Other attributes fall through to its `<div>`. */
export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'>;
