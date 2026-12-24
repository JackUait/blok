import { Component, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DATA_ATTR, syncContentDirection } from '@bloklabs/core/adapters';
import type { BlockPortalEntry, BlockPortalRegistry } from './block-portal-registry';

/**
 * Core stamps the text direction before React draws, and skips what changes in
 * the host later. A toolbox title is no block and has no holder.
 */
const syncDirection = ({ hostEl, props }: BlockPortalEntry): void => {
  const holder = hostEl.closest<HTMLElement>(`[${DATA_ATTR.element}]`);
  const content = hostEl.closest<HTMLElement>(`[${DATA_ATTR.elementContent}]`);

  if (holder !== null && content !== null) {
    syncContentDirection(content, hostEl, holder, props.readOnly === true);
  }
};

interface BoundaryState {
  failed: boolean;
}

interface BoundaryProps {
  /** The registry replaces `props` on every change of the block. */
  entry: BlockPortalEntry;
  children: ReactNode;
}

/**
 * Wraps a single block's render so a throw inside it can't tear down the whole
 * editor's render tree (only the broken block goes blank). New props draw the
 * block again: an undo or a data fix may have removed the cause.
 */
class BlockErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  public state: BoundaryState = { failed: false };

  public static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  public componentDidCatch(): void {
    // Swallowed: one broken block must not unmount its siblings.
  }

  public componentDidMount(): void {
    syncDirection(this.props.entry);
  }

  public componentDidUpdate(previousProps: BoundaryProps, previousState: BoundaryState): void {
    const { failed } = this.state;
    const changed = previousProps.entry.props !== this.props.entry.props;

    // Runs for every block when any block changes, so only the changed one may read its text.
    if (changed || previousState.failed !== failed) {
      syncDirection(this.props.entry);
    }

    // `previousState`: without it the update that caused the failure would draw, and throw, once more.
    if (failed && previousState.failed && changed) {
      this.setState({ failed: false });
    }
  }

  public render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

export interface BlockPortalHostProps {
  registry: BlockPortalRegistry;
}

/**
 * The single shared render tree that portals each registered React block into
 * its Blok-owned host element. Mounted once per editor (by `BlokContent`), it
 * subscribes to the registry and emits one `createPortal` per entry — so all
 * blocks share one reconciler and the surrounding app's React context
 * (`createPortal` preserves the component tree's context, not the DOM target's).
 */
export function BlockPortalHost({ registry }: BlockPortalHostProps): ReactElement {
  const entries = useSyncExternalStore(registry.subscribe, registry.getSnapshot, registry.getSnapshot);

  return (
    <>
      {Array.from(entries.entries()).map(([id, entry]) => {
        const BlockComponent = entry.component;

        return createPortal(
          <BlockErrorBoundary entry={entry}>
            <BlockComponent {...entry.props} />
          </BlockErrorBoundary>,
          entry.hostEl,
          id
        );
      })}
    </>
  );
}
