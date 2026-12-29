/**
 * Architectural enforcement: fast CI must retain the complete pipeline.
 *
 * The workflow deliberately spends more runner-minutes to shorten wall-clock
 * time. This test protects both sides of that contract: the dependency graph
 * and shard counts stay optimized, while every original command, diagnostic
 * artifact, and report step remains represented in its intended job.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

type WorkflowValue = boolean | number | string;

type Step = {
  name?: string;
  id?: string;
  run?: string;
  uses?: string;
  if?: string;
  'working-directory'?: string;
  env?: Record<string, WorkflowValue>;
  with?: Record<string, WorkflowValue>;
};

type MatrixEntry = {
  project: string;
  browser: string;
  shard: string;
};

type Job = {
  name?: string;
  needs?: string | string[];
  uses?: string;
  'runs-on'?: string;
  'timeout-minutes'?: number;
  if?: string;
  env?: Record<string, WorkflowValue>;
  with?: Record<string, WorkflowValue>;
  steps?: Step[];
  strategy?: {
    'fail-fast'?: boolean;
    matrix?: {
      shard?: string[];
      include?: MatrixEntry[];
    };
  };
};

type WorkflowInput = {
  description?: string;
  required?: boolean;
  default?: WorkflowValue;
  type?: string;
};

type Workflow = {
  name?: string;
  concurrency?: {
    group?: string;
    'cancel-in-progress'?: boolean | string;
  };
  on?: {
    workflow_call?: {
      inputs?: Record<string, WorkflowInput>;
    };
  };
  jobs: Record<string, Job>;
};

const root = resolve(__dirname, '../../..');

const readWorkflow = (path: string): Workflow =>
  parse(readFileSync(resolve(root, path), 'utf8')) as Workflow;

const ci = readWorkflow('.github/workflows/ci.yml');
const e2e = readWorkflow('.github/workflows/e2e.yml');

const getJob = (workflow: Workflow, id: string): Job => {
  const job = workflow.jobs[id];

  if (job === undefined) {
    throw new Error(`Missing workflow job: ${id}`);
  }

  return job;
};

const normalizeRun = (run: string): string =>
  run.replaceAll('\r\n', '\n').replace(/\n$/, '');

const normalizeStep = (step: Step): Step =>
  step.run === undefined ? step : { ...step, run: normalizeRun(step.run) };

const expectOrderedSteps = (
  jobId: string,
  job: Job,
  expected: Step[],
): void => {
  expect(
    (job.steps ?? []).map(normalizeStep),
    `${jobId} must retain its exact ordered step contract`,
  ).toEqual(expected);
};

const checkout: Step = {
  name: 'Checkout code',
  uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
};

const setupNodeDependencies: Step = {
  name: 'Setup Node.js and Dependencies',
  uses: './.github/actions/setup-node-deps',
};

const lintCachePaths =
  'node_modules/.cache/blok-eslint\nnode_modules/.cache/blok-lint.tsbuildinfo\n';

const buildArtifactPaths = [
  'dist/',
  'packages/react/dist/',
  'packages/vue/dist/',
  'packages/svelte/dist/',
  'packages/solid/dist/',
  'packages/angular/dist/',
  'test/playwright/fixtures/vendor/',
  'override-extension/payload/',
  '',
].join('\n');

const buildE2eFixturesRun = [
  'node scripts/build-react-vendor.mjs',
  'node scripts/build-vue-vendor.mjs',
  'node scripts/build-svelte-vendor.mjs',
  'node scripts/build-solid-vendor.mjs',
  'node scripts/build-angular-vendor.mjs',
  'node scripts/override/sync.mjs',
].join('\n');

const mergeReportRun = [
  'if [ -d ./all-blob-reports ] && [ -n "$(ls -A ./all-blob-reports 2>/dev/null)" ]; then',
  '  npx playwright merge-reports --reporter html ./all-blob-reports',
  'else',
  '  echo "No blob reports found (e2e tests were skipped or cancelled); nothing to merge."',
  'fi',
].join('\n');

const markBuildRun = [
  '# shellcheck disable=SC2086',
  'echo "BLOK_BUILT=true" >> $GITHUB_ENV',
].join('\n');

// Sized against the 20 concurrent jobs GitHub's free plan allows: one more
// shard costs ~45s of setup and a slot other jobs wait for.
const e2eMatrix: MatrixEntry[] = [
  { project: 'chromium', browser: 'chromium', shard: '1/2' },
  { project: 'chromium', browser: 'chromium', shard: '2/2' },
  { project: 'firefox', browser: 'firefox', shard: '1/2' },
  { project: 'firefox', browser: 'firefox', shard: '2/2' },
  { project: 'webkit', browser: 'webkit', shard: '1/2' },
  { project: 'webkit', browser: 'webkit', shard: '2/2' },
  { project: 'chromium-logic', browser: 'chromium', shard: '1/1' },
  { project: 'chromium-default', browser: 'chromium', shard: '1/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '2/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '3/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '4/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '5/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '6/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '7/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '8/9' },
  { project: 'chromium-default', browser: 'chromium', shard: '9/9' },
  { project: 'chromium-undo', browser: 'chromium', shard: '1/6' },
  { project: 'chromium-undo', browser: 'chromium', shard: '2/6' },
  { project: 'chromium-undo', browser: 'chromium', shard: '3/6' },
  { project: 'chromium-undo', browser: 'chromium', shard: '4/6' },
  { project: 'chromium-undo', browser: 'chromium', shard: '5/6' },
  { project: 'chromium-undo', browser: 'chromium', shard: '6/6' },
];

describe('CI critical-path law', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps every preserved CI job and cancellation setting', () => {
    const requiredJobs = [
      'i18n',
      'lint',
      'workflow-lint',
      'frontend-coverage',
      'docs-quality',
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
      'merge-reports',
      'storybook-tests',
      'visual-regression',
      'production-readiness',
    ];

    for (const id of requiredJobs) {
      expect(ci.jobs[id], `missing preserved CI job "${id}"`).toBeDefined();
    }

    // Only PR runs are cancelled. A main run cancelled mid-CodeQL uploads a
    // failed SARIF, and code scanning then reports CodeQL errors for main.
    expect(ci.concurrency).toEqual({
      group: '${{ github.workflow }}-${{ github.ref }}',
      'cancel-in-progress': "${{ github.event_name == 'pull_request' }}",
    });
  });

  it('bounds every job, so a hung one cannot hold the concurrency group for six hours', () => {
    const unbounded = [
      ...Object.entries(ci.jobs)
        // A reusable-workflow caller cannot take timeout-minutes; its called jobs carry it.
        .filter(([, job]) => job.uses === undefined)
        .map(([id, job]) => [`ci.${id}`, job] as const),
      ...Object.entries(e2e.jobs).map(([id, job]) => [`e2e.${id}`, job] as const),
    ]
      .filter(([, job]) => !(typeof job['timeout-minutes'] === 'number' && job['timeout-minutes'] > 0))
      .map(([id]) => id);

    expect(unbounded).toEqual([]);
  });

  it('retains the exact i18n and lint job contracts', () => {
    const i18n = getJob(ci, 'i18n');
    const lint = getJob(ci, 'lint');

    expect(i18n.name).toBe('i18n Check');
    expect(i18n['runs-on']).toBe('ubuntu-latest');
    expectOrderedSteps('ci.i18n', i18n, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Check translations',
        run: 'node scripts/i18n/check-translations.mjs',
      },
      {
        name: 'Check docs translations',
        run: 'node scripts/i18n/check-docs-translations.mjs',
      },
    ]);

    expect(lint.name).toBe('Lint');
    expect(lint['runs-on']).toBe('ubuntu-latest');
    expectOrderedSteps('ci.lint', lint, [
      checkout,
      setupNodeDependencies,
      // Not hashFiles('yarn.lock'): a release rewrites the workspace entries,
      // so every release linted cold and hit the job's time limit.
      {
        name: 'Hash installed dependencies',
        id: 'deps',
        run: 'echo "hash=$(node scripts/lockfile-deps-hash.mjs yarn.lock)" >> "$GITHUB_OUTPUT"',
      },
      {
        name: 'Restore lint cache',
        id: 'lint-cache',
        uses: 'actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
        with: {
          path: lintCachePaths,
          // v2: v1 caches are poisoned — ESLint's cache persists errored
          // per-file results keyed only on that file's own content, so errors
          // computed against broken types replay forever via restore-keys.
          key: "lint-v2-${{ runner.os }}-${{ steps.deps.outputs.hash }}-${{ hashFiles('eslint.config.mjs', 'tsconfig.json') }}-${{ github.sha }}",
          'restore-keys':
            "lint-v2-${{ runner.os }}-${{ steps.deps.outputs.hash }}-${{ hashFiles('eslint.config.mjs', 'tsconfig.json') }}-\n",
        },
      },
      // Not `yarn lint`: its cold path runs four ESLint workers, and they
      // exhaust the 16 GB runner's memory until the VM shuts down.
      {
        name: 'ESLint',
        id: 'eslint',
        run: 'node_modules/.bin/eslint . --concurrency=off --cache --cache-location node_modules/.cache/blok-eslint --cache-strategy content',
        env: { NODE_OPTIONS: '--max-old-space-size=12288' },
      },
      {
        name: 'TypeScript',
        if: "success() || steps.eslint.conclusion == 'failure'",
        run: 'node_modules/.bin/tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/blok-lint.tsbuildinfo',
        env: { NODE_OPTIONS: '--max-old-space-size=12288' },
      },
      {
        name: 'Save lint cache',
        // success() only: a red run's ESLint cache carries the error entries.
        if: "success() && steps.lint-cache.outputs.cache-hit != 'true'",
        uses: 'actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
        with: {
          path: lintCachePaths,
          key: '${{ steps.lint-cache.outputs.cache-primary-key }}',
        },
      },
      // After the cache save: tsc and ESLint do not read .svelte files.
      {
        name: 'Svelte types',
        if: "success() || steps.eslint.conclusion == 'failure'",
        run: 'yarn lint:svelte',
      },
      // The Solid 1 half needs `solid-js` to mean Solid 1, which root tsc cannot do.
      {
        name: 'Solid types',
        if: "success() || steps.eslint.conclusion == 'failure'",
        run: 'yarn lint:solid',
      },
      // The Rust server's conformance: here, so it takes no slot of the
      // 20-job cap, and after TypeScript, whose globs would sweep target/.
      {
        name: 'Cache Rust release build',
        uses: 'actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
        with: {
          path: ['~/.cargo/registry', '~/.cargo/git', 'packages/server/rust/target', ''].join('\n'),
          key: "rust-release-${{ runner.os }}-${{ hashFiles('packages/server/rust/Cargo.lock', 'packages/server/rust/rust-toolchain.toml') }}",
          'restore-keys': 'rust-release-${{ runner.os }}-',
        },
      },
      {
        name: 'Setup Go',
        uses: 'actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5',
        with: {
          'go-version-file': 'packages/server/go/go.mod',
          'cache-dependency-path': 'packages/server/go/go.sum',
        },
      },
      {
        name: 'Test Rust conformance',
        run: 'node scripts/test-server-conformance.mjs --target rust',
      },
      {
        name: 'Test journal interop between Go and Rust',
        run: 'node scripts/test-server-conformance.mjs --target interop-rust',
      },
    ]);
  });

  it('tests and formats the .NET server in parts, then merges their coverage', () => {
    const server = getJob(ci, 'server');
    const coverage = getJob(ci, 'server-coverage');
    const setupDotnet: Step = {
      name: 'Setup .NET',
      uses: 'actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73',
      with: {
        'dotnet-version': '10.0.x\n11.0.x\n',
      },
    };

    expect(server.name).toBe('Server (${{ matrix.part }})');
    expect(server.needs).toBeUndefined();
    expect(server['runs-on']).toBe('ubuntu-latest');
    expect(server['timeout-minutes']).toBeLessThanOrEqual(10);
    expectOrderedSteps('ci.server', server, [
      checkout,
      setupNodeDependencies,
      setupDotnet,
      // Build inside `dotnet test`: a separate build plus --no-build runs all
      // three test assemblies at once, and HostCollabTests' 10s socket
      // deadlines then time out on a 4-vCPU runner.
      {
        name: 'Test .NET server with coverage',
        run: [
          'rm -rf .server-test-results .server-coverage',
          'dotnet test packages/server/dotnet/Blok.Server.slnx \\',
          '  --configuration Release \\',
          '  --filter "${{ matrix.filter }}" \\',
          '  --collect:"Code Coverage;Format=Cobertura" \\',
          '  --settings packages/server/dotnet/coverage.runsettings \\',
          '  --results-directory .server-test-results',
        ].join('\n'),
      },
      {
        name: 'Upload .NET coverage part',
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'server-coverage-${{ strategy.job-index }}',
          path: '.server-test-results/**/*.cobertura.xml',
          'if-no-files-found': 'error',
          'include-hidden-files': true,
          'retention-days': 1,
        },
      },
      {
        name: 'Check .NET formatting',
        if: "matrix.format == 'true'",
        run: 'dotnet format packages/server/dotnet/Blok.Server.slnx --verify-no-changes',
      },
    ]);

    expect(coverage.name).toBe('Server Coverage');
    expect(coverage.needs).toEqual(['server']);
    expectOrderedSteps('ci.server-coverage', coverage, [
      checkout,
      setupNodeDependencies,
      setupDotnet,
      {
        name: 'Download .NET coverage parts',
        uses: 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
        with: {
          pattern: 'server-coverage-*',
          path: '.server-test-results',
        },
      },
      {
        name: 'Enforce .NET server coverage',
        run: [
          'dotnet tool restore',
          'dotnet reportgenerator \\',
          "  '-reports:.server-test-results/**/*.cobertura.xml' \\",
          "  '-targetdir:.server-coverage' \\",
          "  '-reporttypes:Cobertura;MarkdownSummaryGithub' \\",
          "  '-assemblyfilters:+Blok.Server*;-*.Tests'",
          'node scripts/check-server-coverage.mjs .server-coverage/Cobertura.xml',
          'cat .server-coverage/SummaryGithub.md >> "$GITHUB_STEP_SUMMARY"',
        ].join('\n'),
      },
    ]);
  });

  it('ships and conformance-tests the .NET server in parallel with the .NET tests', () => {
    const delivery = getJob(ci, 'server-delivery');

    expect(delivery.name).toBe('Server Delivery');
    expect(delivery.needs).toBeUndefined();
    expect(delivery['runs-on']).toBe('ubuntu-latest');
    expectOrderedSteps('ci.server-delivery', delivery, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Setup .NET',
        uses: 'actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73',
        with: {
          'dotnet-version': '10.0.x\n11.0.x\n',
        },
      },
      {
        name: 'Test packed .NET packages',
        // The MCP packages are checked in MCP Conformance, which has the minutes.
        run: 'node scripts/test-server-packages.mjs --packages server',
      },
      {
        name: 'Test C# conformance',
        run: 'node scripts/test-server-conformance.mjs --target csharp',
      },
      {
        name: 'Setup Go',
        uses: 'actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5',
        with: {
          'go-version-file': 'packages/server/go/go.mod',
          'cache-dependency-path': 'packages/server/go/go.sum',
        },
      },
      {
        name: 'Test journal interop between C# and Go',
        run: 'node scripts/test-server-conformance.mjs --target interop',
      },
      {
        name: 'Dry-run server artifacts',
        run: [
          'node scripts/publish-server.mjs --version 1.10.1 --dry-run',
          'node scripts/publish-server-go.mjs --version 1.10.1 --dry-run',
        ].join('\n'),
      },
      {
        name: 'Test server delivery wiring',
        run: [
          'yarn vitest run --project=unit \\',
          '  test/unit/server/bin.test.ts \\',
          '  test/unit/scripts/check-server-coverage.test.ts \\',
          '  test/unit/scripts/publish-server.test.ts \\',
          '  test/unit/scripts/publish-server-go.test.ts \\',
          '  test/unit/scripts/verify-docs-release.test.ts \\',
          '  test/unit/scripts/release-cli.test.ts \\',
          '  test/unit/architecture/server-release-wiring.test.ts \\',
          '  test/unit/architecture/server-go-delivery-law.test.ts \\',
          '  test/unit/architecture/server-quality-gates.test.ts \\',
          '  test/unit/architecture/ci-critical-path-law.test.ts \\',
          '  test/unit/architecture/package-metadata-law.test.ts',
        ].join('\n'),
      },
    ]);
  });

  // Waits for Server so it starts once the E2E shards have their slots: a
  // job started at t=0 holds a slot of the 20-job cap while shards queue.
  // `!cancelled()` keeps the MCP result when Server fails.
  it('runs MCP conformance for every target after Server, in parts under seven minutes', () => {
    const mcp = getJob(ci, 'mcp-conformance');

    expect(mcp.name).toBe('MCP Conformance (${{ matrix.part }})');
    expect(mcp.needs).toEqual(['server']);
    expect(mcp.if).toBe('${{ !cancelled() }}');
    expect(mcp['runs-on']).toBe('ubuntu-latest');
    expect(mcp['timeout-minutes']).toBe(10);
    expect(mcp.strategy?.['fail-fast']).toBe(false);
    expect(mcp.strategy?.matrix?.include).toEqual([
      { part: 'node', target: 'node', suites: '' },
      { part: 'go 1/3', target: 'go', suites: '--suite live' },
      { part: 'go 2/3', target: 'go', suites: '--suite embed' },
      { part: 'go 3/3', target: 'go', suites: '--suite protocol --suite tool-args --suite corpus --suite files-source --suite endpoint-source --suite cli --suite http --suite approvals --suite tickets --suite pages --suite handles --suite handles-shared --suite shutdown --suite timeouts' },
      { part: 'rust 1/3', target: 'rust', suites: '--suite live' },
      { part: 'rust 2/3', target: 'rust', suites: '--suite embed' },
      { part: 'rust 3/3', target: 'rust', suites: '--suite protocol --suite tool-args --suite corpus --suite files-source --suite endpoint-source --suite cli --suite http --suite approvals --suite tickets --suite pages --suite handles --suite handles-shared --suite shutdown --suite timeouts' },
      { part: 'csharp 1/5', target: 'csharp', suites: '--suite live' },
      { part: 'csharp 2/5', target: 'csharp', suites: '--suite corpus --suite tool-args --suite handles --suite pages' },
      { part: 'csharp 3/5', target: 'csharp', suites: '--suite protocol --suite tickets --suite approvals --suite http' },
      { part: 'csharp 4/5', target: 'csharp', suites: '--suite embed --suite handles-shared' },
      { part: 'csharp 5/5', target: 'csharp', suites: '--suite shutdown --suite cli --suite timeouts --suite files-source --suite endpoint-source' },
    ]);
    expectOrderedSteps('ci.mcp-conformance', mcp, [
      checkout,
      setupNodeDependencies,
      // The live suite's sync host is the Go conformance build, for every target.
      {
        name: 'Setup Go',
        uses: 'actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5',
        with: {
          'go-version-file': 'packages/server/go/go.mod',
          'cache-dependency-path': 'packages/server/go/go.sum',
        },
      },
      {
        name: 'Setup .NET',
        if: "matrix.target == 'csharp'",
        uses: 'actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73',
        with: {
          'dotnet-version': '10.0.x\n11.0.x\n',
        },
      },
      // Its own key: Lint's cache never built blok-mcp, and it saves only on a miss.
      {
        name: 'Cache Rust MCP release build',
        if: "matrix.target == 'rust'",
        uses: 'actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
        with: {
          path: ['~/.cargo/registry', '~/.cargo/git', 'packages/server/rust/target', ''].join('\n'),
          key: "rust-mcp-release-${{ runner.os }}-${{ hashFiles('packages/server/rust/Cargo.lock', 'packages/server/rust/rust-toolchain.toml') }}",
          'restore-keys': 'rust-mcp-release-${{ runner.os }}-\nrust-release-${{ runner.os }}-\n',
        },
      },
      {
        name: 'Test MCP conformance',
        run: 'node scripts/test-mcp-conformance.mjs --target ${{ matrix.target }} ${{ matrix.suites }}',
      },
      {
        name: 'Test packed MCP NuGets',
        if: "matrix.part == 'csharp 3/5'",
        run: 'node scripts/test-server-packages.mjs --packages mcp',
      },
    ]);
    // A step gated on a part name that no longer exists is skipped without a word.
    const parts = (mcp.strategy?.matrix?.include ?? []).map((entry) => (entry as Record<string, unknown>).part);
    for (const step of mcp.steps ?? []) {
      for (const [, part] of String(step.if ?? '').matchAll(/matrix\.part == '([^']+)'/g)) {
        expect(parts, step.name).toContain(part);
      }
    }
  });

  // The Go gates ride in Server Security, so they take no extra job slot under
  // the 20-job cap. The container image (Workflow Lint) and Go conformance
  // (Validate Spec File Coverage) moved out to make room.
  it('formats, vets, tests and audits the Go server beside the security scans', () => {
    const security = getJob(ci, 'server-security');
    const steps = (security.steps ?? []).map(normalizeStep);
    const goStart = steps.findIndex((step) => step.name === 'Setup Node.js and Dependencies');

    expect(security.name).toBe('Server Security');
    expect(security.needs).toBeUndefined();
    expect(steps.slice(0, goStart).map((step) => step.name)).toEqual([
      'Checkout full history',
      'Setup .NET',
      'Audit NuGet dependencies',
      'Scan committed secrets',
      'Scan repository vulnerabilities and configuration',
    ]);
    expect(steps.slice(goStart)).toEqual([
      setupNodeDependencies,
      {
        name: 'Setup Go',
        uses: 'actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5',
        with: {
          'go-version-file': 'packages/server/go/go.mod',
          'cache-dependency-path': 'packages/server/go/go.sum',
        },
      },
      {
        name: 'Check Go formatting',
        run: [
          'unformatted="$(gofmt -l packages/server/go test/fixtures/go-server-consumer)"',
          'if [ -n "$unformatted" ]; then',
          '  echo "$unformatted"',
          '  exit 1',
          'fi',
        ].join('\n'),
      },
      {
        name: 'Vet Go server',
        'working-directory': 'packages/server/go',
        run: 'go vet ./...',
      },
      {
        name: 'Audit Go dependencies',
        'working-directory': 'packages/server/go',
        run: 'go run golang.org/x/vuln/cmd/govulncheck@v1.9.0 ./...',
      },
      {
        name: 'Test Go server with coverage',
        'working-directory': 'packages/server/go',
        run: [
          'go test -p 3 -covermode=atomic -coverprofile="$RUNNER_TEMP/go-coverage.out" ./...',
          'go tool cover -func="$RUNNER_TEMP/go-coverage.out" | tail -n 1',
          'node ../../../scripts/check-server-coverage.mjs --go "$RUNNER_TEMP/go-coverage.out"',
        ].join('\n'),
      },
      {
        name: 'Test Go module consumer and release build',
        run: 'node scripts/test-server-go-module.mjs',
      },
    ]);
  });

  it('runs five unit-only coverage shards without waiting for the build', () => {
    const unit = getJob(ci, 'unit-tests');

    expect(unit.name).toBe('Unit Tests (${{ matrix.shard }})');
    expect(unit.needs).toBeUndefined();
    expect(unit['runs-on']).toBe('ubuntu-latest');
    expect(unit.strategy).toEqual({
      'fail-fast': false,
      matrix: { shard: ['1/5', '2/5', '3/5', '4/5', '5/5'] },
    });
    expectOrderedSteps('ci.unit-tests', unit, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Build CLI',
        run: 'yarn build:cli',
      },
      {
        name: 'Build MCP',
        run: 'yarn build:mcp',
      },
      {
        name: 'Run Unit Tests with coverage',
        env: { BLOK_UNIT_WITHOUT_DIST: '1' },
        run: [
          'yarn vitest run --coverage --project=unit \\',
          '  --shard=${{ matrix.shard }} \\',
          '  --reporter=default \\',
          '  --reporter=blob \\',
          '  --coverage.reporter=json \\',
          '  --coverage.thresholds.statements=0 \\',
          '  --coverage.thresholds.lines=0 \\',
          '  --coverage.thresholds.functions=0 \\',
          '  --coverage.thresholds.branches=0',
        ].join('\n'),
      },
      {
        name: 'Upload frontend coverage shard',
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'frontend-coverage-${{ strategy.job-index }}',
          path: '.vitest/blob/',
          'if-no-files-found': 'error',
          'include-hidden-files': true,
          'retention-days': 1,
        },
      },
    ]);
  });

  it('keeps every test/unit/build file out of the unit shards, which start before dist exists', () => {
    const distTests = /const DIST_TESTS = \[([^\]]*)\]/.exec(readFileSync(resolve(root, 'vitest.config.ts'), 'utf8'))?.[1] ?? '';
    const entries = [...distTests.matchAll(/'([^']+)'/g)].map(([, entry]) => entry);
    const buildTests = readdirSync(resolve(root, 'test/unit/build'))
      .filter((name) => name.endsWith('.test.ts'))
      .map((name) => `test/unit/build/${name}`);
    const covered = (file: string): boolean => entries.some((entry) => entry === file
      || (entry.endsWith('/**') && file.startsWith(entry.slice(0, -2))));

    expect(buildTests.filter((file) => !covered(file))).toEqual([]);
  });

  // Same flags on every Rust build step, or each one rebuilds the crates.
  const rustBuildEnv = { CARGO_INCREMENTAL: '0' };
  const rustTestEnv = { ...rustBuildEnv, CARGO_PROFILE_TEST_DEBUG: 'line-tables-only' };
  const NEXTEST_VERSION = '0.9.148';
  const NEXTEST_SHA256 = '223ba936714cc861a9cdedad5a8eb664dfdd69d6fbdf6cea6aa8184f523290dc';

  it('runs unsharded workspace suites and the dist-reading unit tests after build', () => {
    const workspace = getJob(ci, 'workspace-unit-tests');
    const distTests = /const DIST_TESTS = \[([^\]]*)\]/.exec(readFileSync(resolve(root, 'vitest.config.ts'), 'utf8'))?.[1] ?? '';
    const distRun = workspace.steps?.find((step) => step.name === 'Run dist unit tests')?.run ?? '';

    // The unit shards skip these files, so they run here or nowhere.
    for (const [, file] of distTests.matchAll(/'([^']+)'/g)) {
      expect(distRun, `${file} is skipped by the unit shards and must run here`).toContain(
        file.startsWith('test/unit/build/') ? 'test/unit/build/' : file,
      );
    }

    expect(workspace.name).toBe('Workspace Unit Tests');
    expect(workspace.needs).toEqual(['build']);
    expect(workspace['runs-on']).toBe('ubuntu-latest');
    expectOrderedSteps('ci.workspace-unit-tests', workspace, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Download Build Artifacts',
        uses: 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
        with: {
          name: 'dist',
          path: '.',
        },
      },
      {
        name: 'Build CLI',
        run: 'yarn build:cli',
      },
      {
        name: 'Build MCP',
        run: 'yarn build:mcp',
      },
      {
        name: 'Run Angular Unit Tests',
        run: 'yarn test:angular',
      },
      {
        name: 'Run @bloklabs/react Unit Tests',
        run: 'yarn workspace @bloklabs/react test',
      },
      {
        name: 'Run @bloklabs/vue View Tests',
        run: 'yarn vitest run --config packages/vue/vitest.config.ts',
      },
      {
        name: 'Run @bloklabs/svelte Unit Tests',
        run: 'yarn workspace @bloklabs/svelte test',
      },
      {
        name: 'Run @bloklabs/solid Unit Tests',
        run: 'yarn workspace @bloklabs/solid test',
      },
      {
        name: 'Run @bloklabs/presets Unit Tests',
        run: 'yarn workspace @bloklabs/presets test',
      },
      {
        name: 'Run @bloklabs/server Unit Tests',
        run: 'yarn workspace @bloklabs/server test',
      },
      // One path per vitest run: several paths in one run can silently drop one.
      {
        name: 'Run dist unit tests',
        run: [
          'yarn vitest run --project=unit test/unit/build/',
          'yarn vitest run --project=unit test/unit/architecture/react-fixture-import-map-law.test.ts',
        ].join('\n'),
      },
    ]);
  });

  // Beside the workspace suites, not after them: together they ran into the
  // 10 min limit with nothing wrong in the code.
  it('runs the Rust server gates in their own job', () => {
    const rust = getJob(ci, 'rust-server');

    expect(rust.name).toBe('Rust Server');
    // The jobs that start at once already fill the 20-job cap.
    expect(rust.needs).toEqual(['build']);
    expect(rust['runs-on']).toBe('ubuntu-latest');
    // Incremental data was most of the cached target and is never reused.
    expect(rust.env).toEqual({ CARGO_INCREMENTAL: 0 });
    expectOrderedSteps('ci.rust-server', rust, [
      checkout,
      // A blok-yjs test replays its updates through yjs in Node.
      setupNodeDependencies,
      {
        name: 'Cache Rust build',
        uses: 'actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
        with: {
          path: ['~/.cargo/registry', '~/.cargo/git', 'packages/server/rust/target', ''].join('\n'),
          key: "rust-v3-${{ runner.os }}-${{ hashFiles('packages/server/rust/Cargo.lock', 'packages/server/rust/Cargo.toml', 'packages/server/rust/rust-toolchain.toml') }}",
          'restore-keys': 'rust-v3-${{ runner.os }}-',
        },
      },
      {
        name: 'Check Rust formatting',
        'working-directory': 'packages/server/rust',
        run: 'cargo fmt --check',
      },
      {
        name: 'Lint Rust server',
        'working-directory': 'packages/server/rust',
        env: rustBuildEnv,
        run: 'cargo clippy --locked --all-targets -- -D warnings',
      },
      {
        name: 'Install cargo-nextest',
        run: [
          'curl --fail --silent --show-error --location --output "$RUNNER_TEMP/nextest.tar.gz" \\',
          `  https://github.com/nextest-rs/nextest/releases/download/cargo-nextest-${NEXTEST_VERSION}/cargo-nextest-${NEXTEST_VERSION}-x86_64-unknown-linux-gnu.tar.gz`,
          `echo "${NEXTEST_SHA256}  $RUNNER_TEMP/nextest.tar.gz" | sha256sum --check`,
          'tar -xzf "$RUNNER_TEMP/nextest.tar.gz" -C ~/.cargo/bin',
        ].join('\n'),
      },
      // nextest runs every test binary at once.
      {
        name: 'Test Rust server',
        'working-directory': 'packages/server/rust',
        env: rustTestEnv,
        run: 'cargo nextest run --locked --workspace',
      },
      // nextest skips doc tests, so they run here.
      {
        name: 'Test Rust doc examples',
        'working-directory': 'packages/server/rust',
        env: rustTestEnv,
        run: 'cargo test --locked --workspace --doc',
      },
    ]);
  });

  it('merges shard coverage and keeps CodeQL dependency-free', () => {
    const coverage = getJob(ci, 'frontend-coverage');
    const codeql = getJob(ci, 'codeql');

    expect(coverage.needs).toEqual(['unit-tests']);
    expectOrderedSteps('ci.frontend-coverage', coverage, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Download frontend coverage shards',
        uses: 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
        with: {
          pattern: 'frontend-coverage-*',
          path: '.vitest/blob',
          'merge-multiple': true,
        },
      },
      {
        name: 'Merge frontend coverage',
        run: 'yarn vitest --merge-reports=.vitest/blob --coverage --reporter=default',
      },
      {
        name: 'Upload coverage diagnostics',
        if: 'failure()',
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'frontend-coverage',
          path: 'coverage/',
          'if-no-files-found': 'ignore',
          'retention-days': 3,
        },
      },
    ]);
    expect(codeql.steps).not.toContainEqual(setupNodeDependencies);
  });

  it('retains the exact spec-coverage and build job contracts', () => {
    const coverage = getJob(ci, 'validate-spec-coverage');
    const build = getJob(ci, 'build');

    expect(coverage.name).toBe('Validate Spec File Coverage');
    expect(coverage['runs-on']).toBe('ubuntu-latest');
    // About twice its longest green run since it gained Go conformance (159s).
    expect(coverage['timeout-minutes']).toBe(6);
    expectOrderedSteps('ci.validate-spec-coverage', coverage, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Validate all spec files match a Playwright project',
        env: {
          BLOK_VISUAL: '1',
        },
        run: 'yarn validate:spec-coverage',
      },
      {
        name: 'Validate test categories',
        run: 'yarn e2e:validate-categories',
      },
      // Here, not in Server Security: this job is done in a minute, and the Go
      // unit tests fill Server Security.
      {
        name: 'Setup Go',
        uses: 'actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5',
        with: {
          'go-version-file': 'packages/server/go/go.mod',
          'cache-dependency-path': 'packages/server/go/go.sum',
        },
      },
      {
        name: 'Test Go conformance',
        run: 'node scripts/test-server-conformance.mjs --target go',
      },
    ]);

    expect(build.name).toBe('Build');
    expect(build.needs).toBeUndefined();
    expect(build['runs-on']).toBe('ubuntu-latest');
    expectOrderedSteps('ci.build', build, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Build',
        run: 'yarn build',
      },
      {
        name: 'Build E2E fixtures',
        run: buildE2eFixturesRun,
      },
      {
        name: 'Upload build artifacts',
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'dist',
          path: buildArtifactPaths,
          'retention-days': 1,
        },
      },
    ]);
  });

  it('prepares every E2E browser independently of build', () => {
    const installer = getJob(ci, 'install-browsers');

    expect(installer.name).toBe('Install Browsers');
    expect(installer.needs).toBeUndefined();
    expect(installer['runs-on']).toBe('ubuntu-latest');
    expect(installer['timeout-minutes']).toBe(10);
    expectOrderedSteps('ci.install-browsers', installer, [
      checkout,
      {
        name: 'Setup Node.js and Dependencies',
        uses: './.github/actions/setup-node-deps',
      },
      {
        name: 'Setup Playwright Browsers',
        uses: './.github/actions/setup-playwright-browsers',
        // Fills the apt .deb cache that every E2E shard restores.
        with: { browsers: 'chromium firefox webkit', 'os-deps': 'cache' },
      },
    ]);
  });

  it('fans out the exact balanced E2E caller matrix after both prerequisites', () => {
    const caller = getJob(ci, 'e2e-tests');

    expect(caller.name).toBe('E2E Tests');
    expect(caller.needs).toEqual(['build', 'install-browsers']);
    expect(caller.strategy).toEqual({
      'fail-fast': false,
      matrix: { include: e2eMatrix },
    });
    expect(caller.uses).toBe('./.github/workflows/e2e.yml');
    expect(caller.with).toEqual({
      'artifact-name': 'dist',
      project: '${{ matrix.project }}',
      browser: '${{ matrix.browser }}',
      shard: '${{ matrix.shard }}',
      'artifact-index': '${{ strategy.job-index }}',
    });
  });

  it('retains the exact Storybook job contract', () => {
    const storybook = getJob(ci, 'storybook-tests');

    expect(storybook.name).toBe('Storybook Tests');
    expect(storybook['runs-on']).toBe('ubuntu-latest');
    expect(storybook['timeout-minutes']).toBe(15);
    expectOrderedSteps('ci.storybook-tests', storybook, [
      checkout,
      {
        name: 'Setup Node.js and Dependencies',
        uses: './.github/actions/setup-node-deps',
      },
      {
        name: 'Setup Playwright Browsers',
        uses: './.github/actions/setup-playwright-browsers',
        with: {
          browsers: 'chromium',
          'cache-key-prefix': 'playwright-storybook',
        },
      },
      {
        name: 'Run Storybook Tests',
        run: 'yarn storybook:test',
      },
    ]);
  });

  it('retains the exact PR report merge contract after every E2E shard', () => {
    const merge = getJob(ci, 'merge-reports');

    expect(merge.name).toBe('Merge E2E Reports');
    expect(merge.if).toBe(
      "${{ !cancelled() && github.ref != 'refs/heads/main' }}",
    );
    expect(merge.needs).toEqual(['e2e-tests']);
    expect(merge['runs-on']).toBe('ubuntu-latest');
    expectOrderedSteps('ci.merge-reports', merge, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Download all blob reports',
        uses: 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
        with: {
          path: 'all-blob-reports',
          pattern: 'blob-report-*',
          'merge-multiple': true,
        },
      },
      {
        name: 'Merge into unified HTML report',
        run: mergeReportRun,
      },
      {
        name: 'Upload unified HTML report',
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'playwright-report',
          path: 'playwright-report',
          'retention-days': 14,
        },
      },
    ]);
  });

  it('defines the exact reusable shard input contract', () => {
    const inputs = e2e.on?.workflow_call?.inputs;

    expect(inputs).toEqual({
      'artifact-name': {
        description: 'Name of the build artifact to download',
        required: false,
        default: 'dist',
        type: 'string',
      },
      project: {
        description: 'Playwright project to run',
        required: true,
        type: 'string',
      },
      browser: {
        description: 'Browser cache and OS dependencies required by the project',
        required: true,
        type: 'string',
      },
      shard: {
        description: 'Shard fraction i/n, balanced by scripts/e2e-shard-list.mjs',
        required: true,
        type: 'string',
      },
      'artifact-index': {
        description: 'Unique matrix index for diagnostic artifact names',
        required: true,
        type: 'number',
      },
    });
  });

  it('runs one exact reusable E2E shard with complete diagnostics', () => {
    const shard = getJob(e2e, 'e2e-tests');

    expect(e2e.name).toBe('E2E Test Shard');
    expect(Object.keys(e2e.jobs)).toEqual(['e2e-tests']);
    expect(shard.name).toBe('E2E (${{ inputs.project }} ${{ inputs.shard }})');
    expect(shard['runs-on']).toBe('ubuntu-latest');
    expect(shard['timeout-minutes']).toBe(15);
    expectOrderedSteps('e2e.e2e-tests', shard, [
      checkout,
      setupNodeDependencies,
      {
        name: 'Download Build Artifacts',
        uses: 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
        with: {
          name: '${{ inputs.artifact-name }}',
          path: '.',
        },
      },
      {
        name: 'Mark Build as Available',
        run: markBuildRun,
      },
      {
        name: 'Restore Playwright Browsers',
        uses: './.github/actions/setup-playwright-browsers',
        with: {
          browsers: '${{ inputs.browser }}',
          download: 'false',
        },
      },
      // Not Playwright's --shard: it takes contiguous runs of tests, so one
      // slow folder piles into one shard.
      {
        name: "Pick this shard's spec files",
        run: 'node scripts/e2e-shard-list.mjs --project ${{ inputs.project }} --shard ${{ inputs.shard }} --out e2e-shard-files.txt',
      },
      {
        name: 'Run E2E Tests',
        run: 'yarn playwright test --project=${{ inputs.project }} --test-list=e2e-shard-files.txt',
      },
      {
        name: 'Upload E2E Test Results',
        if: 'failure()',
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'playwright-results-${{ inputs.project }}-${{ inputs.artifact-index }}',
          path: 'test-results/',
          'retention-days': 3,
        },
      },
      {
        name: 'Upload Blob Report',
        if: "always() && github.ref != 'refs/heads/main'",
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'blob-report-${{ inputs.project }}-${{ inputs.artifact-index }}',
          path: 'blob-report/',
          'retention-days': 1,
        },
      },
    ]);
  });
});

type CompositeAction = {
  inputs?: Record<string, WorkflowInput>;
  runs: { using: string; steps: Step[] };
};

const browserAction = parse(
  readFileSync(resolve(root, '.github/actions/setup-playwright-browsers/action.yml'), 'utf8'),
) as CompositeAction;

const actionStep = (id: string): Step => {
  const step = browserAction.runs.steps.find((candidate) => candidate.id === id);

  if (step === undefined) {
    throw new Error(`Missing setup-playwright-browsers step: ${id}`);
  }

  return step;
};

const stepIndex = (predicate: (step: Step) => boolean): number =>
  browserAction.runs.steps.findIndex(predicate);

// Shards must take .debs from actions/cache: the apt mirror can stall for
// minutes on a runner where the cache stays fast.
describe('Playwright OS-deps apt cache law', () => {
  it('seeds the apt archive from the cache before any step installs OS deps', () => {
    const restore = stepIndex((step) => step.id === 'apt-cache');
    const seed = stepIndex((step) => step.id === 'apt-seed');
    const firstAptInstall = stepIndex(
      (step) =>
        step.run !== undefined &&
        (step.run.includes('install-deps') ||
          step.run.includes('--with-deps') ||
          step.run.includes('install-os-deps.sh')),
    );

    expect(restore).toBeGreaterThanOrEqual(0);
    expect(seed).toBeGreaterThan(restore);
    expect(firstAptInstall).toBeGreaterThan(seed);
    expect(actionStep('apt-cache').uses).toBe(
      'actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
    );
    expect(actionStep('apt-cache').if).toBe("inputs.os-deps != 'false'");
  });

  it('keys the cache on the image and Playwright version, with fallbacks across both', () => {
    const key = actionStep('apt-key').run ?? '';
    const restore = actionStep('apt-cache').with ?? {};

    expect(key).toContain('steps.pw.outputs.version');
    expect(key).toContain('ImageVersion');
    expect(key).toContain('/etc/os-release');
    expect(restore.key).toBe('${{ steps.apt-key.outputs.key }}');
    expect(restore['restore-keys']).toBe(
      '${{ steps.apt-key.outputs.prefix }}\n${{ steps.apt-key.outputs.base }}\n',
    );
  });

  // install-deps always runs apt-get update, which waits about 20s per index
  // when the mirror's DNS fails. The script skips update when it can.
  it('installs OS deps through the no-update fast path, never install-deps or --with-deps', () => {
    const osDeps = browserAction.runs.steps.find(
      (step) => step.name === 'Install Browser OS Dependencies',
    );
    const browsers = browserAction.runs.steps.find(
      (step) => step.name === 'Install Playwright Browsers',
    );

    expect(osDeps?.run).toBe(
      'bash "${{ github.action_path }}/install-os-deps.sh" ${{ inputs.browsers }}',
    );
    expect(osDeps?.if).toBe("inputs.os-deps == 'true'");
    expect(browsers?.run).toBe('npx playwright install ${{ inputs.browsers }}');
    // An HTTP timeout does not bound a DNS failure.
    expect(browserAction.runs.steps.some((step) => step.id === 'apt-timeouts')).toBe(false);
  });

  it('saves the cache only from the warming job, only after the warm step proved it', () => {
    const warm = actionStep('apt-warm');
    const save = browserAction.runs.steps.find((step) =>
      step.uses?.startsWith('actions/cache/save@'),
    );

    expect(warm.if).toBe(
      "inputs.os-deps == 'cache' && steps.apt-cache.outputs.cache-hit != 'true'",
    );
    // A slow mirror here must not hold back every E2E shard.
    expect(warm.run).toContain('timeout 120 npx playwright install-deps');
    expect(save?.uses).toBe('actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9');
    expect(save?.if).toBe("steps.apt-warm.outputs.save == 'true'");
    expect(save?.with?.key).toBe('${{ steps.apt-key.outputs.key }}');
  });
});
