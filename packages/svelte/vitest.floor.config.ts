import path from 'node:path';
import { createRequire } from 'node:module';
import { transformWithOxc } from 'vite';
import { defineConfig } from 'vitest/config';
import base from './vitest.config';

const floor = '/private/tmp/claude-501/s/796006839857/scratchpad/floor529/node_modules/svelte';
const compiler = createRequire(import.meta.url)(path.join(floor, 'compiler/index.js'));
const client = (base as any).test.projects[0];
const s = (p: string) => path.join(floor, 'src', p);

export default defineConfig({
  ...client,
  cacheDir: '/private/tmp/claude-501/s/796006839857/scratchpad/floor-cache',
  plugins: [{
    name: 'floor',
    enforce: 'pre',
    async transform(code: string, id: string) {
      if (id.endsWith('.svelte')) return compiler.compile(code, { filename: id, generate: 'client', dev: true, css: 'external' }).js;
      if (/\.svelte(\.test)?\.ts$/.test(id)) {
        const js = await transformWithOxc(code, id, { target: 'esnext' });
        return compiler.compileModule(js.code, { filename: id, generate: 'client', dev: true }).js;
      }
    },
  }],
  resolve: { ...client.resolve, conditions: ['browser'], alias: [
    { find: /^svelte$/, replacement: s('index-client.js') },
    { find: /^svelte\/attachments$/, replacement: s('attachments/index.js') },
    { find: /^svelte\/reactivity$/, replacement: s('reactivity/index-client.js') },
    { find: /^svelte\/internal\/client$/, replacement: s('internal/client/index.js') },
    { find: /^svelte\/internal\/disclose-version$/, replacement: s('internal/disclose-version.js') },
    { find: /^svelte\/internal\/flags\/legacy$/, replacement: s('internal/flags/legacy.js') },
    { find: /^svelte\/internal\/flags\/tracing$/, replacement: s('internal/flags/tracing.js') },
    { find: /^svelte\/internal\/flags\/async$/, replacement: s('internal/flags/async.js') },
    ...Object.entries(client.resolve.alias).map(([find, replacement]) => ({ find, replacement })),
  ] },
});
