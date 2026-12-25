<script lang="ts">
  // The other half of `published-types-check.ts`. A `.svelte` file, because the
  // root `tsc` reads that one too, and there a `.svelte` import has no type.
  import type { ComponentProps } from 'svelte';
  import type * as published from '@bloklabs/svelte';
  import type * as source from '../src/index.js';

  type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
  type Components = 'BlokContent' | 'BlokEditor' | 'BlokTitle' | 'BlokView' | 'Breadcrumbs';

  export const checks: {
    [K in Components]: Same<ComponentProps<(typeof published)[K]>, ComponentProps<(typeof source)[K]>>;
  } = {
    BlokContent: true,
    BlokEditor: true,
    BlokTitle: true,
    BlokView: true,
    Breadcrumbs: true,
  };
</script>
