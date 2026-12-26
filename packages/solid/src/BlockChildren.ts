import {
  applyChildDecoration,
  BlockChildrenMounted,
  mountChildBlocks,
  withSlotlessDescendants,
} from '@bloklabs/core/adapters';
import type { API, BlockAPI } from '@/types';
import type { BlockChildrenProps, ChildAttributes } from './block-types';
import type { ContainerWatcher } from './child-watch';
import { blockContext } from './contexts';
import { solid } from './solid-runtime';

/** The children, with the attributes the host's functions gave for each. */
interface Marks {
  children: BlockAPI[];
  holders: ChildAttributes[];
  contents: ChildAttributes[];
}

const isSameList = (one: BlockAPI[], other: BlockAPI[]): boolean =>
  one.length === other.length && one.every(({ id }, index) => id === other[index].id);

/** The place for the child blocks of a container. */
export const BlockChildren = (props: BlockChildrenProps): HTMLElement => {
  const scope = blockContext.use();

  if (scope === null) {
    throw new Error('[Blok] <BlockChildren> works only in a component of createSolidBlock.');
  }
  const { block, api, lastSlot, ledger, childWatch } = scope;
  // Never runs on a server, so there is no HTML to take over.
  const slot = document.createElement('div');
  const passes = solid.cell(0);
  const order: { observer: MutationObserver | null } = { observer: null };
  const next = { isQueued: false };

  slot.setAttribute('data-blok-nested-blocks', '');

  const watcher: ContainerWatcher = {
    id: block.id,
    // One pass for all changes of a tick: a pass goes over every child.
    onChange: () => {
      if (next.isQueued) {
        return;
      }
      next.isQueued = true;
      // Also leaves the effect of a host that adds a block: a read in there would run it again forever.
      queueMicrotask(() =>
        solid.later(() => {
          // Not before: the observer reports the same changes in between.
          next.isQueued = false;
          passes.set(passes.get() + 1);
        })
      );
    },
  };

  const place = (): BlockAPI[] => {
    const children = block.getChildren();
    // A slotless child's own children live in this slot too.
    const hosted = withSlotlessDescendants(children, (id) => api.blocks.getChildren(id));

    mountChildBlocks(slot, hosted, lastSlot.current);
    lastSlot.current = slot;
    // Our own moves are no news.
    order.observer?.takeRecords();
    childWatch.setHosted(
      watcher,
      hosted.map(({ id }) => id)
    );

    return children;
  };

  const readMarks = (): Marks => {
    passes.get();
    const children = solid.untrack(() => block.getChildren());
    const { childAttributes, childContentAttributes } = props;

    return {
      children,
      holders: children.map((child, index) => childAttributes?.(child, index) ?? {}),
      contents: children.map((child, index) => childContentAttributes?.(child, index) ?? {}),
    };
  };

  solid.effect(
    () => undefined,
    () => {
      const stop = childWatch.watch(api, watcher);
      // Undo of a new order moves the holders and sends no event.
      const observer = new MutationObserver(watcher.onChange);

      order.observer = observer;
      observer.observe(slot, { childList: true });

      return () => {
        stop();
        observer.disconnect();
      };
    }
  );

  solid.effect(readMarks, (marks) => {
    const children = place();

    // Solid 2 runs other effects between the read and this, and they may add a child.
    if (!isSameList(children, marks.children)) {
      watcher.onChange();

      return;
    }
    applyChildDecoration(ledger, children, {
      childAttributes: (_child, index) => marks.holders[index],
      childContentAttributes: (_child, index) => marks.contents[index],
    });
    // A unit test of a block may pass an `api` without events.
    (api.events as API['events'] | undefined)?.emit(BlockChildrenMounted, {
      blockId: block.id,
      childIds: children.map(({ id }) => id),
    });
  });

  return slot;
};
