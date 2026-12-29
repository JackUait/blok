import { build } from 'vite';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dirname, '..');
const defaultOutDir = path.resolve(root, 'packages/server/dotnet/Blok.Server/Generated');
// Committed: go:embed cannot read a gitignored file or one outside the module.
const defaultGoDir = path.resolve(root, 'packages/server/go/internal/jsruntime');

// The editor keeps two equal tables so that neither loads up front
// (scripts/generate-html-entities.mjs). An engine loads all at once: one is enough.
const oneEntityTable = {
  name: 'one-entity-table',
  enforce: 'pre',
  load(id) {
    return id === path.resolve(root, 'src/markdown/engine/entities.ts')
      ? "export { NAMED_ENTITIES as PACKED_ENTITIES } from '../../html/entities';"
      : null;
  },
  transform(code, id) {
    // Rolldown copies a plain string to its use and leaves the first one too. It does not copy a call.
    return id === path.resolve(root, 'src/html/entities.ts')
      ? { code: code.replace(/= (".*");/g, '= String($1);'), map: null }
      : null;
  },
};

/**
 * Build the JavaScript resource embedded by Blok.Server.
 *
 * @param {string} [outDir] output directory
 * @returns {Promise<string>} absolute path to the generated bundle
 */
export async function buildServerRuntime(outDir = defaultOutDir) {
  const { version } = JSON.parse(await readFile(path.resolve(root, 'package.json'), 'utf8'));
  const outputDirectory = path.resolve(outDir);
  const outputPath = path.join(outputDirectory, 'blok-server-runtime.js');

  await mkdir(path.dirname(outputDirectory), { recursive: true });
  const stagingDirectory = await mkdtemp(
    path.join(path.dirname(outputDirectory), '.blok-server-runtime-')
  );

  try {
    await build({
      configFile: false,
      plugins: [oneEntityTable],
      build: {
        copyPublicDir: false,
        emptyOutDir: true,
        outDir: stagingDirectory,
        target: 'es2020',
        minify: 'esbuild',
        lib: {
          entry: path.resolve(root, 'src/view/server-runtime.ts'),
          name: 'BlokServerRuntimeBundle',
          formats: ['iife'],
          fileName: () => 'blok-server-runtime.js',
        },
      },
      resolve: {
        conditions: ['worker'],
      },
      define: {
        'NODE_ENV': JSON.stringify('production'),
        'process.env.NODE_ENV': JSON.stringify('production'),
        // Same define the editor bundle uses. Without it `getBlokVersion()`
        // falls back to 'dev' and a document written on the server is stamped
        // with a version the editor never writes.
        'VERSION': JSON.stringify(version),
      },
    });

    await mkdir(outputDirectory, { recursive: true });
    await rename(path.join(stagingDirectory, 'blok-server-runtime.js'), outputPath);

    return outputPath;
  } finally {
    await rm(stagingDirectory, { recursive: true, force: true });
  }
}

/**
 * Build the bundle once and write it for both servers.
 *
 * @param {{ csharpDir?: string, goDir?: string }} [dirs] output directories
 * @returns {Promise<string[]>} the C# path, then the Go path
 */
export async function writeServerRuntimes({ csharpDir = defaultOutDir, goDir = defaultGoDir } = {}) {
  const csharpPath = await buildServerRuntime(csharpDir);
  const goPath = path.join(path.resolve(goDir), 'blok-server-runtime.js');
  // Per process: the two framework builds of Blok.Server run this at once.
  const partialPath = `${goPath}.${process.pid}-${randomUUID()}.partial`;

  await mkdir(path.dirname(goPath), { recursive: true });
  await copyFile(csharpPath, partialPath);
  await rename(partialPath, goPath);

  return [csharpPath, goPath];
}

const isMain = process.argv[1] !== undefined
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  await writeServerRuntimes();
}
