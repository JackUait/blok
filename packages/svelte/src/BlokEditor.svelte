<script lang="ts">
  import { untrack } from 'svelte';
  import BlokContent from './BlokContent.svelte';
  import { getContentBaseline } from './content-baseline-map.js';
  import { USE_BLOK_CONFIG_KEYS } from './config-keys.js';
  import { toPlain } from './plain.svelte.js';
  import { useBlokDefaults } from './provide-blok.js';
  import { safeOff } from './safe-off.js';
  import type {
    Blok,
    BlokEditorProps,
    BlockRenderedPayload,
    BlocksRenderedPayload,
    LooseOutputData,
    OutputData,
    UseBlokConfig,
  } from './types.js';
  import { manageBlok } from './useBlok.svelte.js';

  let {
    // No fallback: a fallback value would be wrapped in a proxy.
    data = $bindable(),
    onReady,
    recreateKey,
    locale,
    onBlocksRendered,
    onBlockRendered,
    children: _children,
    ...rest
  }: BlokEditorProps & { children?: unknown } = $props();

  const defaults = useBlokDefaults();
  const configKeys = new Set<PropertyKey>(USE_BLOK_CONFIG_KEYS);
  // Not named `props`: `$props` would then mean a store.
  const given = (): Record<PropertyKey, unknown> => rest;

  // Reflect.ownKeys, because {@attach} props are symbols.
  const attributes = $derived(
    Object.fromEntries(
      Reflect.ownKeys(given())
        .filter((key) => !configKeys.has(key))
        .map((key) => [key, given()[key]])
    )
  );

  const overrides: { [K in keyof UseBlokConfig]?: () => UseBlokConfig[K] } = {
    data: () => data,
    i18n: () => (locale === undefined ? rest.i18n : { ...(rest.i18n ?? defaults.current.i18n), locale }),
    // The prop is called below, with the editor. Here it only hides a default one.
    onReady: () => (onReady === undefined ? undefined : () => undefined),
  };
  const config: UseBlokConfig = {};

  for (const key of USE_BLOK_CONFIG_KEYS) {
    Object.defineProperty(config, key, { enumerable: true, get: overrides[key] ?? (() => given()[key]) });
  }

  type Data = BlokEditorProps['data'];

  /** `data` now, at the last teardown, and as this component last wrote it. */
  const seen: { latest: Data; old: Data; own: Data; unmounting: boolean } = {
    latest: undefined,
    old: undefined,
    own: undefined,
    unmounting: false,
  };

  // Both must stay above `manageBlok`: effects run and clean up in creation order.
  $effect.pre(() => {
    seen.latest = data;
  });
  $effect.pre(() => () => {
    seen.unmounting = true;
  });

  const blok = manageBlok(
    () => config,
    () => recreateKey,
    {
      onSaved: (saved, stage) => {
        // An `outgoing` save is of a document that `data` already replaced.
        if (stage === 'live') {
          data = saved;
          // Read back: a deep `$state` holds a proxy of `saved`.
          seen.own = untrack(() => data);
        }
      },
      retire: () => {
        const old = data;
        const writeIfUnchanged = (saved: OutputData): void => {
          try {
            if (untrack(() => data) === old) {
              data = saved;
            }
          } catch {
            // With `bind:data={note.doc}` and `note = null` there is nothing to write to.
          }
        };

        seen.old = old;

        return (saved, stage) => {
          if (stage === 'late') {
            writeIfUnchanged(saved);
          } else if (seen.unmounting) {
            // A teardown reads old values, so it cannot see that the parent moved
            // on to another document. A microtask later it can.
            queueMicrotask(() => writeIfUnchanged(saved));
          } else {
            // Goes to the old `bind:` target, such as `docs[oldId]`.
            data = saved;
          }
        };
      },
      beforeRecreate: () => {
        // With one variable for every document, the write above landed on the new
        // document. Put it back.
        const { latest, old, own } = seen;

        if (latest !== old && latest !== own && data !== latest) {
          data = latest;
        }
        // Kept, it would hide a switch back to this very document.
        seen.own = undefined;
      },
    }
  );

  $effect(() => {
    const editor = blok.current;

    if (editor !== null) {
      untrack(() => onReady?.(editor));
    }
  });

  const hearsBlocks = $derived(onBlocksRendered !== undefined);
  const hearsBlock = $derived(onBlockRendered !== undefined);

  const listen = (editor: Blok, event: string, handler: (payload?: unknown) => void): (() => void) => {
    editor.on(event, handler);

    return () => safeOff(editor, event, handler);
  };

  $effect(() => {
    const editor = blok.current;

    if (editor !== null && hearsBlocks) {
      return listen(editor, 'blocks:rendered', (payload) => onBlocksRendered?.(payload as BlocksRenderedPayload));
    }
  });

  $effect(() => {
    const editor = blok.current;

    if (editor !== null && hearsBlock) {
      return listen(editor, 'block:rendered', (payload) => onBlockRendered?.(payload as BlockRenderedPayload));
    }
  });

  /** The editor, or null before it is ready. */
  export function instance(): Blok | null {
    return blok.current;
  }

  /** Focus the editor. False before it is ready, or when nothing took the focus. */
  export function focus(atEnd?: boolean): boolean {
    return blok.current?.focus(atEnd) ?? false;
  }

  /** The document, or null before the editor is ready. */
  export async function save(): Promise<OutputData | null> {
    return (await blok.current?.save()) ?? null;
  }

  /** Draw another document. Setting `data` back to an earlier one still works after it. */
  export async function render(next: OutputData | LooseOutputData): Promise<void> {
    const editor = blok.current;

    if (editor === null) {
      return;
    }
    const plain = toPlain(next);

    await editor.render(plain);
    getContentBaseline(editor)?.markRendered(plain);
  }

  /** Remove every block. */
  export async function clear(): Promise<void> {
    const editor = blok.current;

    if (editor === null) {
      return;
    }
    await editor.clear();
    getContentBaseline(editor)?.markRendered({ blocks: [] });
  }

  /** Set read-only mode, or switch it. Gives the new state; false before the editor is ready. */
  export async function setReadOnly(state?: boolean): Promise<boolean> {
    const editor = blok.current;

    return editor === null ? false : editor.readOnly.set(state ?? !editor.readOnly.isEnabled);
  }

  /** Ask before the app leaves the page. True before the editor is ready. */
  export async function confirmLeave(): Promise<boolean> {
    return (await blok.current?.confirmLeave()) ?? true;
  }
</script>

<BlokContent editor={blok.current} {...attributes} />
