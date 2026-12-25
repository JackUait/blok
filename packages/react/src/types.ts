import type { DependencyList } from 'react';
import type { BlokConfig, Blok, BreadcrumbsOptions, EditorWidth, OutputData } from '@/types';

/** What `onSaveWithKey` gets. */
export interface SavedWithKey {
  /** The whole document, as `onSave` gets it. */
  data: OutputData;
  /**
   * The `deps` array the saving editor was built with, or undefined when it had
   * none. After a document switch it still names the old document, while your
   * own ref or store names the new one.
   */
  recreateKey: DependencyList | undefined;
}

/**
 * Configuration for useBlok hook.
 * Same as BlokConfig but without `holder` (managed by BlokContent), plus a
 * React-only reactive `width` prop.
 *
 * Reactive props (sync after mount without recreation). `hideToolbar`,
 * `toolbarPosition`, `inlineToolbar`, `theme`, `contrast`, `width` and
 * `style.tokens` go back to the default of core when they are taken away.
 * `placeholder` keeps its last text; pass `false` to clear it. While more than
 * one editor is open, the page keeps its last light or dark look when `theme`
 * goes back to `auto`; pass `light` or `dark` to change it:
 * - `readOnly` — calls `editor.readOnly.set(value)`; the object form also
 *   syncs `hideControls` via `editor.readOnly.set(enabled, { hideControls })`
 * - `hideToolbar` — calls `editor.toolbar.setHidden(value)`
 * - `toolbarPosition` — calls `editor.toolbar.setPosition(value)`
 * - `inlineToolbar` — calls `editor.tools.setInlineToolbar(value)` (arrays
 *   are compared by content, so a re-created literal is a no-op)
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
 * so `data` + `onSave` form a controlled component without manual `save()` calls.
 */
export interface UseBlokConfig extends Omit<BlokConfig, 'holder'> {
  /**
   * Called on every save, with the `deps` of the editor that saved. Turns saving
   * on by itself. When `onSave` is given too, `onSave` runs first.
   */
  onSaveWithKey?(saved: SavedWithKey): void;
  /** Editor content width mode. Synced reactively after mount via `editor.width.set()`. */
  width?: EditorWidth;
}

/**
 * Props for the BlokContent component.
 * Extends standard div HTML attributes so className, style, id, etc. pass through.
 */
export interface BlokContentProps extends React.HTMLAttributes<HTMLDivElement> {
  /** The Blok editor instance returned by useBlok. Pass null if editor is not ready yet. */
  editor: Blok | null;
}

/**
 * Props for the BlokTitle component.
 * Div attributes pass through. Children are not rendered: the div belongs to Blok.
 */
export type BlokTitleProps = {
  /** The Blok editor instance, or null while it is not ready. */
  editor: Blok | null;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>;

/**
 * Props for the Breadcrumbs component: the vanilla `Breadcrumbs` options
 * without `holder` (the component's div), plus div attributes.
 * Children are not rendered: the div belongs to Blok.
 */
export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'> & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>;
