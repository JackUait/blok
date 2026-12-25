<script lang="ts">
  import { getContext } from 'svelte';
  import { useBlokInstance } from '../../src/blok-instance.js';

  const instance = useBlokInstance();
  const theme = getContext<string | undefined>('theme');
  const late = getContext<string | undefined>('late');
  const expose = (node: HTMLElement) => {
    Object.assign(node, { editor: instance.current });
  };
</script>

<span {@attach expose}>{theme} {late} {instance.current === null ? 'none' : 'ready'}</span>
