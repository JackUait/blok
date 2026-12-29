/**
 * Put the icons dist/blok.mjs needs at load in one chunk, and the icons
 * dist/tools.mjs adds to that in two more: those that code outside both entries
 * draws too, and the rest. The bundler places every other icon next to the code
 * that draws it. A page that loads dist without a bundler then downloads three
 * icon files at its start, not one per icon, and a lazy UI that draws one icon
 * never downloads the big file of all the tools' icons.
 *
 * The few icons the paragraph tool draws sit with tw.ts, which the editor's
 * start always loads. A consumer's esbuild keeps every icon that any import()
 * draws from a file the consumer uses too, so an app with only the paragraph
 * would grow with each UI loaded on demand (bundle-outputs.test.ts).
 *
 * Rolldown keeps a module whole in one chunk, so the build splits the icons
 * file into one virtual module per export. The source stays one file because
 * its tests, its README and scripts/generate-icons-dts.mjs read it as written.
 * Any statement other than a single `const` throws, so a new shape cannot be
 * split wrong in silence. An export that is a second name for another export
 * (`export const IconRowGrip20 = IconMenu20`) imports that export's module.
 * An icon drawn with shared parts and builders such as chevron() ships as the
 * finished string: the build runs the file once and writes each string export
 * as a literal. A `${chevron(...)}` or `${PART}` left in dist makes a consumer's
 * esbuild keep that icon even when nothing uses it, as the template could run
 * code (bundle-outputs.test.ts). A function export gets a copy of the helpers
 * it reaches instead.
 *
 * It also makes an entry of each src/tools/<tool>/editor-shared.ts, see there.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { parseAst } from 'vite';

const PREFIX = '\0blok-icon:';

export default function splitIconsPlugin(iconsFile, coreEntry) {
  const target = path.resolve(iconsFile);
  const entry = path.resolve(coreEntry);
  const srcDir = path.dirname(entry) + path.sep;
  const toolsEntry = path.join(srcDir, 'tools', 'index.ts');
  const paragraph = path.join(srcDir, 'tools', 'paragraph', 'index.ts');
  // It must import nothing, as a group also takes in what its modules import.
  const paragraphIconsHost = path.join(srcDir, 'components', 'utils', 'tw.ts');
  // name -> TS source of that one export, with the local helpers it reaches
  let modules = new Map();
  // icon name -> the icon it is a second name for
  let sameAs = new Map();
  // module id -> icon names its source mentions
  const mentions = new Map();
  let coreIcons = null;
  let toolIconGroups = null;
  let paragraphIcons = null;

  const evaluate = (code) => {
    const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };

    vm.runInNewContext(js, { module, exports: module.exports });

    return module.exports;
  };

  const split = (code) => {
    const program = parseAst(code, { lang: 'ts' });
    const values = evaluate(code);
    const helpers = new Map();
    const exports = new Map();
    // export name -> the export it is a second name for
    const aliases = new Map();

    for (const node of program.body) {
      const text = code.slice(node.start, node.end);
      const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;

      if (declaration?.type !== 'VariableDeclaration' || declaration.declarations.length !== 1) {
        throw new Error(`blok:split-icons: unexpected statement in ${target}: ${text.slice(0, 80)}`);
      }

      const { id, init } = declaration.declarations[0];

      (node === declaration ? helpers : exports).set(id.name, text);

      if (node !== declaration && init?.type === 'Identifier') {
        aliases.set(id.name, init.name);
      }
    }

    const names = (text) => [...helpers.keys()].filter((helper) => new RegExp(`\\b${helper}\\b`).test(text));
    // Source order, so a helper comes after the helpers it calls.
    const reached = (text) => {
      const found = new Set();
      const stack = names(text);

      while (stack.length > 0) {
        const helper = stack.pop();

        if (!found.has(helper)) {
          found.add(helper);
          stack.push(...names(helpers.get(helper)));
        }
      }

      return [...helpers].filter(([helper]) => found.has(helper)).map(([, helperText]) => helperText);
    };

    sameAs = new Map([...aliases].filter(([, name]) => exports.has(name)));
    modules = new Map([...exports].map(([name, text]) => {
      // An alias names another export, which lives in its own module.
      const target = exports.has(aliases.get(name)) ? [`import { ${aliases.get(name)} } from ${JSON.stringify(PREFIX + aliases.get(name))};`] : [];

      if (target.length > 0) {
        return [name, [...target, text].join('\n')];
      }
      if (typeof values[name] === 'string') {
        return [name, `export const ${name} = ${JSON.stringify(values[name])};`];
      }

      return [name, [...reached(text), text].join('\n')];
    }));

    return [...modules.keys()].map((name) => `export { ${name} } from ${JSON.stringify(PREFIX + name)};`).join('\n');
  };

  // Code loaded on demand that shares modules with its tool imports the tool's chunk, unless they are an entry too.
  const sharedWithEditors = () => {
    const tools = path.dirname(toolsEntry);

    return fs.existsSync(tools)
      ? fs.readdirSync(tools).map((dir) => path.join(tools, dir, 'editor-shared.ts')).filter((file) => fs.existsSync(file))
      : [];
  };

  // The modules these entries reach through static imports, and with `lazy` through import() too, without the icons file.
  const reachedFrom = (ctx, entries, lazy = false) => {
    const seen = new Set();
    const stack = [...entries];

    while (stack.length > 0) {
      const id = stack.pop();

      if (seen.has(id) || id === target) {
        continue;
      }
      seen.add(id);
      const info = ctx.getModuleInfo(id);

      stack.push(...(info?.importedIds ?? []), ...(lazy ? info?.dynamicallyImportedIds ?? [] : []));
    }

    return seen;
  };

  // Icons these modules name. Source words can over-count (a use the minifier drops), never under-count.
  // A second name needs its icon too, or a lazy file that uses the name imports the file of the icon.
  const iconsNamedBy = (ids) => new Set([...ids].flatMap((id) => [...(mentions.get(id) ?? [])])
    .flatMap((name) => (sameAs.has(name) ? [name, sameAs.get(name)] : [name])));

  // The file of each icon the start draws: shared when code outside the start draws it too.
  const groupsOfToolIcons = (ctx) => {
    const start = reachedFrom(ctx, [entry, toolsEntry]);
    // Core also loads parts of the tools on demand, such as the date editor, on a page without those tools.
    const lazy = reachedFrom(ctx, [entry], true);
    const elsewhere = iconsNamedBy([...mentions.keys()].filter((id) => !start.has(id) || lazy.has(id)));

    return [...iconsNamedBy(start)].map((name) => [name, elsewhere.has(name) ? 'icons-shared' : 'icons-tools']);
  };

  const iconGroup = {
    name: (id, ctx) => {
      if (id === paragraphIconsHost) {
        return 'tw';
      }
      if (!id.startsWith(PREFIX)) {
        return null;
      }
      const icon = id.slice(PREFIX.length);

      paragraphIcons ??= iconsNamedBy(reachedFrom(ctx, [paragraph]));
      if (paragraphIcons.has(icon)) {
        return 'tw';
      }

      coreIcons ??= iconsNamedBy(reachedFrom(ctx, [entry]));
      toolIconGroups ??= new Map(groupsOfToolIcons(ctx));

      if (coreIcons.has(icon)) {
        return 'icons-core';
      }

      return toolIconGroups.get(icon) ?? null;
    },
  };

  return {
    name: 'blok:split-icons',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      for (const id of sharedWithEditors()) {
        this.emitFile({ type: 'chunk', id });
      }
      mentions.clear();
      split(fs.readFileSync(target, 'utf8'));
    },
    transform(code, id) {
      if (id.split('?')[0] === target) {
        return { code: split(code), map: null };
      }
      if (id.startsWith(srcDir)) {
        mentions.set(id, new Set((code.match(/\b[A-Za-z]\w*\b/g) ?? []).filter((word) => modules.has(word))));
      }

      return null;
    },
    renderStart() {
      coreIcons = null;
      toolIconGroups = null;
      paragraphIcons = null;
    },
    outputOptions(options) {
      const splitting = options.codeSplitting;

      if (!['es', 'cjs'].includes(options.format) || splitting === false || options.inlineDynamicImports === true) {
        return null;
      }

      const base = typeof splitting === 'object' ? splitting : {};

      return { ...options, codeSplitting: { ...base, groups: [...(base.groups ?? []), iconGroup] } };
    },
    resolveId(id) {
      return id.startsWith(PREFIX) ? id : null;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) {
        return null;
      }

      const code = modules.get(id.slice(PREFIX.length));

      if (code === undefined) {
        throw new Error(`blok:split-icons: ${id} requested before ${target} was read`);
      }

      return { code, map: null, moduleType: 'ts' };
    },
  };
}
