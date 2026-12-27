import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

type WorkflowValue = boolean | number | string;

interface WorkflowStep {
  env?: Record<string, string>;
  if?: string;
  name?: string;
  run?: string;
  uses?: string;
  with?: Record<string, WorkflowValue>;
}

interface WorkflowJob {
  if?: string;
  needs?: string | string[];
  'runs-on'?: string;
  container?: string | { image?: string };
  permissions?: Record<string, string>;
  steps?: WorkflowStep[];
  strategy?: {
    matrix?: {
      include?: Array<Record<string, WorkflowValue>>;
    };
  };
}

interface Workflow {
  on?: Record<string, unknown>;
  jobs?: Record<string, WorkflowJob>;
  permissions?: Record<string, string>;
}

interface DependabotUpdate {
  directory?: string;
  'package-ecosystem'?: string;
}

interface Dependabot {
  updates?: DependabotUpdate[];
}

const root = resolve(__dirname, '../../..');

const read = (path: string): string =>
  readFileSync(resolve(root, path), 'utf8');

const workflow = (path: string): Workflow =>
  parse(read(path)) as Workflow;

const job = (definition: Workflow, id: string): WorkflowJob => {
  const value = definition.jobs?.[id];

  if (value === undefined) {
    throw new Error(`Missing workflow job: ${id}`);
  }

  return value;
};

const needsList = (value: string | string[] | undefined): string[] =>
  typeof value === 'string' ? [value] : value ?? [];

describe('production readiness gates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has one blocking CI result covering every release-critical job', () => {
    const ci = workflow('.github/workflows/ci.yml');
    const readiness = job(ci, 'production-readiness');
    const required = [
      'i18n',
      'lint',
      'workflow-lint',
      'codeql',
      'server-security',
      'server',
      'server-coverage',
      'server-delivery',
      'mcp-conformance',
      'unit-tests',
      'workspace-unit-tests',
      'rust-server',
      'validate-spec-coverage',
      'build',
      'install-browsers',
      'e2e-tests',
      'storybook-tests',
      'frontend-coverage',
      'docs-quality',
      'visual-regression',
    ];

    expect(readiness.if).toBe('always()');
    expect(new Set(needsList(readiness.needs))).toEqual(new Set(required));
  });

  // The verdict alone printed `workflow-lint: cancelled` for a job that hit its
  // time limit, which read as a failure with no reason.
  it('says why each failed job failed', () => {
    const readiness = job(workflow('.github/workflows/ci.yml'), 'production-readiness');
    const steps = readiness.steps ?? [];
    const names = steps.map(step => step.name);
    const checkout = steps.find(step => step.name === 'Checkout the failure explainer');
    const explain = steps.find(step => step.name === 'Explain failed jobs');

    expect(readiness.permissions).toEqual({ contents: 'read', actions: 'read', checks: 'read' });
    expect(names.indexOf('Require every quality gate')).toBeLessThan(names.indexOf('Explain failed jobs'));
    expect(checkout?.if).toBe('failure()');
    expect(checkout?.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
    expect(checkout?.with).toMatchObject({
      'persist-credentials': false,
      'sparse-checkout': 'scripts/explain-ci-failures.mjs',
      'sparse-checkout-cone-mode': false,
    });
    expect(explain?.if).toBe('failure()');
    expect(explain?.run).toBe('node scripts/explain-ci-failures.mjs');
    expect(explain?.env).toEqual({ GITHUB_TOKEN: '${{ github.token }}' });
  });

  describe('readiness gate verdict', () => {
    const gateScript = (): string => {
      const run = job(workflow('.github/workflows/ci.yml'), 'production-readiness').steps
        ?.find(step => step.name === 'Require every quality gate')?.run ?? '';
      const script = /<<'NODE'\n([\s\S]*?)\nNODE/.exec(run)?.[1];

      if (script === undefined) {
        throw new Error('Require every quality gate has no node heredoc');
      }

      return script;
    };

    const verdict = (results: Record<string, string>): number => {
      const needs = Object.fromEntries(
        Object.entries(results).map(([name, result]) => [name, { result, outputs: {} }])
      );

      try {
        execFileSync(process.execPath, ['-e', gateScript()], {
          env: { ...process.env, NEEDS_JSON: JSON.stringify(needs) },
          stdio: 'pipe',
        });

        return 0;
      } catch (error) {
        return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : -1;
      }
    };

    it('passes when a job was skipped and the rest succeeded', () => {
      expect(verdict({ 'unit-tests': 'success', 'frontend-coverage': 'skipped' })).toBe(0);
    });

    it.each(['failure', 'cancelled'])('fails when a job ended %s', (result) => {
      expect(verdict({ 'unit-tests': result, 'frontend-coverage': 'skipped' })).toBe(1);
    });

    it('fails when every job was skipped', () => {
      expect(verdict({ 'unit-tests': 'skipped', 'frontend-coverage': 'skipped' })).toBe(1);
    });

    // A job is skipped only when something it needs did not succeed. The gate
    // must see that upstream job too, or a skip would hide its failure.
    it('also waits on every job a gated job needs', () => {
      const ci = workflow('.github/workflows/ci.yml');
      const gated = new Set(needsList(job(ci, 'production-readiness').needs));

      for (const name of gated) {
        for (const upstream of needsList(job(ci, name).needs)) {
          expect(gated, `${name} needs ${upstream}`).toContain(upstream);
        }
      }
    });
  });

  it('deploys docs and mirrors main only after successful CI for the exact SHA', () => {
    for (const path of [
      '.github/workflows/deploy-docs.yml',
      '.github/workflows/mirror.yml',
    ]) {
      const source = read(path);

      expect(source).toContain('workflow_run:');
      expect(source).toContain('workflows: ["CI"]');
      expect(source).toContain('types: [completed]');
      expect(source).toContain('github.event.workflow_run.conclusion == \'success\'');
      expect(source).toContain("github.event.workflow_run.event == 'push'");
      expect(source).toContain('github.event.workflow_run.head_repository.full_name == github.repository');
      expect(source).toContain('github.event.workflow_run.head_sha');
    }

    const docs = workflow('.github/workflows/deploy-docs.yml');
    const mirror = workflow('.github/workflows/mirror.yml');

    for (const id of ['docs-tests', 'verify-release', 'build']) {
      expect(job(docs, id).if).toContain("github.event.workflow_run.event == 'push'");
      expect(job(docs, id).if).toContain(
        'github.event.workflow_run.head_repository.full_name == github.repository'
      );
    }

    expect(Object.keys(mirror.on ?? {})).toEqual(['push', 'workflow_run']);
    expect(read('.github/workflows/mirror.yml')).toContain(
      'gh run list --workflow CI --branch main --event push --commit "$GITHUB_SHA"'
    );
  });

  it('skips stale workflow runs and cancels obsolete docs deploys', () => {
    const docs = read('.github/workflows/deploy-docs.yml');
    const mirror = read('.github/workflows/mirror.yml');

    // A run after a red CI skips every job, so it must not cancel a dispatched deploy.
    expect(docs).toContain(
      "cancel-in-progress: ${{ github.event_name != 'workflow_run' || github.event.workflow_run.conclusion == 'success' }}"
    );
    expect(docs).toContain('github.event.workflow_run.head_sha == github.sha');
    expect(mirror).toContain('github.event.workflow_run.head_sha == github.sha');
  });

  it('gates every mirrored release tag independently', () => {
    const mirror = read('.github/workflows/mirror.yml');

    expect(mirror).not.toContain('git push mirror --tags');
    expect(mirror).toContain('git push mirror "+${{ github.event.workflow_run.head_sha }}:refs/heads/main"');
  });

  it('accepts only main push CI runs for release publication', () => {
    for (const source of [
      read('scripts/release.mjs'),
      read('.github/workflows/mirror.yml'),
      read('.github/workflows/release-server.yml'),
    ]) {
      expect(source).toContain('--branch main --event push');
    }
  });

  it('includes visual specs in the static project coverage gate', () => {
    expect(read('scripts/validate-spec-file-coverage.mjs')).toContain("BLOK_VISUAL: '1'");
  });

  it('allows one hour for the blocking release CI result, four for the server release', () => {
    const release = read('scripts/release.mjs');
    const mirror = read('.github/workflows/mirror.yml');
    const serverRelease = read('.github/workflows/release-server.yml');

    expect(release).toContain('attempts = 360');
    expect(mirror).toContain('seq 1 360');
    expect(mirror).toContain('after 60 minutes');
    // The server release outlives a red run, so someone has time to re-run it.
    expect(serverRelease).toContain('seq 1 1440');
    expect(serverRelease).toContain('after 4 hours');
  });

  it('rechecks the current main source before package publication', () => {
    const release = read('scripts/release.mjs');
    const sourceSha = release.indexOf("runCapture('git rev-parse HEAD')");
    const branchCheck = release.indexOf("runCapture('git branch --show-current')");
    const firstFetch = release.indexOf("run('git fetch origin main')");
    const releaseCommit = release.indexOf('run(`git commit -m "chore(release): ${version}"`)');
    const secondFetch = release.indexOf("run('git fetch origin main')", firstFetch + 1);
    const npmPublish = release.indexOf('await publishPackagePair({');

    expect(branchCheck).toBeGreaterThan(-1);
    expect(firstFetch).toBeGreaterThan(sourceSha);
    expect(firstFetch).toBeLessThan(releaseCommit);
    expect(secondFetch).toBeGreaterThan(releaseCommit);
    expect(secondFetch).toBeLessThan(npmPublish);
    expect(release).toContain("runCapture('git rev-parse origin/main') !== sourceSha");
  });

  it('does not deploy release-version docs before every package is published', () => {
    const docs = workflow('.github/workflows/deploy-docs.yml');
    const verifyRelease = job(docs, 'verify-release');

    expect(verifyRelease.if).toContain("github.event_name == 'workflow_run'");
    expect(verifyRelease.steps?.some(step =>
      step.run?.includes('v$(node -p') === true
    )).toBe(true);
  });

  it('routes catch-all and visual Playwright specs through blocking CI jobs', () => {
    const ci = workflow('.github/workflows/ci.yml');
    const matrix = job(ci, 'e2e-tests').strategy?.matrix?.include ?? [];
    const projects = new Set(matrix.map(entry => entry.project));
    const visual = job(ci, 'visual-regression');
    const visualDiagnostics = visual.steps?.find(
      step => step.name === 'Upload visual regression diagnostics'
    );
    const readiness = job(ci, 'production-readiness');

    expect(projects).toContain('chromium-default');
    expect(projects).toContain('chromium-undo');
    // macOS arm64 runners run short; a job that never gets one is cancelled
    // and turns main red. Linux in the pinned Playwright image always starts
    // and renders the same pixels on every run.
    const playwrightVersion = (JSON.parse(read('node_modules/@playwright/test/package.json')) as { version: string }).version;
    const container = typeof visual.container === 'string' ? visual.container : visual.container?.image;

    expect(visual['runs-on']).toBe('ubuntu-latest');
    expect(container).toBe(`mcr.microsoft.com/playwright:v${playwrightVersion}-noble`);
    // The image has a global yarn but no Corepack; plain npm -g refuses to
    // overwrite yarn's shims, so setup-node-deps fails at its first step.
    expect(read('.github/actions/setup-node-deps/action.yml')).toContain('npm install -g --force corepack@');
    expect(readdirSync(resolve(root, 'test/playwright/tests/visual-regression'), { recursive: true })
      .map(String)
      .filter(file => file.endsWith('-darwin.png'))).toEqual([]);
    expect(visual.steps?.some(step =>
      step.run?.includes('BLOK_VISUAL=1') === true &&
      step.run.includes('test/playwright/tests/visual-regression')
    )).toBe(true);
    expect(visualDiagnostics?.if).toBe('failure()');
    expect(visualDiagnostics?.uses?.startsWith('actions/upload-artifact@')).toBe(true);
    expect(visualDiagnostics?.with?.name).toBe('visual-regression-${{ github.run_attempt }}');
    expect(visualDiagnostics?.with?.path).toBe('test-results/');
    expect(needsList(readiness.needs)).toContain('visual-regression');
    expect(read('playwright.config.ts')).toContain('failOnFlakyTests: true');
    expect(read('scripts/validate-test-categories.mjs')).toContain(
      'visual: extractPatterns(visualMatch)'
    );
  });

  it('refreshes Linux visual baselines in CI, in the same image as the check', () => {
    const ci = workflow('.github/workflows/ci.yml');
    const refresh = workflow('.github/workflows/visual-baselines.yml');
    const update = job(refresh, 'update');
    const push = refresh.on?.push as { branches?: string[] } | undefined;

    expect(push?.branches).toEqual(['visual-baselines/**']);
    expect(update.container).toEqual(job(ci, 'visual-regression').container);
    expect(update.permissions).toEqual({ contents: 'write' });
    expect(update.steps?.some(step =>
      step.run?.includes('BLOK_VISUAL=1') === true &&
      step.run.includes('--update-snapshots=all')
    )).toBe(true);
    // The container runs as root over a checkout the runner user owns, so
    // git (used by the build and the commit) refuses without this.
    expect(update.steps?.some(step =>
      step.run?.includes('git config --global --add safe.directory') === true
    )).toBe(true);
    expect(update.steps?.some(step => step.run?.includes('git push') === true)).toBe(true);
  });

  it('ships every catch-all browser fixture in the shared build artifact', () => {
    const ci = workflow('.github/workflows/ci.yml');
    const build = job(ci, 'build');
    const fixtureBuild = build.steps?.find(step => step.name === 'Build E2E fixtures');
    const artifact = build.steps?.find(step => step.name === 'Upload build artifacts');

    for (const command of [
      'node scripts/build-react-vendor.mjs',
      'node scripts/build-vue-vendor.mjs',
      'node scripts/build-svelte-vendor.mjs',
      'node scripts/build-solid-vendor.mjs',
      'node scripts/build-angular-vendor.mjs',
      'node scripts/override/sync.mjs',
    ]) {
      expect(fixtureBuild?.run).toContain(command);
    }
    expect(artifact?.with?.path).toContain('test/playwright/fixtures/vendor/');
    expect(artifact?.with?.path).toContain('override-extension/payload/');
  });

  it('enforces measured root and docs coverage floors in blocking CI jobs', () => {
    const rootConfig = read('vitest.config.ts');
    const docsConfig = read('docs/vitest.config.ts');
    const ci = workflow('.github/workflows/ci.yml');

    for (const [source, thresholds] of [
      [rootConfig, { statements: 85, lines: 85, functions: 84, branches: 80 }],
      [docsConfig, { statements: 78, lines: 80, functions: 80, branches: 71 }],
    ] as const) {
      expect(source).toContain('thresholds:');
      for (const [name, value] of Object.entries(thresholds)) {
        expect(source).toMatch(new RegExp(`\\b${name}: ${value}\\b`));
      }
    }

    const frontendCoverage = job(ci, 'frontend-coverage');
    const unitTests = job(ci, 'unit-tests');
    const workspaceUnitTests = job(ci, 'workspace-unit-tests');
    const docsQuality = job(ci, 'docs-quality');

    expect(needsList(frontendCoverage.needs)).toContain('unit-tests');
    expect(frontendCoverage.steps?.some(step =>
      step.run?.includes('--merge-reports=') === true && step.run.includes('--coverage')
    )).toBe(true);
    // The unit shards skip the tests that read dist/; those run after the build here.
    expect(needsList(workspaceUnitTests.needs)).toContain('build');
    expect(unitTests.steps?.some(step =>
      step.run === 'yarn build:cli'
    )).toBe(true);
    expect(unitTests.steps?.some(step =>
      step.run?.includes('vitest run --coverage') === true
    )).toBe(true);
    expect(needsList(docsQuality.needs)).toContain('build');
    expect(docsQuality.steps?.some(step =>
      step.run?.includes('yarn --cwd docs test:coverage') === true
    )).toBe(true);
  });

  it('makes Storybook accessibility violations fail', () => {
    expect(read('.storybook/preview.ts')).toMatch(/test:\s*['"]error['"]/);
  });

  it('monitors both npm lockfiles and analyzes C# plus JavaScript', () => {
    const dependabot = parse(read('.github/dependabot.yml')) as Dependabot;
    const npmDirectories = new Set(
      (dependabot.updates ?? [])
        .filter(update => update['package-ecosystem'] === 'npm')
        .map(update => update.directory)
    );
    const codeql = read('.github/workflows/codeql.yml');

    expect(npmDirectories).toEqual(new Set(['/', '/docs']));
    expect(codeql).toContain('language: csharp');
    expect(codeql).toContain('language: javascript-typescript');
    expect(read('.github/workflows/ci.yml')).toContain('check-codeql-results.mjs');
  });

  it('keeps test code out of every CodeQL scan', () => {
    const configPath = './.github/codeql/codeql-config.yml';
    const config = parse(read(configPath.slice(2))) as { 'paths-ignore'?: string[] };

    expect(config['paths-ignore']).toContain('test/**');

    for (const file of ['.github/workflows/ci.yml', '.github/workflows/codeql.yml']) {
      const init = Object.values(workflow(file).jobs ?? {})
        .flatMap(entry => entry.steps ?? [])
        .find(step => step.uses?.startsWith('github/codeql-action/init@') === true);

      expect(init?.with?.['config-file'], file).toBe(configPath);
    }
  });

  it('grants Pages write access only to the deploy job', () => {
    const docs = workflow('.github/workflows/deploy-docs.yml');

    expect(docs.permissions).toEqual({ contents: 'read' });
    expect(job(docs, 'build').permissions).toEqual({
      contents: 'read',
      pages: 'read',
    });
    // contents: write mints the commit that names the Pages build version.
    expect(job(docs, 'deploy').permissions).toEqual({
      contents: 'write',
      pages: 'write',
      'id-token': 'write',
    });
  });

  it('pins every external GitHub Action to a full commit SHA', () => {
    const githubRoot = resolve(root, '.github');
    const yamlFiles = readdirSync(githubRoot, { recursive: true })
      .map(path => path.toString())
      .filter(path => /\.ya?ml$/.test(path));
    const unpinned = yamlFiles.flatMap(path => {
      const source = read(resolve('.github', path));
      const actions = source.matchAll(/^\s*(?:-\s+)?uses:\s+([^./\s][^@\s]+)@([^\s#]+)/gm);

      return Array.from(actions)
        .filter(action => !/^[a-f0-9]{40}$/.test(action[2]))
        .map(action => `${path}: ${action[1]}@${action[2]}`);
    });

    expect(unpinned).toEqual([]);
  });

  // Dependabot bumps only the call sites it rewrites, so one action can end up
  // on two SHAs. Subpaths of one repo (cache/restore, codeql init/analyze) ship
  // together and must share a SHA too.
  it('pins each external action repo to one SHA with one version comment', () => {
    const githubRoot = resolve(root, '.github');
    const yamlFiles = readdirSync(githubRoot, { recursive: true })
      .map(path => path.toString())
      .filter(path => /\.ya?ml$/.test(path));
    const pinsByRepo = new Map<string, Set<string>>();
    const uncommented: string[] = [];

    const uses = yamlFiles.flatMap(path => Array.from(
      read(resolve('.github', path)).matchAll(
        /^\s*(?:-\s+)?uses:\s+['"]?([^./\s'"][^@\s'"]*)@([^\s#'"]+)['"]?[ \t]*(?:#[ \t]*(\S+))?/gm,
      ),
      ([, action, sha, comment]) => ({ path, action, sha, comment }),
    ));

    for (const { path, action, sha, comment } of uses) {
      const repo = action.split('/').slice(0, 2).join('/');

      if (comment === undefined || !/^v?\d+(\.\d+)*$/.test(comment)) {
        uncommented.push(`${path}: ${action}@${sha}`);
      }
      pinsByRepo.set(repo, (pinsByRepo.get(repo) ?? new Set<string>()).add(`${sha} # ${comment}`));
    }

    const drifted = Array.from(pinsByRepo)
      .filter(([, pins]) => pins.size > 1)
      .map(([repo, pins]) => `${repo}: ${Array.from(pins).sort().join(' | ')}`);

    expect(pinsByRepo.size).toBeGreaterThan(10);
    expect(uncommented).toEqual([]);
    expect(drifted).toEqual([]);
  });

  // The pin policy walks into composite actions too. upload-pages-artifact
  // v3.0.1 calls `actions/upload-artifact@v4` unpinned, so "Set up job"
  // rejected the whole Build Docs job before a step ran. v4.0.0 was the first
  // release to pin it; the SHA below is v5.0.0, which pins upload-artifact
  // v7.0.0 to match the version every other workflow here uses. On every bump,
  // re-read the upstream action.yml and confirm each nested `uses:` carries a
  // 40-character SHA.
  it('pins the Pages upload to a release whose own nested action is pinned', () => {
    const upload = job(workflow('.github/workflows/deploy-docs.yml'), 'build')
      .steps?.find(step => step.uses?.startsWith('actions/upload-pages-artifact@'));

    expect(upload?.uses).toBe(
      'actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9',
    );
  });

  // The pin policy walks into composite actions, and this repository cannot see
  // that far: `actions/upload-pages-artifact` v3 called `actions/upload-artifact@v4`
  // in its own action.yml, so "Set up job" rejected Build Docs for eight days
  // while every reference written here was pinned and CI stayed green. The gate
  // has to read the upstream definitions, so it runs as a workflow step.
  it('checks the pins of the actions our actions use', () => {
    const step = job(workflow('.github/workflows/ci.yml'), 'workflow-lint')
      .steps?.find(candidate => candidate.run?.includes('check-action-pins.mjs'));

    expect(step?.run).toContain('node scripts/check-action-pins.mjs');
  });

  it('cleans temporary npm credentials on every exit', () => {
    const release = read('scripts/release.mjs');

    expect(release).toContain("process.once('exit'");
    expect(release).toContain("cleanupNpmrc && existsSync('.npmrc')");
  });

  it('checks green source before releasing and publishes before git push', () => {
    const release = read('scripts/release.mjs');
    const serverRelease = read('.github/workflows/release-server.yml');
    const sourceSha = release.indexOf("runCapture('git rev-parse HEAD')");
    const localWait = release.indexOf('await waitForSuccessfulCi({');
    const sourceCheck = release.indexOf("runCapture('git status --porcelain')", localWait);
    const versionBump = release.indexOf('run(`npm version ${version}');
    const releasePreflight = release.indexOf("run('yarn release:preflight')");
    const releaseCommit = release.indexOf('run(`git commit -m "chore(release): ${version}"`)');
    const npmPublish = release.indexOf('await publishPackagePair({');
    const gitPush = release.indexOf("run('git push')");
    const gitTag = release.indexOf('run(`git tag ${gitTag}`)');
    const serverWait = serverRelease.indexOf('Wait for successful CI');
    const nugetPublish = serverRelease.indexOf('Publish NuGet packages');

    expect(sourceSha).toBeGreaterThan(-1);
    expect(localWait).toBeGreaterThan(sourceSha);
    expect(sourceCheck).toBeGreaterThan(localWait);
    expect(versionBump).toBeGreaterThan(sourceCheck);
    expect(releasePreflight).toBeGreaterThan(versionBump);
    expect(releaseCommit).toBeGreaterThan(releasePreflight);
    expect(npmPublish).toBeGreaterThan(releaseCommit);
    expect(gitTag).toBeGreaterThan(npmPublish);
    expect(gitPush).toBeGreaterThan(gitTag);
    expect(serverWait).toBeGreaterThan(-1);
    expect(serverWait).toBeLessThan(nugetPublish);
  });
});
