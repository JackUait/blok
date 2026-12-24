import { DATA_ATTR, syncContentDirection } from '@bloklabs/core/adapters';
import type { Blok } from '@/types';
import type { BlockEntry } from './block-registry';
import { blockContext, editorContext } from './contexts';
import type { Accessor } from './runtime-contract';
import { solid } from './solid-runtime';

/** The component, or the view in its place while the block is read-only. */
const drawBlock = (entry: BlockEntry): unknown => {
  const { component, viewComponent } = entry;
  const showsView = solid.memo(() => viewComponent !== undefined && entry.props.readOnly === true);

  return solid.memo(() => {
    const isView = showsView();

    // Untracked: a read in the body of a component must not draw it from scratch.
    return solid.untrack(() =>
      isView ? solid.component(viewComponent, entry.viewProps) : solid.component(component, entry.props)
    );
  });
};

/**
 * Core stamps the text direction when it gets the element, and skips what
 * changes in our host later. So stamp it again when the text may be new.
 */
const followDirection = (entry: BlockEntry): void => {
  const { hostEl, scope } = entry;

  solid.effect(
    () => ({ data: entry.props.data, readOnly: entry.props.readOnly === true }),
    ({ readOnly }) => {
      const holder = hostEl.closest<HTMLElement>(`[${DATA_ATTR.element}]`);
      const content = hostEl.closest<HTMLElement>(`[${DATA_ATTR.elementContent}]`);

      if (scope !== null && holder !== null && content !== null) {
        syncContentDirection(content, hostEl, holder, readOnly);
      }
    }
  );
};

/** What one entry draws in its host, with the contexts of its editor. */
export const blockView =
  (entry: BlockEntry, editor: Accessor<Blok | null>): (() => unknown) =>
  () =>
    editorContext.provide(editor, () =>
      blockContext.provide(entry.scope, () => {
        const block = drawBlock(entry);

        followDirection(entry);

        // Made last, so its `ready` comes after `BlockChildren` placed the child blocks.
        const mounted = solid.component(() => {
          solid.ready(() => entry.signalMounted());

          return null;
        }, {});

        return [block, mounted];
      })
    );
