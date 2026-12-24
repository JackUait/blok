import { useEffect, useRef, forwardRef } from 'react';
import { setContainer } from './container-map';
import { getHolder } from './holder-map';
import { getRegistry } from './registry-map';
import { BlockPortalHost } from './BlockPortalHost';
import { BlokInstanceContext } from './blok-instance-context';
import { useMergedRef } from './use-merged-ref';
import type { Blok } from '@/types';
import type { BlokContentProps } from './types';

/** Editors whose hash scroll is done: showing one again must not move the page. */
const scrolled = new WeakSet<WeakKey>();

/**
 * Re-drive the boot-time URL-hash scroll now that the editor's holder is in the
 * document. Reads the current hash, decodes it (falling back to the raw value on
 * a malformed percent-sequence, which simply matches no block), and asks the
 * editor to scroll — a one-shot drain of the navigation the constructor deferred
 * because the holder was detached. No-op when the URL carries no hash.
 * @param editor - the ready Blok instance whose holder just connected
 */
function drainDeferredHashScroll(editor: Blok): void {
  if (typeof window === 'undefined' || scrolled.has(editor)) {
    return;
  }
  scrolled.add(editor);

  const raw = window.location.hash.slice(1);

  if (raw === '') {
    return;
  }

  editor.blocks.scrollToBlock?.(safeDecodeHashFragment(raw));
}

/**
 * Decodes a URL hash fragment, falling back to the raw value on a malformed
 * percent-sequence (e.g. `%ZZ`) — which simply matches no block downstream.
 * @param raw - hash fragment without the leading `#`
 */
function safeDecodeHashFragment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Component that provides the DOM mount point for a Blok editor.
 * Renders a <div> and adopts the editor's detached holder DOM into it.
 * When editor is null, renders an empty div (for layout stability).
 * Passes through all standard HTML div attributes (className, style, etc.).
 */
export const BlokContent = forwardRef<HTMLDivElement, BlokContentProps>(
  function BlokContent({ editor, ...divProps }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);

    const setRefs = useMergedRef(containerRef, ref);

    useEffect(() => {
      const container = containerRef.current;

      if (editor === null || container === null) {
        return;
      }

      const holder = getHolder(editor);

      if (holder === undefined) {
        return;
      }

      container.appendChild(holder);
      setContainer(editor, container);

      // The editor rendered its seeded content into this holder while it was
      // still detached from the document, so the boot-time URL-hash scroll —
      // which queries the LIVE document — found nothing and deferred. Now that
      // the holder is connected, drain that deferred navigation once via the
      // public scroll API (a no-op when there's no matching hash/block), so
      // consumers don't have to hand-roll a DOM-polling hook.
      drainDeferredHashScroll(editor);

      return (): void => {
        // Another BlokContent may have taken the holder already.
        if (holder.parentElement === container) {
          holder.remove();
        }
      };
    }, [editor]);

    // The portal host renders the editor's `createReactBlock` tools INSIDE this
    // component tree (via createPortal into each Blok-owned host element), so
    // app-level React context flows into block tools with no bridge. It emits
    // no DOM at this position, leaving the imperatively-adopted holder alone.
    //
    // The instance provider rides along for the same reason: this is the one
    // place that holds BOTH the live editor and the portal host, so publishing
    // it here is what lets a block component call `useBlocks(useBlokInstance())`
    // without the host prop-drilling the instance into every block.
    const registry = editor === null ? undefined : getRegistry(editor);

    return (
      <div ref={setRefs} {...divProps}>
        {registry === undefined ? null : (
          <BlokInstanceContext.Provider value={editor}>
            <BlockPortalHost registry={registry} />
          </BlokInstanceContext.Provider>
        )}
      </div>
    );
  }
);
