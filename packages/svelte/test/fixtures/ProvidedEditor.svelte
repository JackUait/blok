<script lang="ts">
  import BlokEditor from '../../src/BlokEditor.svelte';
  import { provideBlok } from '../../src/provide-blok.js';
  import type { BlokEditorProps, UseBlokConfig } from '../../src/types.js';

  let { defaults, ...props }: BlokEditorProps & { defaults: Partial<UseBlokConfig> } = $props();

  provideBlok(() => defaults);
</script>

<BlokEditor {...props} />
