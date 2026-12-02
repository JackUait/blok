// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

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

const majorsIn = (text: string, pattern: RegExp): string[] =>
  [...text.matchAll(pattern)].map((match) => match[1]);

const workflowFiles = readdirSync(resolve(repoRoot, '.github/workflows'))
  .filter((name) => name.endsWith('.yml'))
  .map((name) => `.github/workflows/${name}`);

/*
 * The host is published self-contained by one SDK image and run on one
 * runtime-deps image. Dependabot bumps those images on their own, so an
 * image major can drift from the framework every project targets and the
 * SDK every CI job installs. A .NET major move changes all of them at once.
 */
describe('one .NET major across the C# server', () => {
  const projects = [...csprojFiles('packages/server/dotnet'), ...csprojFiles('test/fixtures')];
  const frameworkMajors = projects.flatMap((path) =>
    majorsIn(read(path), /<TargetFrameworks?>net(\d+)\.\d+<\/TargetFrameworks?>/g));
  const [major] = frameworkMajors;

  it('targets one framework major in every project', () => {
    expect(projects.length).toBeGreaterThan(0);
    expect(frameworkMajors).toHaveLength(projects.length);
    expect([...new Set(frameworkMajors)]).toEqual([major]);
  });

  it('builds and runs the image on that major', () => {
    const images = majorsIn(read('packages/server/Dockerfile'), /mcr\.microsoft\.com\/dotnet\/[\w-]+:(\d+)\./g);

    expect(images.length).toBeGreaterThanOrEqual(2);
    expect(images.filter((image) => image !== major)).toEqual([]);
  });

  it('installs and smokes that major in every workflow', () => {
    const drift = workflowFiles.flatMap((path) => {
      const text = read(path);
      const found = [
        ...majorsIn(text, /dotnet-version:\s*['"]?(\d+)\./g),
        ...majorsIn(text, /mcr\.microsoft\.com\/dotnet\/[\w-]+:(\d+)\./g),
      ];

      return found.filter((value) => value !== major).map((value) => `${relative('.', path)}: ${value}`);
    });

    expect(drift).toEqual([]);
  });
});
