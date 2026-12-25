import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Packs @bloklabs/solid the way the release does and uses it from a small app
 * outside the repo, once per major of Solid: type check with `skipLibCheck: false`,
 * browser build, server build. The app holds the examples of the docs site and of
 * the README too, so an example that does not match the API fails here.
 */
const repoRoot = resolve(__dirname, '../../../');
const modules = join(repoRoot, 'node_modules');
const TIMEOUT = 180_000;

interface Major {
  name: string;
  /** What the app imports the adapter from. */
  entry: string;
  /** Where `render` and `renderToString` are, and the JSX types. */
  web: string;
  jsxTypes: string;
  plugin: string;
  /** Folders of the repo's node_modules, by the name they have in the app. */
  linked: Record<string, string>;
  copied: Record<string, string>;
  /** The README section with the switch between documents. */
  readmeSwitch: string;
}

const MAJORS: Major[] = [
  {
    name: 'Solid 2',
    entry: '@bloklabs/solid',
    web: '@solidjs/web',
    jsxTypes: '@solidjs/web',
    plugin: '@solidjs/vite-plugin',
    linked: { 'solid-js': 'solid-js', '@solidjs/web': '@solidjs/web' },
    copied: {},
    readmeSwitch: 'setDocs((all) =>',
  },
  {
    name: 'Solid 1',
    entry: '@bloklabs/solid/solid1',
    web: 'solid-js/web',
    jsxTypes: 'solid-js',
    plugin: 'vite-plugin-solid',
    linked: { csstype: 'csstype' },
    // Not a link: from the repo's folder Solid 1 finds Solid 2 as `solid-js`.
    copied: { 'solid-js': 'solid-js-1' },
    readmeSwitch: 'setDocs({ [docId]: doc })',
  },
];

interface CommandResult {
  ok: boolean;
  output: string;
}

const HIGHLIGHT_ICON = `export const HighlightIcon = (props: { active: boolean }) => <b>{props.active ? 'on' : 'off'}</b>;
`;

const appFiles = ({ entry, web, jsxTypes, plugin }: Major): Record<string, string> => ({
  'package.json': JSON.stringify({
    name: 'consumer',
    private: true,
    type: 'module',
    dependencies: { '@bloklabs/core': '*', '@bloklabs/solid': '*', 'solid-js': '*' },
  }),
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      strict: true,
      skipLibCheck: false,
      noEmit: true,
      jsx: 'preserve',
      jsxImportSource: jsxTypes,
      module: 'esnext',
      moduleResolution: 'bundler',
      target: 'es2022',
      lib: ['dom', 'dom.iterable', 'es2022'],
      types: [],
      verbatimModuleSyntax: true,
    },
    include: ['src'],
  }),
  'vite.config.js': `import solid from '${plugin}';

export default {
  plugins: [solid({ ssr: true })],
  // The core is a link here. An installed one is in node_modules, and Vite leaves that alone.
  ssr: { external: ['@bloklabs/core'] },
};
`,
  'index.html': '<div id="app"></div><script type="module" src="/src/main.tsx"></script>',
  'src/declarations.ts': `export * from '${entry}';\n`,
  'src/main.tsx': `import { render } from '${web}';
import { App } from './App';

const target = document.getElementById('app');

if (target) {
  render(() => <App />, target);
}
`,
  'src/server.tsx': `import { renderToString } from '${web}';
import { App } from './App';

console.log(renderToString(() => <App />));
`,
  'src/App.tsx': `import { createSignal } from 'solid-js';
import { BlokEditor, BlokProvider, BlokTitle, BlokView, Breadcrumbs, useBlokReady } from '${entry}';
import type { BlokEditorHandle } from '${entry}';
import type { OutputData } from '@bloklabs/core';
import { Header, Paragraph } from '@bloklabs/core/tools';
import { CalloutTool } from './docs/Authoring0';
import { StepsTool } from './docs/Authoring1';
import { Highlight, TextColor } from './docs/Authoring2';
import { Editor } from './docs/Snippet0';
import { Editor as SaveEditor } from './docs/Snippet1';
import { CalloutTool as ReadmeCallout } from './readme/callout';
import { Documents } from './readme/Documents';
import { Highlight as ReadmeHighlight } from './readme/highlight';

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

export const App = () => {
  const ready = useBlokReady();
  const [editor, setEditor] = createSignal<BlokEditorHandle>();
  const [doc, setDoc] = createSignal<OutputData>({ blocks: [{ type: 'paragraph', data: { text: 'Hello consumer' } }] });

  return (
    <BlokProvider defaults={{ theme: 'dark' }}>
      <p>{ready() ? 'ready' : 'loading'}</p>
      <BlokTitle editor={editor()?.instance() ?? null} />
      <Breadcrumbs trail={[{ pageId: 'home', title: 'Home' }]} />
      <BlokEditor
        ref={setEditor}
        data={doc()}
        onSave={setDoc}
        tools={tools}
        class="mine"
        onReady={(blok) => blok.caret.setToLastBlock('end')}
      />
      <BlokView data={doc()} />
      <Documents />
      <Editor />
      <SaveEditor />
    </BlokProvider>
  );
};
`,
  'src/Wrong.tsx': `import { BlokEditor } from '${entry}';

export const Wrong = () => (
  <>
    <BlokEditor theme="purple" />
    <BlokEditor onSave={(doc) => doc.nope} />
    <BlokEditor onReady={(editor) => editor.nope()} />
  </>
);
`,
  'src/docs/HighlightIcon.tsx': HIGHLIGHT_ICON,
  'src/readme/HighlightIcon.tsx': HIGHLIGHT_ICON,
});

/** The `code` strings under every `solid:` key of a docs file. */
const solidExamples = (path: string): string[] => {
  const source = ts.createSourceFile(path, readFileSync(join(repoRoot, path), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node, inSolid: boolean): void => {
    const name = ts.isPropertyAssignment(node) ? node.name.getText(source) : '';

    if (inSolid && name === 'code' && ts.isPropertyAssignment(node) && ts.isNoSubstitutionTemplateLiteral(node.initializer)) {
      found.push(node.initializer.text);
    }
    ts.forEachChild(node, (child) => visit(child, inSolid || name === 'solid'));
  };

  visit(source, false);

  return found;
};

/** An example shows its app's own icon and `tools` without an import. */
const withOwnImports = (code: string): string => [
  ...(code.includes('HighlightIcon') ? ["import { HighlightIcon } from './HighlightIcon';"] : []),
  ...(code.includes('same map as above') ? ["import { tools } from './Snippet0';"] : []),
  code,
].join('\n');

const docsFiles = (): Record<string, string> => Object.fromEntries([
  ...solidExamples('docs/src/components/api/HowToCustomToolContent.tsx').map((code, index) => [`src/docs/Authoring${index}.tsx`, code]),
  ...solidExamples('docs/src/components/common/framework-snippets.ts')
    // The rest are lines for a component of the reader's own.
    .filter((code) => code.startsWith('import '))
    .map((code, index) => [`src/docs/Snippet${index}.tsx`, code]),
].map(([file, code]) => [file, withOwnImports(code)]));

const readmeFiles = ({ readmeSwitch }: Major): Record<string, string> => {
  const readme = readFileSync(join(repoRoot, 'packages/solid/README.md'), 'utf8');
  const examples = Array.from(readme.matchAll(/```tsx\n([\s\S]*?)```/g), (match) => match[1]);
  const having = (text: string): string => examples.find((code) => code.includes(text)) ?? '';

  return {
    'src/readme/Documents.tsx': having(readmeSwitch),
    'src/readme/callout.tsx': having('createSolidBlock<'),
    'src/readme/highlight.tsx': withOwnImports(having('createSolidInlineTool({')),
  };
};

/** The docs show Solid 2. On Solid 1 only the entry has another name. */
const forEntry = (files: Record<string, string>, { entry }: Major): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([file, code]) => [file, code.replaceAll("'@bloklabs/solid'", `'${entry}'`)]));

describe.each(MAJORS)('@bloklabs/solid in an app on $name that installed it', (major) => {
  const app = mkdtempSync(join(realpathSync(tmpdir()), 'blok-solid-app-'));

  const run = (script: string, args: string[]): CommandResult => {
    try {
      return { ok: true, output: execFileSync(process.execPath, [script, ...args], { cwd: app, encoding: 'utf8', stdio: 'pipe' }) };
    } catch (error) {
      const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };

      return { ok: false, output: `${stdout}\n${stderr}` };
    }
  };
  const place = (name: string): string => {
    const target = join(app, 'node_modules', name);

    mkdirSync(dirname(target), { recursive: true });

    return target;
  };

  beforeAll(() => {
    const examples = forEntry({ ...docsFiles(), ...readmeFiles(major) }, major);

    for (const [file, content] of Object.entries({ ...appFiles(major), ...examples })) {
      mkdirSync(dirname(join(app, file)), { recursive: true });
      writeFileSync(join(app, file), content);
    }
    for (const [name, folder] of Object.entries(major.copied)) {
      cpSync(join(modules, folder), place(name), { recursive: true });
    }
    for (const [name, folder] of Object.entries({ ...major.linked, vite: 'vite', [major.plugin]: major.plugin })) {
      symlinkSync(join(modules, folder), place(name), 'dir');
    }
    symlinkSync(repoRoot, place('@bloklabs/core'), 'dir');

    const installed = place('@bloklabs/solid');

    execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', app], { cwd: join(repoRoot, 'packages/solid'), stdio: 'pipe' });
    mkdirSync(installed, { recursive: true });
    const tarball = readdirSync(app).find((file) => file.endsWith('.tgz')) ?? '';

    execFileSync('tar', ['-xzf', join(app, tarball), '-C', installed, '--strip-components=1'], { stdio: 'pipe' });
  }, TIMEOUT);

  afterAll(() => {
    rmSync(app, { recursive: true, force: true });
  });

  it('gets both builds, the types and the README, and no tests', () => {
    const installed = join(app, 'node_modules/@bloklabs/solid');

    expect(readdirSync(installed).sort()).toEqual(['README.md', 'dist', 'package.json', 'types']);
    expect(readdirSync(join(installed, 'dist')).sort()).toEqual(['index.mjs', 'solid1.mjs']);
  });

  it('finds every docs and README example', () => {
    const files = Object.entries({ ...docsFiles(), ...readmeFiles(major) });

    expect(files.filter(([, code]) => !code.includes('@bloklabs/solid'))).toEqual([]);
    expect(files.map(([file]) => file)).toEqual(expect.arrayContaining([
      'src/docs/Authoring2.tsx',
      'src/docs/Snippet1.tsx',
      'src/readme/Documents.tsx',
    ]));
  });

  it('type-checks: right code and the declarations pass, wrong props are errors', () => {
    const { output } = run(join(modules, 'typescript/bin/tsc'), ['-p', 'tsconfig.json', '--pretty', 'false']);
    const errors = output.split('\n')
      // Solid's own declarations are not ours to fix.
      .filter((line) => line.includes('error TS') && !/node_modules\/(solid-js|@solidjs|csstype|seroval)/.test(line));

    expect(errors.filter((line) => !line.startsWith('src/Wrong.tsx'))).toEqual([]);
    expect(errors).toHaveLength(3);
    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining('"purple"'),
      expect.stringContaining("Property 'nope' does not exist on type 'OutputData'"),
      expect.stringContaining("Property 'nope' does not exist on type 'Blok'"),
    ]));
  }, TIMEOUT);

  it('builds for the browser', () => {
    const { ok, output } = run(join(modules, 'vite/bin/vite.js'), ['build', '--outDir', 'browser', '--logLevel', 'warn']);

    expect(ok, output).toBe(true);
    expect(readdirSync(join(app, 'browser/assets')).some((file) => file.endsWith('.js'))).toBe(true);
  }, TIMEOUT);

  it('builds for a server, which renders the document and an empty editor', () => {
    const { ok, output } = run(join(modules, 'vite/bin/vite.js'), ['build', '--ssr', 'src/server.tsx', '--outDir', 'server', '--logLevel', 'warn']);

    expect(ok, output).toBe(true);

    const page = run(join(app, 'server/server.js'), []);

    expect(page.ok, page.output).toBe(true);
    expect(page.output).toContain('Hello consumer');
    // Solid 1 ends a class with a space.
    expect(page.output).toMatch(/<div[^>]*class="mine ?"[^>]*><\/div>/);
  }, TIMEOUT);
});
