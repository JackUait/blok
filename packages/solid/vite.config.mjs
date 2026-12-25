import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/** In the repo Solid 1 is installed as `solid-js-1`. An app has it as `solid-js`. */
const renameSolid1 = {
  name: 'blok-rename-solid1',
  enforce: 'pre',
  resolveId: (id) =>
    /^solid-js-1(\/|$)/.test(id) ? { id: id.replace('solid-js-1', 'solid-js'), external: true } : null,
};

/** The same source, built once per major: `--mode solid1` swaps the runtime file. */
export default defineConfig(({ mode }) => {
  const isSolid1 = mode === 'solid1';

  return {
    plugins: isSolid1 ? [renameSolid1] : [],
    build: {
      copyPublicDir: false,
      target: 'es2022',
      // The second build adds a file to the output of the first.
      emptyOutDir: !isSolid1,
      lib: {
        entry: path.resolve(dirname, 'src', 'index.ts'),
        formats: ['es'],
        fileName: () => (isSolid1 ? 'solid1.mjs' : 'index.mjs'),
      },
      rollupOptions: {
        // The core and the framework are peers, never bundled into the adapter.
        external: [/^solid-js(\/|$)/, /^@solidjs\/web(\/|$)/, /^@bloklabs\/core(\/|$)/],
      },
    },
    resolve: {
      alias: [
        ...(isSolid1
          ? [{ find: /^\.\/solid-runtime$/, replacement: path.resolve(dirname, 'src/solid-runtime.solid1.ts') }]
          : []),
        { find: /^@\/types(?=\/|$)/, replacement: path.resolve(dirname, '../../types') },
      ],
    },
  };
});
