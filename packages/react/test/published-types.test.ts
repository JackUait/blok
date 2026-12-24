import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

describe('published React types', () => {
  it('compile for a consumer with skipLibCheck off', { timeout: 100000 }, () => {
    const entry = path.join(root, 'packages/react/types/index.d.ts');
    const program = ts.createProgram([entry], {
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      types: [],
      typeRoots: [path.join(root, 'node_modules/@types')],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      paths: {
        '@bloklabs/core': [path.join(root, 'types/index.d.ts')],
        '@bloklabs/core/markdown': [path.join(root, 'types/markdown.d.ts')],
        '@bloklabs/core/view': [path.join(root, 'types/view.d.ts')],
        '@bloklabs/core/locales': [path.join(root, 'types/locales.d.ts')],
      },
    });
    const diagnostics = program.getSemanticDiagnostics(program.getSourceFile(entry));

    expect(diagnostics.map((item) => `TS${item.code}: ${ts.flattenDiagnosticMessageText(item.messageText, ' ')}`)).toEqual([]);
  });
});
