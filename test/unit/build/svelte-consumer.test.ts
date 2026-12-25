import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Packs @bloklabs/svelte the way the release does and uses it from a small app
 * outside the repo: type check with `skipLibCheck: false`, browser build, server
 * build. The app holds the examples of the docs site and of the README too, so
 * an example that does not match the API fails here.
 */
const repoRoot = resolve(__dirname, '../../../');
const modules = join(repoRoot, 'node_modules');
const TIMEOUT = 180_000;

interface Finding {
  file: string;
  message: string;
}

interface CommandResult {
  ok: boolean;
  output: string;
}

const HIGHLIGHT_ICON = `<script lang="ts">
  import type { SvelteInlineToolRenderProps } from '@bloklabs/svelte';

  let { active }: SvelteInlineToolRenderProps = $props();
</script>

<b>{active ? 'on' : 'off'}</b>
`;

const APP: Record<string, string> = {
  'package.json': JSON.stringify({
    name: 'consumer',
    private: true,
    type: 'module',
    dependencies: { '@bloklabs/core': '*', '@bloklabs/svelte': '*', svelte: '*' },
  }),
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      strict: true,
      skipLibCheck: false,
      noEmit: true,
      allowJs: true,
      module: 'esnext',
      moduleResolution: 'bundler',
      target: 'es2022',
      lib: ['dom', 'dom.iterable', 'es2022'],
      types: ['svelte'],
      verbatimModuleSyntax: true,
    },
    include: ['src'],
  }),
  'tsconfig.declarations.json': JSON.stringify({ extends: './tsconfig.json', include: ['src/declarations.ts'] }),
  'vite.config.js': `import { svelte } from '@sveltejs/vite-plugin-svelte';

export default {
  plugins: [svelte({ configFile: false })],
  // The core is a link here. An installed one is in node_modules, and Vite leaves that alone.
  ssr: { external: ['@bloklabs/core'] },
};
`,
  'index.html': '<div id="app"></div><script type="module" src="/src/main.ts"></script>',
  'src/declarations.ts': "export * from '@bloklabs/svelte';\n",
  'src/main.ts': `import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('app');

if (target) {
  mount(App, { target });
}
`,
  'src/server.ts': `import { render } from 'svelte/server';
import App from './App.svelte';

console.log(render(App).body);
`,
  'src/App.svelte': `<script lang="ts">
  import { BlokEditor, BlokTitle, BlokView, provideBlok, useBlokReady } from '@bloklabs/svelte';
  import type { OutputData } from '@bloklabs/core';
  import { Header, Paragraph } from '@bloklabs/core/tools';
  import { CalloutTool } from './docs/callout-tool';
  import { Highlight, TextColor } from './docs/inline-tools';
  import { StepsTool } from './docs/steps-tool';
  import { CalloutTool as ReadmeCallout } from './readme/callout.js';
  import { Highlight as ReadmeHighlight } from './readme/highlight.js';
  import Usage from './readme/Usage.svelte';

  provideBlok(() => ({ theme: 'dark' }));
  const ready = useBlokReady();
  let ed = $state<BlokEditor>();
  let doc = $state.raw<OutputData>({ blocks: [{ type: 'paragraph', data: { text: 'Hello consumer' } }] });
  const tools = {
    paragraph: Paragraph,
    header: { class: Header, placeholder: 'Enter a heading' },
    callout: { class: CalloutTool, config: { accent: 'teal' } },
    steps: StepsTool,
    highlight: Highlight,
    textColor: TextColor,
    readmeCallout: ReadmeCallout,
    readmeHighlight: ReadmeHighlight,
  };
</script>

<p>{ready.current ? 'ready' : 'loading'}</p>
<BlokTitle editor={ed?.instance() ?? null} />
<BlokEditor
  bind:this={ed}
  bind:data={doc}
  {tools}
  class="mine"
  onReady={(editor) => editor.caret.setToLastBlock('end')}
/>
<BlokView data={doc} />
<Usage />
`,
  'src/Wrong.svelte': `<script lang="ts">
  import { BlokEditor } from '@bloklabs/svelte';

  let theme = $state<'dark'>('dark');
</script>

<BlokEditor theme="purple" />
<BlokEditor bind:theme />
<BlokEditor onReady={(editor) => editor.nope()} />
`,
  'src/docs/HighlightIcon.svelte': HIGHLIGHT_ICON,
  'src/readme/HighlightIcon.svelte': HIGHLIGHT_ICON,
};

/** The `code` strings under every `svelte:` key of a docs file. */
const svelteExamples = (path: string): string[] => {
  const source = ts.createSourceFile(path, readFileSync(join(repoRoot, path), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node, inSvelte: boolean): void => {
    const name = ts.isPropertyAssignment(node) ? node.name.getText(source) : '';

    if (inSvelte && name === 'code' && ts.isPropertyAssignment(node) && ts.isNoSubstitutionTemplateLiteral(node.initializer)) {
      found.push(node.initializer.text);
    }
    ts.forEachChild(node, (child) => visit(child, inSvelte || name === 'svelte'));
  };

  visit(source, false);

  return found;
};

/** An example names its file in the first line. */
const fileNameOf = (code: string): string | undefined =>
  /^(?:<!--|\/\/) ([\w-]+\.(?:svelte|ts))(?: -->)?\n/.exec(code)?.[1];

const docsFiles = (): Record<string, string> => {
  const files: Record<string, string> = {};

  for (const code of svelteExamples('docs/src/components/api/HowToCustomToolContent.tsx')) {
    files[`src/docs/${fileNameOf(code) ?? 'unnamed.ts'}`] = code;
  }
  svelteExamples('docs/src/components/common/framework-snippets.ts')
    // The save example goes on from the one before it, so it is no file of its own.
    .filter((code) => code.startsWith('<script') && !code.includes('same map as above'))
    .forEach((code, index) => {
      files[`src/docs/Snippet${index}.svelte`] = code;
    });

  return files;
};

const readmeFiles = (): Record<string, string> => {
  const readme = readFileSync(join(repoRoot, 'packages/svelte/README.md'), 'utf8');
  const examples = Array.from(readme.matchAll(/```(?:svelte|js)\n([\s\S]*?)```/g), (match) => match[1]);
  const having = (text: string): string => examples.find((code) => code.includes(text)) ?? '';

  return {
    'src/readme/Usage.svelte': having('let doc = $state.raw'),
    'src/readme/Callout.svelte': having('<!-- Callout.svelte -->'),
    'src/readme/callout.js': having('createSvelteBlock({'),
    'src/readme/highlight.js': having('createSvelteInlineTool({'),
  };
};

describe('@bloklabs/svelte in an app that installed it', () => {
  const app = mkdtempSync(join(realpathSync(tmpdir()), 'blok-svelte-app-'));

  const run = (script: string, args: string[]): CommandResult => {
    try {
      return { ok: true, output: execFileSync(process.execPath, [script, ...args], { cwd: app, encoding: 'utf8', stdio: 'pipe' }) };
    } catch (error) {
      const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };

      return { ok: false, output: `${stdout}\n${stderr}` };
    }
  };
  const link = (name: string, target: string): void => {
    mkdirSync(dirname(join(app, 'node_modules', name)), { recursive: true });
    symlinkSync(target, join(app, 'node_modules', name), 'dir');
  };

  beforeAll(() => {
    for (const [file, content] of Object.entries({ ...APP, ...docsFiles(), ...readmeFiles() })) {
      mkdirSync(dirname(join(app, file)), { recursive: true });
      writeFileSync(join(app, file), content);
    }
    for (const name of ['svelte', 'vite', '@sveltejs/vite-plugin-svelte']) {
      link(name, join(modules, name));
    }
    link('@bloklabs/core', repoRoot);

    const installed = join(app, 'node_modules/@bloklabs/svelte');

    execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', app], { cwd: join(repoRoot, 'packages/svelte'), stdio: 'pipe' });
    mkdirSync(installed, { recursive: true });
    const tarball = readdirSync(app).find((file) => file.endsWith('.tgz')) ?? '';

    execFileSync('tar', ['-xzf', join(app, tarball), '-C', installed, '--strip-components=1'], { stdio: 'pipe' });
  }, TIMEOUT);

  afterAll(() => {
    rmSync(app, { recursive: true, force: true });
  });

  it('gets the components, the types and the README, and no tests', () => {
    const installed = join(app, 'node_modules/@bloklabs/svelte');

    expect(readdirSync(installed).sort()).toEqual(['README.md', 'dist', 'package.json', 'types']);
    expect(readdirSync(join(installed, 'dist'))).toEqual(expect.arrayContaining(['index.js', 'BlokEditor.svelte']));
  });

  it('finds every docs and README example', () => {
    const files = Object.entries({ ...docsFiles(), ...readmeFiles() });

    expect(files.filter(([, code]) => code === '')).toEqual([]);
    expect(files.map(([file]) => file)).toEqual(expect.arrayContaining([
      'src/docs/Callout.svelte',
      'src/docs/ColorMenu.svelte',
      'src/docs/Snippet2.svelte',
      'src/docs/Steps.svelte',
      'src/docs/callout-tool.ts',
      'src/docs/inline-tools.ts',
      'src/docs/steps-tool.ts',
    ]));
    expect(files.map(([file]) => file)).not.toContain('src/docs/unnamed.ts');
  });

  it('has declarations without errors under skipLibCheck: false', () => {
    const { output } = run(join(modules, 'typescript/bin/tsc'), ['-p', 'tsconfig.declarations.json', '--pretty', 'false']);
    const errors = output.split('\n')
      // Svelte's own declarations are not ours to fix.
      .filter((line) => line.includes('error TS') && !/node_modules\/svelte\//.test(line));

    expect(errors).toEqual([]);
  }, TIMEOUT);

  it('type-checks: right code passes, wrong props are errors', () => {
    const { output } = run(join(modules, 'svelte-check/bin/svelte-check'), [
      '--workspace', app, '--tsconfig', join(app, 'tsconfig.json'), '--output', 'machine-verbose', '--threshold', 'error',
    ]);
    const findings: Finding[] = output.split('\n')
      .map((line) => line.slice(line.indexOf(' ') + 1))
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line) as { type: string; filename: string; message: string })
      .filter(({ type }) => type === 'ERROR')
      .map(({ filename, message }) => ({ file: filename, message }));

    // Proves that the check ran to its end.
    expect(output).toContain('COMPLETED');
    expect(findings.filter(({ file }) => file !== 'src/Wrong.svelte')).toEqual([]);
    expect(findings).toHaveLength(3);
    expect(findings.map(({ message }) => message)).toEqual(expect.arrayContaining([
      expect.stringContaining('"purple"'),
      expect.stringContaining("Cannot use 'bind:' with this property"),
      expect.stringContaining("Property 'nope' does not exist"),
    ]));
  }, TIMEOUT);

  it('builds for the browser', () => {
    const { ok, output } = run(join(modules, 'vite/bin/vite.js'), ['build', '--outDir', 'browser', '--logLevel', 'warn']);

    expect(ok, output).toBe(true);
    expect(readdirSync(join(app, 'browser/assets')).some((file) => file.endsWith('.js'))).toBe(true);
  }, TIMEOUT);

  it('builds for a server, which renders the document and an empty editor', () => {
    const { ok, output } = run(join(modules, 'vite/bin/vite.js'), ['build', '--ssr', 'src/server.ts', '--outDir', 'server', '--logLevel', 'warn']);

    expect(ok, output).toBe(true);

    const page = run(join(app, 'server/server.js'), []);

    expect(page.ok, page.output).toBe(true);
    expect(page.output).toContain('Hello consumer');
    expect(page.output).toMatch(/<div class="mine"[^>]*><\/div>/);
  }, TIMEOUT);
});
