import { onMount } from 'svelte';
import { Blok as BlokRuntime } from '@bloklabs/core';

export interface UseBlokReadyOptions {
  /**
   * Look only at editors inside this element. While it gives null or undefined
   * the answer is "not ready". Leave it out to look at the whole page.
   */
  within?: () => Element | null | undefined;
  /**
   * `'ready'` (default): every editor has booted. `'rendered'`: its content is
   * in the page too, and each later render counts again.
   */
  settleOn?: 'ready' | 'rendered';
}

/**
 * Whether every Blok editor in a part of the page is ready. It starts false and
 * is read on mount. Call it during component init.
 */
export function useBlokReady(options: UseBlokReadyOptions = {}): { readonly current: boolean } {
  const answer = $state({ ready: false });

  onMount(() => {
    const read = (): void => {
      const scope = options.within?.() ?? null;

      // A scope that is not there yet must not turn into the whole page.
      answer.ready =
        (options.within === undefined || scope !== null) &&
        BlokRuntime.readyState({ within: scope, settleOn: options.settleOn }).ready;
    };
    const stop = BlokRuntime.subscribeReady(read);

    read();

    return stop;
  });

  return {
    get current(): boolean {
      return answer.ready;
    },
  };
}
