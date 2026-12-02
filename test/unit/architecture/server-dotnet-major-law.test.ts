// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

/*
 * Two .NET majors, on purpose. The NuGet packages run on the consumer's
 * runtime, so they are built for every supported major. Everything Blok runs
 * itself (host, tests, examples, images) stays on RUNTIME: a new major changes
 * behaviour (Base64, Uri, Kestrel, proxy auth) that the Go and Rust servers
 * copy, so the host moves only with all three servers.
 */
const RUNTIME = '10';
const SUPPORTED = ['10', '11'];
const DOCKERFILE = 'packages/server/Dockerfile';
const DEPENDABOT = '.github/dependabot.yml';
const CONSUMER_FIXTURE = 'test/fixtures/dotnet-server-consumer/';

type Step = { uses?: string; run?: string; with?: Record<string, string | number | boolean> };
type Workflow = { jobs?: Record<string, { steps?: Step[] }> };
type Dependabot = {
  updates: { 'package-ecosystem': string; ignore?: { 'dependency-name': string; 'update-types'?: string[] }[] }[];
};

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

const expectedMajors = (path: string, xml: string): string[] => (isShipped(path, xml) ? SUPPORTED : [RUNTIME]);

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

// Without it a machine with only the older SDK (yarn serve) cannot build the host.
const sdkFallbackDrift = (path: string, xml: string): string[] => {
  const newest = SUPPORTED[SUPPORTED.length - 1];
  const fallback = `<TargetFrameworks Condition="$([MSBuild]::VersionLessThan('$(NETCoreSdkVersion)', '${newest}.0'))">net${RUNTIME}.0</TargetFrameworks>`;

  return /<IsPackable>\s*true\s*<\/IsPackable>/.test(xml) && !xml.includes(fallback)
    ? [`${path}: no net${RUNTIME}.0 fallback for an SDK older than ${newest}`]
    : [];
};

const projectDrift = (path: string, xml: string): string[] => {
  const majors = frameworksOf(xml).map(majorOf);
  const expected = expectedMajors(path, xml);
  const drift = [...majors].sort().join(',') === [...expected].sort().join(',')
    ? []
    : [`${path}: targets ${majors.join(',') || 'nothing'}, expected ${expected.join(',')}`];

  return [...drift, ...sdkFallbackDrift(path, xml), ...frameworkPackageDrift(path, xml, majors)];
};

const imageDrift = (path: string, text: string): string[] =>
  [...text.matchAll(/mcr\.microsoft\.com\/dotnet\/([\w-]+):(\d+)\./g)]
    .filter(([, , major]) => major !== RUNTIME)
    .map(([, image, major]) => `${path}: ${image}:${major}`);

const workflowDrift = (path: string, text: string): string[] => {
  const jobs = Object.entries((parse(text) as Workflow).jobs ?? {});

  return [
    ...imageDrift(path, text),
    // Every job builds a package project, so it needs each supported SDK.
    ...jobs.flatMap(([name, job]) =>
      (job.steps ?? [])
        .filter((step) => step.uses?.startsWith('actions/setup-dotnet@'))
        .flatMap((step) => {
          const installed = `${step.with?.['dotnet-version'] ?? ''}`
            .split(/[\s,]+/)
            .filter(Boolean)
            .map((version) => version.split('.')[0]);

          return SUPPORTED
            .filter((major) => !installed.includes(major))
            .map((major) => `${path} ${name}: setup-dotnet lacks ${major}.0.x`);
        })),
  ];
};

// Dependabot would open a .NET major for the image on its own.
const dependabotDrift = (path: string, text: string): string[] => {
  const docker = (parse(text) as Dependabot).updates.find((update) => update['package-ecosystem'] === 'docker');
  const holdsMajors = (docker?.ignore ?? []).some((rule) =>
    rule['dependency-name'] === 'dotnet/*' && (rule['update-types'] ?? []).includes('version-update:semver-major'));

  return holdsMajors ? [] : [`${path}: docker updates do not ignore dotnet/* majors`];
};

const dotnetMajorDrift = (files: Record<string, string>): string[] =>
  Object.entries(files).flatMap(([path, text]) => {
    if (path.endsWith('.csproj')) {
      return projectDrift(path, text);
    }
    if (path === DEPENDABOT) {
      return dependabotDrift(path, text);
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
    DEPENDABOT,
    ...readdirSync(resolve(repoRoot, '.github/workflows'))
      .filter((name) => name.endsWith('.yml'))
      .map((name) => `.github/workflows/${name}`),
  ];

  return Object.fromEntries(paths.map((path) => [path, read(path)]));
};

const LIBRARY = 'packages/server/dotnet/Blok.Server.Mcp/Blok.Server.Mcp.csproj';
const CORE = 'packages/server/dotnet/Blok.Server/Blok.Server.csproj';
const TESTS = 'packages/server/dotnet/Blok.Server.Mcp.Tests/Blok.Server.Mcp.Tests.csproj';
const RELEASE = '.github/workflows/release-server.yml';
const HOST = 'packages/server/dotnet/Blok.Server.Host/Blok.Server.Host.csproj';
const CI = '.github/workflows/ci.yml';

describe('.NET majors across the C# server', () => {
  const files = repoFiles();

  it('finds the projects, the image and the workflows it judges', () => {
    expect(Object.keys(files)).toEqual(expect.arrayContaining([LIBRARY, CORE, TESTS, HOST, DOCKERFILE, DEPENDABOT, CI, RELEASE]));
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

  // Each copy breaks the contract in one place; the law must see it.
  it.each([
    ['a package drops net10.0', CORE, (text: string) =>
      text.replace('net10.0;net11.0', 'net11.0')],
    ['a package drops net11.0', LIBRARY, (text: string) =>
      text.replace('net10.0;net11.0', 'net10.0')],
    ['a package loses its SDK 10 fallback', CORE, (text: string) =>
      text.replace(/<TargetFrameworks Condition=[^\n]*\n/, '')],
    ['the host moves to net11.0', HOST, (text: string) =>
      text.replace('net10.0', 'net11.0')],
    ['a test project moves to net11.0', TESTS, (text: string) =>
      text.replace('net10.0', 'net11.0')],
    ['the SDK image moves to 11.0', DOCKERFILE, (text: string) =>
      text.replace('dotnet/sdk:10.0', 'dotnet/sdk:11.0')],
    ['the runtime image moves to 11.0', DOCKERFILE, (text: string) =>
      text.replace('runtime-deps:10.0', 'runtime-deps:11.0')],
    ['the Alpine smoke moves to 11.0', RELEASE, (text: string) =>
      text.replace('runtime-deps:10.0-alpine', 'runtime-deps:11.0-alpine')],
    ['the net10.0 group takes an 11.x ASP.NET Core package', LIBRARY, (text: string) =>
      text.replace(/(net10\.0'[^>]*>[\s\S]*?Version=")10\./, '$111.')],
    ['a test project takes an 11.x ASP.NET Core package', TESTS, (text: string) =>
      text.replace('TestHost" Version="10.', 'TestHost" Version="11.')],
    ['a job installs only the 10 SDK', CI, (text: string) =>
      text.replace(/dotnet-version: \|\n(\s+10\.0\.x)\n\s+11\.0\.x\n/, 'dotnet-version: |\n$1\n')],
    ['Dependabot may open a .NET image major', DEPENDABOT, (text: string) =>
      text.replace('dependency-name: "dotnet/*"', 'dependency-name: "node"')],
  ])('fails when %s', (_name, path, mutate) => {
    const mutated = mutate(files[path]);

    expect(mutated).not.toBe(files[path]);
    expect(dotnetMajorDrift({ ...files, [path]: mutated })).not.toEqual([]);
  });
});
