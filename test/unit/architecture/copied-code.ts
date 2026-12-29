import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

export interface SourceFile {
  path: string;
  text: string;
}

/** Shorter bodies are alike by chance. */
const MIN_CODE_TOKENS = 35;
const MIN_DECLARATIONS = 5;

/** Ported or generated code keeps its own copies; stories and the playground are not shipped. */
const LEFT_OUT = /\.d\.ts$|\.stories\.ts$|generated|^src\/tools\/file\/(pptx|docx|xlsx)\/|^src\/(playground|stories)\/|^src\/styles\/block-preview/;

export const readSources = (): SourceFile[] =>
  execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8', maxBuffer: 100_000_000 })
    .split('\n')
    .filter((path) => /\.(ts|css)$/.test(path) && !LEFT_OUT.test(path))
    .map((path) => ({ path, text: readFileSync(path, 'utf8') }));

const tokensOf = (code: string): string[] => {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, code);
  const tokens: string[] = [];

  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
    tokens.push(scanner.getTokenText());
  }

  return tokens;
};

const namedFunction = (node: ts.Node, source: ts.SourceFile): { name: string; body: ts.Node } | null => {
  if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.body !== undefined) {
    return { name: node.name?.getText(source) ?? 'default', body: node.body };
  }
  if (ts.isVariableDeclaration(node) && node.initializer !== undefined
    && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
    return { name: node.name.getText(source), body: node.initializer.body };
  }

  return null;
};

type Found = { key: string; at: string };

const functionsIn = ({ path, text }: SourceFile): Found[] => {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found: Found[] = [];
  const visit = (node: ts.Node): void => {
    const named = namedFunction(node, source);
    const tokens = named === null ? [] : tokensOf(named.body.getText(source));

    if (named !== null && tokens.length >= MIN_CODE_TOKENS) {
      found.push({ key: tokens.join(' '), at: `${path}#${named.name}` });
    }
    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
};

const rulesIn = ({ path, text }: SourceFile): Found[] =>
  [...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)].flatMap(([, selector, body]) => {
    const declarations = body.split(';').map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => line.includes(':'));
    // A list of tokens is not a look.
    const isLook = declarations.length >= MIN_DECLARATIONS && !declarations.every((line) => line.startsWith('--'));

    return isLook ? [{ key: [...declarations].sort().join(';'), at: `${path}#${(selector.split(';').pop() ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)}` }] : [];
  });

/** Each entry: the places, in different files, that hold the same function body or the same style rule. */
export const copiesIn = (sources: SourceFile[]): string[] => {
  const places = new Map<string, string[]>();

  sources.flatMap((source) => (source.path.endsWith('.css') ? rulesIn(source) : functionsIn(source))).forEach(({ key, at }) => {
    const known = places.get(key);

    if (known === undefined) places.set(key, [at]);
    else known.push(at);
  });

  return [...places.values()]
    .filter((list) => new Set(list.map((at) => at.split('#')[0])).size > 1)
    .map((list) => [...new Set(list)].sort().join(' | '))
    .sort();
};
