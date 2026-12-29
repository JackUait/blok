import type { DeckView, SlideView } from './pptx/viewer';
import type { ZipParts } from './zip-parts';

/**
 * Dynamic-import the in-house docx renderer (code-split out of the main bundle).
 * Rendering resolves with a function that frees the images' blob URLs.
 */
export async function loadDocxRenderer(): Promise<
  (data: ArrayBuffer, bodyContainer: HTMLElement) => Promise<() => void>
> {
  const mod = await import('./docx');

  return (data, bodyContainer) => mod.renderDocxInto(data, bodyContainer);
}

/**
 * Opens an .xlsx package with the zip reader (code-split out of the main bundle).
 * We parse .xlsx as a raw OOXML zip rather than via a spreadsheet library: ExcelJS's
 * reader breaks when re-bundled by Vite (its worksheet reader throws on
 * `_processWorksheetEntry` once polyfills are double-bundled), and SheetJS dropped
 * the npm registry.
 */
export async function openZipParts(buf: ArrayBuffer): Promise<ZipParts> {
  // Never a static import: the docx chunk uses it too. An app that imports only
  // Paragraph would then load the File tool's chunk (bundle-outputs.test.ts).
  return (await import('./zip-parts')).ZipParts.open(buf);
}

/** Dynamic-import the in-house pptx viewer (code-split out of the main bundle). */
export async function loadPptxRenderer(): Promise<{
  open: (buf: ArrayBuffer, container: HTMLElement, isCancelled?: () => boolean) => Promise<DeckView>;
}> {
  const mod = await import('./pptx/viewer');

  return { open: mod.openDeck };
}

/** Dynamic-import the pptx viewer's first-slide renderer, for a card thumbnail. */
export async function loadPptxFirstSlide(): Promise<
  (buf: ArrayBuffer, isCancelled?: () => boolean) => Promise<SlideView | null>
> {
  return (await import('./pptx/viewer')).openFirstSlide;
}
