// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

/*
 * Two .NET majors, on purpose. The NuGet packages run on the consumer's
 * runtime, so they keep the oldest supported major and add the current one.
 * Everything Blok runs itself (host, tests, image, CI SDK) is on the current
 * major. Dependabot bumps images and packages one at a time, so this law
 * catches a major move that is only half done.
 */
const CURRENT = '11';
const SUPPORTED = ['10', '11'];
const DOCKERFILE = 'packages/server/Dockerfile';
const CONSUMER_FIXTURE = 'test/fixtures/dotnet-server-consumer/';
const EXAMPLES = 'packages/server/dotnet/examples/';
// These run net10.0 builds, so their jobs need the 10 runtime too.
const RUNS_OLDEST = /test-server-packages\.mjs|test-mcp-conformance\.mjs/;

type Step = { uses?: string; run?: string; with?: Record<string, string | number | boolean> };
type Workflow = { jobs?: Record<string, { steps?: Step[] }> };

const csprojFiles = (dir: string): string[] =>
  readdirSync(resolve(repoRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'bin' || entry.name === 'obj') {
      return [];
    }
    const path = join(dir, entry.name);

    if (entry.isDirectory()) {
      return csprojFiles(path);
    }

    return entry.name.endsWith('.csproj') ? [path] : [];
  });

const majorOf = (framework: string): string => /^net(\d+)\.\d+$/.exec(framework)?.[1] ?? framework;

const frameworksOf = (xml: string): string[] =>
  [...xml.matchAll(/<TargetFrameworks?>([^<]*)<\/TargetFrameworks?>/g)]
    .flatMap((match) => match[1].split(';'))
    .map((value) => value.trim())
    .filter(Boolean);

const isShipped = (path: string, xml: string): boolean =>
  /<IsPackable>\s*true\s*<\/IsPackable>/.test(xml) || path.startsWith(CONSUMER_FIXTURE);

// An example is what a consumer copies, so it proves the oldest major.
const ownMajors = (path: string): string[] => (path.startsWith(EXAMPLES) ? [SUPPORTED[0]] : [CURRENT]);
const expectedMajors = (path: string, xml: string): string[] =>
  (isShipped(path, xml) ? SUPPORTED : ownMajors(path));

// Microsoft.AspNetCore.* and Microsoft.Extensions.* ship one major per runtime.
const frameworkPackageDrift = (path: string, xml: string, majors: string[]): string[] =>
  [...xml.matchAll(/<ItemGroup\b([^>]*)>([\s\S]*?)<\/ItemGroup>/g)].flatMap(([, attributes, body]) => {
    const condition = /'\$\(TargetFramework\)'\s*==\s*'(net\d+\.\d+)'/.exec(attributes)?.[1];
    const onlyMajor = majors.length === 1 ? majors[0] : undefined;
    const groupMajor = condition === undefined ? onlyMajor : majorOf(condition);

    return [...body.matchAll(/<PackageReference\s+Include="(Microsoft\.(?:AspNetCore|Extensions)\.[^"]+)"\s+Version="(\d+)\./g)]
      .filter(([, , major]) => major !== groupMajor)
      .map(([, id, major]) => `${path}: ${id} ${major}.x in ${condition ?? 'an unconditioned group'}`);
  });

const projectDrift = (path: string, xml: string): string[] => {
  const majors = frameworksOf(xml).map(majorOf);
  const expected = expectedMajors(path, xml);
  const drift = [...majors].sort().join(',') === [...expected].sort().join(',')
    ? []
    : [`${path}: targets ${majors.join(',') || 'nothing'}, expected ${expected.join(',')}`];

  return [...drift, ...frameworkPackageDrift(path, xml, majors)];
};

const imageDrift = (path: string, text: string): string[] =>
  [...text.matchAll(/mcr\.microsoft\.com\/dotnet\/([\w-]+):(\d+)\./g)]
    .filter(([, , major]) => major !== CURRENT)
    .map(([, image, major]) => `${path}: ${image}:${major}`);

const workflowDrift = (path: string, text: string): string[] => {
  const jobs = Object.entries((parse(text) as Workflow).jobs ?? {});

  return [
    ...imageDrift(path, text),
    ...jobs.flatMap(([name, job]) => {
      const steps = job.steps ?? [];
      const needsOldest = steps.some((step) => RUNS_OLDEST.test(step.run ?? ''));

      return steps
        .filter((step) => step.uses?.startsWith('actions/setup-dotnet@'))
        .flatMap((step) => {
          const installed = `${step.with?.['dotnet-version'] ?? ''}`
            .split(/[\s,]+/)
            .filter(Boolean)
            .map((version) => version.split('.')[0]);
          const wanted = needsOldest ? SUPPORTED : [CURRENT];

          return wanted
            .filter((major) => !installed.includes(major))
            .map((major) => `${path} ${name}: setup-dotnet lacks ${major}.0.x`);
        });
    }),
  ];
};

const dotnetMajorDrift = (files: Record<string, string>): string[] =>
  Object.entries(files).flatMap(([path, text]) => {
    if (path.endsWith('.csproj')) {
      return projectDrift(path, text);
    }
    if (path.endsWith('.yml')) {
      return workflowDrift(path, text);
    }

    return imageDrift(path, text);
  });

const repoFiles = (): Record<string, string> => {
  const paths = [
    ...csprojFiles('packages/server/dotnet'),
    ...csprojFiles('test/fixtures'),
    DOCKERFILE,
    ...readdirSync(resolve(repoRoot, '.github/workflows'))
      .filter((name) => name.endsWith('.yml'))
      .map((name) => `.github/workflows/${name}`),
  ];

  return Object.fromEntries(paths.map((path) => [path, read(path)]));
};

const LIBRARY = 'packages/server/dotnet/Blok.Server.Mcp/Blok.Server.Mcp.csproj';
const HOST = 'packages/server/dotnet/Blok.Server.Host/Blok.Server.Host.csproj';
const CI = '.github/workflows/ci.yml';

describe('.NET majors across the C# server', () => {
  const files = repoFiles();

  it('finds the projects, the image and the workflows it judges', () => {
    expect(Object.keys(files)).toEqual(expect.arrayContaining([LIBRARY, HOST, DOCKERFILE, CI]));
  });

  it('has no drift in the tree', () => {
    expect(dotnetMajorDrift(files)).toEqual([]);
  });

  // Two frameworks built into one --output silently overwrite each other.
  it('builds one framework of the multi-target tool for MCP conformance', () => {
    const runner = read('scripts/test-mcp-conformance.mjs');
    const toolBuild = runner.slice(runner.indexOf("project: 'packages/server/dotnet/Blok.Mcp/Blok.Mcp.csproj'"));

    expect(frameworksOf(files['packages/server/dotnet/Blok.Mcp/Blok.Mcp.csproj']).length).toBeGreaterThan(1);
    expect(toolBuild.slice(0, toolBuild.indexOf('embedProject:'))).toContain("'--framework', framework");
  });

  // Each copy breaks one half of a major move; the law must see it.
  it.each([
    ['a library drops net10.0', LIBRARY, (text: string) =>
      text.replace(/<TargetFrameworks>[^<]*<\/TargetFrameworks>/, '<TargetFrameworks>net11.0</TargetFrameworks>')],
    ['the host stays on net10.0', HOST, (text: string) =>
      text.replace('net11.0', 'net10.0')],
    ['the runtime image stays on 10.0', DOCKERFILE, (text: string) =>
      text.replace('runtime-deps:11.0', 'runtime-deps:10.0')],
    ['the net10.0 group takes an 11.x ASP.NET Core package', LIBRARY, (text: string) =>
      text.replace(/(net10\.0'[^>]*>[\s\S]*?Version=")10\./, '$111.')],
    ['a server job installs only the 11 SDK', CI, (text: string) =>
      text.replace(/dotnet-version: \|\n\s+10\.0\.x\n/, 'dotnet-version: |\n')],
  ])('fails when %s', (_name, path, mutate) => {
    const mutated = mutate(files[path]);

    expect(mutated).not.toBe(files[path]);
    expect(dotnetMajorDrift({ ...files, [path]: mutated })).not.toEqual([]);
  });
});
