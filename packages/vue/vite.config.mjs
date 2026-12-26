import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    copyPublicDir: false,
    target: 'es2017',
    lib: {
      entry: {
        index: path.resolve(dirname, 'src', 'index.ts'),
        view: path.resolve(dirname, 'src', 'view.ts'),
      },
      formats: ['es', 'cjs'],
    },
    rollupOptions: {
      // The core and the framework are peers — never bundled into the adapter.
      external: ['vue', '@bloklabs/core', '@bloklabs/core/adapters', '@bloklabs/core/locales', '@bloklabs/core/view'],
      output: [
        { format: 'es', entryFileNames: '[name].mjs' },
        { format: 'cjs', entryFileNames: '[name].cjs' },
      ],
    },
  },
  resolve: {
    // Type-resolution only: rollup `external` wins for emitted specifiers.
    alias: {
      '@/types': path.resolve(dirname, '../../types'),
      '@bloklabs/core/adapters': path.resolve(dirname, '../../src/adapters.ts'),
      '@bloklabs/core/locales': path.resolve(dirname, '../../src/locales.ts'),
      '@bloklabs/core/view': path.resolve(dirname, '../../src/view/index.ts'),
      '@bloklabs/core': path.resolve(dirname, '../../src/blok.ts'),
    },
  },
});
