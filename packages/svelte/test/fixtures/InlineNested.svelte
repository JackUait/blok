<script lang="ts">
  import { useInlineTool } from '../../src/inline-tool.js';
  const tool = useInlineTool<{ color?: string }, { color: string }>();
</script>
<button class="nested" data-has-api={String(tool.api !== undefined)} data-has-mark={String(tool.mark !== null)} onclick={() => tool.mark?.apply({ color: 'red' })}>{tool.active}:{tool.config.color ?? ''}</button>
