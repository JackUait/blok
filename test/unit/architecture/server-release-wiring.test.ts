import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const repoRoot = resolve(__dirname, '../../..');

const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf-8');

const readJson = <T>(path: string): T => JSON.parse(read(path)) as T;

const SERVER_NPM_NAME = '@bloklabs/server';
const SERVER_GPR_NAME = '@dodopizza/blok-server';
const SERVER_MANIFEST = 'packages/server/package.json';
const RELEASE_WORKFLOW = '.github/workflows/release-server.yml';
const SETUP_NODE_ACTION = '.github/actions/setup-node-deps/action.yml';
const CHECKOUT_ACTION = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const SETUP_DOTNET_ACTION = 'actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73';
const BUILDX_ACTION = 'docker/setup-buildx-action@';
const QEMU_ACTION = 'docker/setup-qemu-action@';
const LOGIN_ACTION = 'docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550';
const NUGET_LOGIN_ACTION = 'NuGet/login@8d196754b4036150537f80ac539e15c2f1028841';
const SETUP_NODE_ACTION_SHA = 'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1';
const PUBLIC_PUBLISH_STEP = 'Publish NuGet packages';
const MIRROR_STEP = 'Mirror NuGet packages to the dodopizza feed';
const PREFLIGHT_STEP = 'Require a working dodopizza mirror token';
const DODO_NUGET_FEED = 'https://nuget.pkg.github.com/dodopizza/index.json';
const DODO_NUGET_DOWNLOAD = 'https://nuget.pkg.github.com/dodopizza/download';
// Measured against the live registry: the feed index answers 200 to ANY
// syntactically valid credentials, and a package path the org does not hold
// answers 404 before it ever checks the token. Neither can tell a live token
// from a revoked one, so the preflight probes the REST package list instead.
const DODO_PACKAGES_API =
  'https://api.github.com/orgs/dodopizza/packages?package_type=nuget&per_page=1';
const SERVER_ARCHIVES = [
  'blok-server_darwin_amd64.tar.gz',
  'blok-server_darwin_arm64.tar.gz',
  'blok-server_linux_amd64.tar.gz',
  'blok-server_linux_arm64.tar.gz',
  'blok-server_linux_musl_amd64.tar.gz',
  'blok-server_linux_musl_arm64.tar.gz',
  'blok-server_windows_amd64.zip',
  'blok-server_windows_arm64.zip',
];

type FamilyEntry = {
  npmName: string;
  gprName: string;
  manifestPath: string;
  packDir: string;
};

type WorkflowStep = {
  if?: string;
  id?: string;
  env?: Record<string, string>;
  name?: string;
  run?: string;
  uses?: string;
  with?: Record<string, boolean | string | number>;
};

type CompositeAction = {
  inputs?: Record<string, { default?: string }>;
  runs?: { steps?: WorkflowStep[] };
};

type Workflow = {
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  on?: {
    push?: { tags?: string[] };
    workflow_dispatch?: { inputs?: Record<string, { required?: boolean }> };
  };
  jobs: Record<string, {
    if?: string;
    env?: Record<string, string>;
    permissions?: Record<string, string>;
    steps?: WorkflowStep[];
  }>;
};

const loadFamily = async (): Promise<FamilyEntry[]> => {
  const { FAMILY } = (await import('../../../scripts/release-manifest.mjs')) as {
    FAMILY: FamilyEntry[];
  };

  return FAMILY;
};

const extractArrayLiteral = (source: string, constName: string): string => {
  const start = source.indexOf(`${constName} = [`);

  expect(start, `${constName} is not declared as an array literal`).toBeGreaterThan(-1);

  const end = source.indexOf('];', start);

  expect(end, `${constName} has no closing bracket`).toBeGreaterThan(start);

  return source.slice(start, end);
};

describe('server release wiring', () => {
  it('stamps and publishes the npm wrapper through every explicit family list', async () => {
    const manifests = extractArrayLiteral(read('scripts/release.mjs'), 'WORKSPACE_MANIFESTS');

    expect(manifests).toContain(`'${SERVER_MANIFEST}'`);

    const family = await loadFamily();
    const entry = family.find((item) => item.npmName === SERVER_NPM_NAME);

    expect(entry).toEqual({
      npmName: SERVER_NPM_NAME,
      gprName: SERVER_GPR_NAME,
      manifestPath: SERVER_MANIFEST,
      packDir: 'packages/server',
    });

    const metadataLaw = read('test/unit/architecture/package-metadata-law.test.ts');
    const mirrorTest = read('test/unit/scripts/release-manifest.test.ts');
    const docsVerifier = read('scripts/verify-docs-release.mjs');

    expect(metadataLaw).toContain(`name: '${SERVER_NPM_NAME}'`);
    expect(mirrorTest).toContain(`'${SERVER_NPM_NAME}'`);
    expect(docsVerifier).toContain(`name: '${SERVER_NPM_NAME}'`);
  });

  /**
   * The package shipped only `bin/` until the ticket signer landed, and the law
   * here used to pin that. Now that it publishes JavaScript, the invariant is
   * the opposite one: everything `exports` points at has to be produced by a
   * build the release actually runs. `release.mjs` runs `build-all.mjs` before
   * packing, so a package that ships `dist` and is missing from that graph
   * publishes an exports map aimed at files nobody built.
   */
  it('builds every JavaScript file it ships', async () => {
    const { buildTasks } = (await import('../../../scripts/build-all.mjs')) as {
      buildTasks: (opts?: { mode?: string; withCli?: boolean }) => { name: string }[];
    };
    const tasks = new Set(buildTasks({ withCli: true }).map((task) => task.name));
    const manifest = readJson<{
      scripts?: Record<string, string>;
      files?: string[];
      exports?: Record<string, Record<string, string> | string>;
    }>(SERVER_MANIFEST);

    expect(manifest.files).toContain('dist');
    expect(manifest.scripts?.build).toBeTypeOf('string');
    expect(tasks.has('server')).toBe(true);

    const targets = Object.values(manifest.exports ?? {})
      .flatMap((entry) => (typeof entry === 'string' ? [entry] : Object.values(entry)))
      .filter((target) => target.startsWith('./dist/'));

    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      expect(
        manifest.files?.some((included) => target.startsWith(`./${included}/`)),
        `${target} is not covered by "files"`
      ).toBe(true);
    }
  });

  // The signer must agree with the C# verifier, and the only thing that proves
  // it is the fixture both read. Its suite has to run in CI for that to count.
  it('runs the ticket signer suite in CI', () => {
    const workflow = parse(read('.github/workflows/ci.yml')) as Workflow;
    const steps = Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);

    expect(steps.some((step) => step.run === `yarn workspace ${SERVER_NPM_NAME} test`)).toBe(true);
  });

  /**
   * The runtime was once deleted for being an artifact nothing loaded. It is
   * back because Blok.Server.Documents runs it, so what has to hold now is not
   * its absence but that a consumer still reads it — an embedded resource
   * nobody loads is dead weight in every consumer's package.
   */
  it('ships the generated JavaScript runtime only with a consumer that loads it', () => {
    const csproj = read('packages/server/dotnet/Blok.Server/Blok.Server.csproj');
    const runtime = read('packages/server/dotnet/Blok.Server/Runtime/JintBlokRuntime.cs');
    const converter = read('packages/server/dotnet/Blok.Server/Documents/BlokDocumentConverter.cs');

    expect(csproj).toContain('<EmbeddedResource Include="Generated/blok-server-runtime.js"');
    expect(csproj).toContain('LogicalName="Blok.Server.Runtime.blok-server-runtime.js"');
    expect(runtime).toContain('Blok.Server.Runtime.blok-server-runtime.js');
    expect(converter).toContain('IBlokRuntime');
    expect(read('scripts/build-all.mjs')).toContain('node scripts/build-server-runtime.mjs');
  });

  it('keeps the server package on the family version', () => {
    const root = readJson<{ version: string }>('package.json');
    const server = readJson<{ version: string }>(SERVER_MANIFEST);

    expect(server.version).toBe(root.version);
  });

  it('keeps every Node, C# and Go server gate in final CI', () => {
    const workflow = parse(read('.github/workflows/ci.yml')) as Workflow;
    const jobs = [workflow.jobs.server, workflow.jobs['server-delivery']];
    const steps = [
      ...jobs,
      workflow.jobs['server-coverage'],
      workflow.jobs['server-security'],
      workflow.jobs['validate-spec-coverage'],
    ]
      .flatMap((job) => job?.steps ?? []);
    const runs = steps.map((step) => step.run ?? '').join('\n');

    // The two jobs run in parallel; each builds the server, so each needs both toolchains.
    for (const job of jobs) {
      const actions = (job?.steps ?? []).map((step) => step.uses ?? '').join('\n');

      expect(actions).toContain('./.github/actions/setup-node-deps');
      expect(actions).toContain(SETUP_DOTNET_ACTION);
    }
    expect(runs).toContain(
      'dotnet test packages/server/dotnet/Blok.Server.slnx',
    );
    expect(runs).toContain('--collect:"Code Coverage;Format=Cobertura"');
    expect(runs).toContain('node scripts/check-server-coverage.mjs');
    expect(runs).toContain(
      'dotnet format packages/server/dotnet/Blok.Server.slnx --verify-no-changes',
    );
    expect(runs).toContain('node scripts/test-server-packages.mjs');
    expect(runs).toContain('node scripts/test-server-conformance.mjs --target csharp');
    expect(runs).toContain('node scripts/test-server-conformance.mjs --target go');
    expect(runs).toContain('node scripts/publish-server.mjs --version 1.10.1 --dry-run');
    expect(runs).toContain('node scripts/publish-server-go.mjs --version 1.10.1 --dry-run');
    expect(runs).toContain('node scripts/test-server-go-module.mjs');
    expect(runs).toContain('test/unit/architecture/server-release-wiring.test.ts');
  });

  // The runner is the only thing that builds the binaries the gated conformance
  // suites drive; a suite missing from its vitest arguments is never run anywhere.
  // The runner builds each path from its SUITES list; the C# step names no
  // --suite, so it runs them all.
  it('runs every conformance suite through the runner CI invokes', () => {
    const runner = read('scripts/test-server-conformance.mjs');

    expect(runner).toContain('`test/unit/server-conformance/${suite}.test.ts`');
    for (const suite of [
      'harness-contract',
      'server-contract',
      'sync-contract',
      'blok-client-contract',
      'protocol-v2-contract',
      'mcp-agent-participant',
      'routing-contract',
      'host-cli-contract',
      'http-host-contract',
      'page-transfer-sidecar',
      'sync-transport-contract',
      'collab-http-contract',
      'file-bytes-contract',
    ]) {
      expect(runner).toContain(`'${suite}'`);
    }
    // Lives under test/unit/view, so the runner maps it by hand. Without the
    // mapping it is gated on BLOK_CONFORMANCE_SERVER and nothing ever runs it.
    expect(runner).toContain(
      "'page-transfer-sidecar': 'test/unit/view/page-transfer-sidecar.server.test.ts'",
    );
    expect(read('.github/workflows/ci.yml'))
      .toContain('run: node scripts/test-server-conformance.mjs --target csharp\n');
  });

  it('installs docs dependencies only for jobs that ask for them', () => {
    const action = parse(read(SETUP_NODE_ACTION)) as CompositeAction;
    const docsInstall = action.runs?.steps?.find(
      (step) => step.name === 'Install docs dependencies',
    );

    expect(action.inputs?.['install-docs']?.default).toBe('false');
    expect(docsInstall?.if).toBe("inputs.install-docs == 'true' && steps.docs-modules.outputs.cache-hit != 'true'");
  });

  it('pins external actions used by the server release', () => {
    const release = read(RELEASE_WORKFLOW);
    const setup = read(SETUP_NODE_ACTION);

    expect(release).toContain(`uses: ${CHECKOUT_ACTION}`);
    expect(release).toContain(`uses: ${SETUP_DOTNET_ACTION}`);
    expect(release).toContain(`uses: ${LOGIN_ACTION}`);
    expect(setup).toContain(`uses: ${SETUP_NODE_ACTION_SHA}`);
  });

  it('validates the family version before publishing or tagging', () => {
    const releaseScript = read('scripts/release.mjs');

    expect(releaseScript).toContain(
      "import { isReleaseVersion } from './release-version.mjs';",
    );
    expect(releaseScript.indexOf('if (!isReleaseVersion(version))')).toBeLessThan(
      releaseScript.indexOf('npm whoami'),
    );
  });

  it('creates the family release as a draft before the server workflow runs', () => {
    const releaseScript = read('scripts/release.mjs');

    expect(releaseScript).toMatch(/gh release create \$\{gitTag\}[^\n]* --draft/);
  });

  it('publishes two NuGets, eight hosts, checksums, and a multi-architecture image before the draft', () => {
    expect(existsSync(join(repoRoot, RELEASE_WORKFLOW))).toBe(true);

    const source = read(RELEASE_WORKFLOW);
    const workflow = parse(source) as Workflow;

    expect(workflow.on?.push?.tags).toContain('v*');
    expect(workflow.concurrency).toEqual({
      group: 'release-server',
      'cancel-in-progress': false,
    });

    const job = workflow.jobs['release-server'];

    expect(job).toBeDefined();
    expect(job?.if).toContain('github.repository');
    expect(job?.permissions).toMatchObject({ contents: 'write', packages: 'write' });

    const steps = job?.steps ?? [];
    const actions = steps.map((step) => step.uses ?? '').join('\n');
    const runs = steps.map((step) => step.run ?? '').join('\n');

    expect(actions).toContain(CHECKOUT_ACTION);
    expect(steps.find((step) => step.uses === CHECKOUT_ACTION)?.with)
      .toMatchObject({
        ref: '${{ inputs.release_tag || github.ref }}',
        'fetch-depth': 0,
        'persist-credentials': false,
      });
    expect(actions).toContain('./.github/actions/setup-node-deps');
    expect(steps.find((step) => step.uses === './.github/actions/setup-node-deps')?.with)
      .toMatchObject({ 'install-docs': false });
    expect(actions).toContain(SETUP_DOTNET_ACTION);
    expect(actions).toContain(LOGIN_ACTION);
    expect(source.match(/version="\$\{RELEASE_TAG#v\}"/g)).toHaveLength(1);
    // A dispatch runs this file from main, where GITHUB_REF_NAME is "main" and
    // GITHUB_SHA is main's HEAD. Every tag and sha read must come from the
    // input instead, or a dispatch ships main and gates on main's CI.
    expect(job?.env?.RELEASE_TAG).toBe('${{ inputs.release_tag || github.ref_name }}');
    expect(workflow.on?.workflow_dispatch?.inputs?.release_tag?.required).toBe(true);
    expect(runs).not.toContain('GITHUB_REF_NAME');
    expect(runs).not.toContain('$GITHUB_SHA');
    expect(runs).toContain(
      'dotnet test packages/server/dotnet/Blok.Server.slnx --configuration Release',
    );
    expect(runs).toContain(
      'dotnet format packages/server/dotnet/Blok.Server.slnx --verify-no-changes',
    );
    // The conformance suites SKIP without BLOK_CONFORMANCE_SERVER, so running
    // them bare here was green no matter what. The real run is CI's
    // `node scripts/test-server-conformance.mjs --target csharp`, which builds
    // the binaries the suites drive — and this job already blocks on that CI
    // run passing, so re-running them here can only be vacuous.
    expect(runs).not.toContain('yarn test test/unit/server-conformance/');
    expect(runs).not.toContain('sync-contract.test.ts');

    const ciGate = steps.find((step) => step.name === 'Wait for successful CI')?.run;

    expect(ciGate).toContain('gh run list --workflow CI');
    expect(ciGate).toContain('completed:success');
    expect(source.indexOf('Wait for successful CI'))
      .toBeLessThan(source.indexOf('dotnet nuget push'));

    // A tag whose CI can never pass (a test bug fixed only on a later commit)
    // ships through a dispatch that names its reason. A tag push has no input,
    // so its gate always holds. The reason goes through env, not into the script.
    const ciGateStep = steps.find((step) => step.name === 'Wait for successful CI');

    expect(workflow.on?.workflow_dispatch?.inputs?.ci_waiver?.required).toBe(false);
    expect(ciGateStep?.env?.CI_WAIVER).toBe('${{ inputs.ci_waiver }}');
    expect(ciGate).not.toContain('${{');
    expect(ciGate?.indexOf('if [ -n "$CI_WAIVER" ]; then')).toBe(0);
    expect(ciGate).toContain('echo "::warning::CI gate waived for $RELEASE_TAG: $CI_WAIVER"');

    // A red CI run waits for its re-run instead of ending the release: the 3.0.0
    // tag's CI went green on attempt 3, but its server release had already failed.
    expect(ciGate).not.toMatch(/completed:\*\)[^;]*exit 1/);
    expect(ciGate).toContain('re-run the failed jobs');
    expect(ciGate).toContain('$(seq 1 1440)');
    expect(ciGate).toContain('CI did not pass for $RELEASE_SHA after 4 hours');

    for (const project of [
      'packages/server/dotnet/Blok.Server/Blok.Server.csproj',
      'packages/server/dotnet/Blok.Server.AspNetCore/Blok.Server.AspNetCore.csproj',
    ]) {
      expect(runs).toContain(`dotnet pack ${project}`);
    }

    expect(runs).toContain('-p:PackageVersion="$BLOK_SERVER_VERSION"');
    expect(runs).toContain('--output .server-release-dist/nuget');
    expect(runs).toContain(
      'node scripts/test-server-packages.mjs --package-dir .server-release-dist/nuget --version "$BLOK_SERVER_VERSION"',
    );
    expect(runs).toContain(
      'node scripts/publish-server.mjs --version "$BLOK_SERVER_VERSION" --output .server-release-dist',
    );

    for (const archive of SERVER_ARCHIVES) {
      expect(runs).toContain(archive);
    }

    expect(runs).toContain('checksums.txt');
    expect(runs).toContain('Blok.Server."$BLOK_SERVER_VERSION".nupkg');
    expect(runs).toContain('Blok.Server.AspNetCore."$BLOK_SERVER_VERSION".nupkg');
    expect(runs).toContain('dotnet nuget push');
    // nuget.org Trusted Publishing: a short-lived key minted from the job's
    // OIDC token, so no long-lived key can expire under a tag. The policy on
    // nuget.org names this workflow file and owner JackUait.
    const login = steps.find((step) => step.uses === NUGET_LOGIN_ACTION);
    const publish = steps.find((step) => step.name === PUBLIC_PUBLISH_STEP);

    expect(job?.permissions).toMatchObject({ 'id-token': 'write' });
    expect(login?.id).toBe('nuget-login');
    expect(login?.with).toEqual({ user: 'JackUait' });
    expect(steps.indexOf(login ?? {})).toBe(steps.indexOf(publish ?? {}) - 1);
    expect(publish?.env?.NUGET_API_KEY).toBe('${{ steps.nuget-login.outputs.NUGET_API_KEY }}');
    expect(source).not.toContain('secrets.NUGET_API_KEY');
    expect(source).not.toContain('BLOK_NUGET');

    expect(runs).toContain(
      'docker build --platform linux/amd64 -f packages/server/Dockerfile',
    );
    expect(runs).toContain('--build-arg BLOK_SERVER_VERSION="$BLOK_SERVER_VERSION"');
    expect(runs).toContain('image="ghcr.io/jackuait/blok-server"');
    expect(runs).toContain('--tag "$image:$BLOK_SERVER_VERSION"');
    expect(runs).toContain('--network host');
    expect(runs).toContain('--listen 127.0.0.1:4000');
    expect(runs).toContain('--auth proxy');
    expect(runs).toContain('docker buildx build');
    expect(runs).toContain('--platform linux/amd64,linux/arm64');
    expect(runs).toContain('--push');
    expect(runs).not.toContain('docker push "$image:$BLOK_SERVER_VERSION"');

    const deliveryVerification = steps.find(
      (step) => step.name === 'Verify published server delivery',
    )?.run;

    expect(deliveryVerification).toMatch(
      /anonymous_docker_config="\$\(mktemp -d\)"[\s\S]*DOCKER_CONFIG="\$anonymous_docker_config" docker manifest inspect/,
    );
    expect(deliveryVerification).toContain('"architecture": "amd64"');
    expect(deliveryVerification).toContain('"architecture": "arm64"');

    expect(runs).toContain('gh release upload "$RELEASE_TAG"');
    expect(runs).toContain('gh release edit "$RELEASE_TAG" --draft=false');

    const nugetPush = source.indexOf('dotnet nuget push');
    const assetUpload = source.indexOf('gh release upload "$RELEASE_TAG"');
    const imagePush = source.indexOf('docker buildx build');
    const observable = source.indexOf('Verify published server delivery');
    const publishDraft = source.indexOf('gh release edit "$RELEASE_TAG" --draft=false');

    expect(nugetPush).toBeGreaterThan(-1);
    expect(assetUpload).toBeGreaterThan(nugetPush);
    expect(imagePush).toBeGreaterThan(assetUpload);
    expect(observable).toBeGreaterThan(imagePush);
    expect(publishDraft).toBeGreaterThan(observable);
  });

  it('mirrors both NuGets into the dodopizza feed from the artifacts nuget.org took', () => {
    const source = read(RELEASE_WORKFLOW);
    const workflow = parse(source) as Workflow;
    const steps = workflow.jobs['release-server']?.steps ?? [];

    const publicIndex = steps.findIndex((step) => step.name === PUBLIC_PUBLISH_STEP);
    const mirrorIndex = steps.findIndex((step) => step.name === MIRROR_STEP);
    const mirror = steps[mirrorIndex];

    expect(publicIndex).toBeGreaterThan(-1);
    expect(mirrorIndex).toBe(publicIndex + 1);

    // Mirroring the packages nuget.org already accepted, rather than packing a
    // second time, is what keeps the two feeds byte-identical for a version.
    expect(mirror?.run).not.toContain('dotnet pack');

    for (const packageId of ['Blok.Server', 'Blok.Server.AspNetCore']) {
      expect(mirror?.run).toContain(
        `.server-release-dist/nuget/${packageId}."$BLOK_SERVER_VERSION".nupkg`,
      );
    }

    expect(mirror?.run).toContain(`--source ${DODO_NUGET_FEED}`);
    expect(mirror?.run).toContain('--api-key "$DODO_PACKAGES_TOKEN"');
    // Re-running a shipped tag must not fail on versions already mirrored.
    expect(mirror?.run).toContain('--skip-duplicate');

    // The org token reaches this step and nothing else, and is never confused
    // with the public nuget.org key.
    expect(mirror?.env).toEqual({
      DODO_PACKAGES_TOKEN: '${{ secrets.BLOK_GITHUB_TOKEN }}',
    });
    expect(mirror?.run).not.toContain('NUGET_API_KEY');
    // Three times and no more: the preflight probe, this push, and the
    // delivery check that proves the mirrored version is readable.
    expect(source.match(/secrets\.BLOK_GITHUB_TOKEN/g)).toHaveLength(3);
  });

  it('refuses to start a release when the dodopizza mirror token is missing', () => {
    const source = read(RELEASE_WORKFLOW);
    const workflow = parse(source) as Workflow;
    const steps = workflow.jobs['release-server']?.steps ?? [];

    const preflightIndex = steps.findIndex((step) => step.name === PREFLIGHT_STEP);
    const preflight = steps[preflightIndex];
    const publicIndex = steps.findIndex((step) => step.name === PUBLIC_PUBLISH_STEP);

    // An absent token would otherwise surface at the mirror push, which runs
    // after nuget.org already accepted the version — a release half shipped,
    // with a public version that never reaches the dodopizza feed.
    expect(preflightIndex).toBeGreaterThan(-1);
    expect(preflightIndex).toBeLessThan(publicIndex);
    expect(preflight?.env).toEqual({
      DODO_PACKAGES_TOKEN: '${{ secrets.BLOK_GITHUB_TOKEN }}',
    });
    expect(preflight?.run).toContain('-z "$DODO_PACKAGES_TOKEN"');
    expect(preflight?.run).toContain('exit 1');
  });

  it('proves the mirror token still authenticates before nuget.org takes the version', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const steps = workflow.jobs['release-server']?.steps ?? [];
    const preflight = steps.find((step) => step.name === PREFLIGHT_STEP)?.run ?? '';

    // A non-empty check passes for an expired, revoked or under-scoped token,
    // and each of those fails at the mirror push — after nuget.org has taken a
    // version that can never be withdrawn. Only a request the registry has to
    // authenticate rules them out while the release can still be abandoned.
    expect(preflight).toContain('Authorization: Bearer $DODO_PACKAGES_TOKEN');
    expect(preflight).toContain(DODO_PACKAGES_API);

    // Neither NuGet endpoint can carry this check. The feed index answers 200
    // to a token the registry rejects everywhere else, and a package path
    // answers 404 for an unknown id whether or not the token is live — which
    // is exactly what blok.server is until the first mirror lands.
    expect(preflight).not.toContain(DODO_NUGET_FEED);
    expect(preflight).not.toContain(DODO_NUGET_DOWNLOAD);

    // Only a 200 says the token is live AND still reaches dodopizza's packages.
    expect(preflight).toContain('"$status" != "200"');
    expect(preflight).toContain('exit 1');
  });

  it('waits for both mirrored NuGets to be readable from the dodopizza feed', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const steps = workflow.jobs['release-server']?.steps ?? [];
    const verify = steps.find((step) => step.name === 'Verify published server delivery');

    // The mirror is the one destination the preflight exists to protect, and it
    // was the only one delivery verification never looked at: a push that the
    // registry accepted but never served would have shipped unnoticed.
    expect(verify?.run).toContain(
      `${DODO_NUGET_DOWNLOAD}/$package/$version_path/$package.$version_path.nupkg`,
    );
    expect(verify?.env).toEqual({
      DODO_PACKAGES_TOKEN: '${{ secrets.BLOK_GITHUB_TOKEN }}',
      GH_TOKEN: '${{ github.token }}',
    });
  });

  it('holds GHCR credentials only for the image push', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const steps = workflow.jobs['release-server']?.steps ?? [];
    const loginIndex = steps.findIndex(
      (step) => step.uses === LOGIN_ACTION,
    );
    const pushIndex = steps.findIndex((step) => step.name === 'Push multi-architecture image');
    const logoutIndex = steps.findIndex((step) => step.name === 'Log out of GHCR');
    const logout = steps[logoutIndex];

    // ubuntu-latest's default builder is the docker driver, which builds one
    // platform only. Without this step the multi-architecture push fails.
    const buildxIndex = steps.findIndex((step) => (step.uses ?? '').startsWith(BUILDX_ACTION));

    expect(buildxIndex).toBe(loginIndex - 1);
    expect(loginIndex).toBe(pushIndex - 1);
    expect(logoutIndex).toBe(pushIndex + 1);
    expect(logout?.if).toBe('always()');
    expect(logout?.run).toContain('docker logout ghcr.io');
  });

  // The base image lags Ubuntu's security fixes, and the CI Trivy gate fails
  // on any fixable HIGH. The upgrade runs as root, so it must come before USER.
  it('upgrades the runtime image packages as root', () => {
    const dockerfile = read('packages/server/Dockerfile');
    const runtimeStage = dockerfile.slice(
      dockerfile.lastIndexOf('FROM mcr.microsoft.com/dotnet/runtime-deps:'),
    );
    const upgradeIndex = runtimeStage.search(/apt-get (\$\w+ )?upgrade -y/);
    const updateIndex = runtimeStage.search(/apt-get (\$\w+ )?update/);

    expect(upgradeIndex).toBeGreaterThan(-1);
    expect(updateIndex).toBeGreaterThan(-1);
    expect(updateIndex).toBeLessThan(upgradeIndex);
    expect(runtimeStage).toContain('rm -rf /var/lib/apt/lists/*');
    expect(upgradeIndex).toBeLessThan(runtimeStage.indexOf('USER 65532:65532'));
  });

  // The runtime stage runs apt for the target platform. The runner registers
  // no arm64 emulator, so without QEMU the arm64 build fails at that RUN.
  it('registers QEMU before the builder for the multi-architecture push', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const steps = workflow.jobs['release-server']?.steps ?? [];
    const qemuIndex = steps.findIndex((step) => (step.uses ?? '').startsWith(QEMU_ACTION));
    const buildxIndex = steps.findIndex((step) => (step.uses ?? '').startsWith(BUILDX_ACTION));

    expect(qemuIndex).toBeGreaterThan(-1);
    expect(qemuIndex).toBe(buildxIndex - 1);
    expect(steps[qemuIndex]?.uses).toMatch(/^docker\/setup-qemu-action@[0-9a-f]{40}$/);
    expect(steps[qemuIndex]?.with).toEqual({ platforms: 'arm64' });
  });

  it('dispatches tagged docs deployment after publishing the release', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const job = workflow.jobs['release-server'];
    const steps = job?.steps ?? [];
    const publishIndex = steps.findIndex(
      (step) => step.name === 'Publish the draft GitHub release',
    );
    const dispatchIndex = steps.findIndex(
      (step) => step.name === 'Deploy docs from the release tag',
    );
    const dispatch = steps[dispatchIndex];

    expect(job?.permissions).toMatchObject({ actions: 'write' });
    expect(dispatch?.run).toContain('gh workflow run deploy-docs.yml');
    expect(dispatch?.run).toContain('--ref "$RELEASE_TAG"');
    expect(dispatch?.run).toContain(
      '-f release_tag="$RELEASE_TAG"',
    );
    expect(dispatchIndex).toBeGreaterThan(publishIndex);
  });

  it('publishes the packed Blok.Mcp server.json to the MCP Registry as the last step', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const job = workflow.jobs['release-server'];
    const steps = job?.steps ?? [];
    const registryIndex = steps.findIndex((step) => step.name === 'Publish to the MCP Registry');
    const registry = steps[registryIndex];
    const run = registry?.run ?? '';

    // Last, so a registry outage can never hold back the GitHub release or the docs.
    expect(registryIndex).toBe(steps.length - 1);
    expect(job?.permissions).toMatchObject({ 'id-token': 'write' });
    // The git copy says 0.0.0; only the packed copy carries the release version.
    expect(run).toContain('unzip -p .server-release-dist/nuget/Blok.Mcp."$BLOK_SERVER_VERSION".nupkg .mcp/server.json');
    expect(run).toMatch(/releases\/download\/v\d+\.\d+\.\d+\/mcp-publisher_linux_amd64\.tar\.gz/);
    expect(run).toMatch(/[0-9a-f]{64} {2}\S*mcp-publisher\.tar\.gz" \| sha256sum --check/);
    expect(run).toContain('login github-oidc');
    expect(run).toContain('publish "$RUNNER_TEMP/server.json"');
  });

  it('publishes latest only for stable server versions', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const steps = workflow.jobs['release-server']?.steps ?? [];
    const build = steps.find(
      (step) => step.name === 'Build and smoke linux/amd64 image',
    )?.run ?? '';
    const push = steps.find(
      (step) => step.name === 'Push multi-architecture image',
    )?.run ?? '';

    expect(build).toContain(
      'image_tags=(--tag "$image:$BLOK_SERVER_VERSION")',
    );
    expect(build).toContain(
      'if [[ "$BLOK_SERVER_VERSION" != *-* ]]; then',
    );
    expect(build).toContain(
      'image_tags+=(--tag "$image:latest")',
    );
    expect(build).toContain('"${image_tags[@]}"');
    expect(push).toContain(
      'image_tags=(--tag "$image:$BLOK_SERVER_VERSION")',
    );
    expect(push).toContain(
      'if [[ "$BLOK_SERVER_VERSION" != *-* ]]; then',
    );
    expect(push).toContain(
      'image_tags+=(--tag "$image:latest")',
    );
    expect(push).toContain('"${image_tags[@]}"');
    expect(push).toContain('docker buildx build');
  });

  it('requires the unsafe image smoke to refuse quickly and exactly', () => {
    const workflow = parse(read(RELEASE_WORKFLOW)) as Workflow;
    const build = workflow.jobs['release-server']?.steps?.find(
      (step) => step.name === 'Build and smoke linux/amd64 image',
    )?.run ?? '';

    expect(build).toContain(
      'timeout 10s docker run --rm "$image:$BLOK_SERVER_VERSION"',
    );
    expect(build).toContain('unsafe_status=$?');
    expect(build).toContain('if [ "$unsafe_status" -eq 124 ]; then');
    expect(build).toContain('if [ "$unsafe_status" -eq 0 ]; then');
    expect(build).toContain(
      'if [ "$unsafe_refusal" != "$expected_refusal" ]; then',
    );
    expect(build).toContain(
      'blok-server refused to start: --auth none serves anyone who can reach',
    );
  });

  // Pushed in dependency order, so no feed ever lists Blok.Server.Mcp while
  // the Blok.Server.AspNetCore it depends on is missing.
  it('packs, pushes, mirrors, uploads and verifies the two MCP NuGets', () => {
    const steps = (parse(read(RELEASE_WORKFLOW)) as Workflow).jobs['release-server']?.steps ?? [];
    const run = (name: string): string => steps.find((step) => step.name === name)?.run ?? '';
    const build = run('Build NuGet and host artifacts');
    const verify = run('Verify published server delivery');
    const ids = ['Blok.Server', 'Blok.Server.AspNetCore', 'Blok.Server.Mcp', 'Blok.Mcp'];

    for (const project of ['Blok.Server.Mcp/Blok.Server.Mcp.csproj', 'Blok.Mcp/Blok.Mcp.csproj']) {
      const pack = build.indexOf(`dotnet pack packages/server/dotnet/${project}`);

      expect(pack).toBeGreaterThan(-1);
      expect(build.indexOf('node scripts/test-server-packages.mjs')).toBeGreaterThan(pack);
    }
    for (const name of [PUBLIC_PUBLISH_STEP, MIRROR_STEP]) {
      const pushes = ids.map((id) => run(name).indexOf(`.server-release-dist/nuget/${id}."$BLOK_SERVER_VERSION".nupkg`));

      expect(pushes.every((index) => index > -1)).toBe(true);
      expect([...pushes].sort((left, right) => left - right)).toEqual(pushes);
    }
    for (const id of ['Blok.Server.Mcp', 'Blok.Mcp']) {
      expect(run('Upload release assets')).toContain(`.server-release-dist/nuget/${id}."$BLOK_SERVER_VERSION".nupkg`);
      expect(verify).toContain(`"${id}.$BLOK_SERVER_VERSION.nupkg"`);
    }
    expect(verify).toContain('for package in blok.server blok.server.aspnetcore blok.server.mcp blok.mcp blok.mcp.precompiled; do');
  });

  // The package without a platform only points to the others, so a feed that
  // lists it first would fail every install until they arrive.
  it('packs, pushes and mirrors the precompiled MCP tool, its platforms first', () => {
    const steps = (parse(read(RELEASE_WORKFLOW)) as Workflow).jobs['release-server']?.steps ?? [];
    const run = (name: string): string => steps.find((step) => step.name === name)?.run ?? '';
    const build = run('Build NuGet and host artifacts');
    const project = read('packages/server/dotnet/Blok.Mcp/Blok.Mcp.csproj');
    const platforms = project.match(/<RuntimeIdentifiers>([^<]+)</)?.[1].split(';') ?? [];
    const pack = build.indexOf('-p:BlokMcpPrecompiled=true');

    expect(platforms.length).toBeGreaterThan(0);
    expect(pack).toBeGreaterThan(-1);
    expect(build.indexOf('node scripts/test-server-packages.mjs')).toBeGreaterThan(pack);
    for (const name of [PUBLIC_PUBLISH_STEP, MIRROR_STEP]) {
      const text = run(name);
      const loop = text.match(/for platform in ([^;]+); do/);
      const pointer = text.indexOf('.server-release-dist/nuget/Blok.Mcp.Precompiled."$BLOK_SERVER_VERSION".nupkg');

      expect(loop?.[1].trim().split(/\s+/).sort()).toEqual([...platforms].sort());
      expect(text).toContain('.server-release-dist/nuget/Blok.Mcp.Precompiled."$platform"."$BLOK_SERVER_VERSION".nupkg');
      expect(pointer).toBeGreaterThan(text.indexOf('for platform in'));
    }
  });

  // The fixture pins Blok.Server's direct NuGet dependencies by hand, so a
  // csproj bump that misses it fails only in Server Delivery.
  it('pins the same Blok.Server dependencies in the package fixture as the csproj', () => {
    const fixture = read('scripts/test-server-packages.mjs');
    const project = read('packages/server/dotnet/Blok.Server/Blok.Server.csproj');
    const fromProject = [
      ...project.matchAll(/<PackageReference\s+Include="([^"]+)"\s+Version="([^"]+)"/g),
    ].map(([, id, version]) => `${id}@${version}`);
    const fromFixture = [
      ...fixture.matchAll(/\{ id: '([^']+)', version: '([^']+)', exclude: '[^']*' \}/g),
    ].map(([, id, version]) => `${id}@${version}`);

    expect(fromProject.length).toBeGreaterThan(0);
    expect(fromFixture.sort()).toEqual(fromProject.sort());
  });

  it('lets the package fixture validate the exact release NuGets', () => {
    const fixture = read('scripts/test-server-packages.mjs');
    const project = read(
      'test/fixtures/dotnet-server-consumer/Blok.Server.Consumer.csproj',
    );

    expect(fixture).toContain("argument === '--package-dir'");
    expect(fixture).toContain("argument === '--version'");
    expect(fixture).toContain('packageDirectory ??');
    expect(fixture).toContain(
      '`-p:BlokServerPackageVersion=${packageVersion}`',
    );
    expect(fixture.match(/packageVersionProperty,/g)).toHaveLength(2);
    expect(project).toContain(
      '<BlokServerPackageVersion Condition="\'$(BlokServerPackageVersion)\' == \'\'">0.0.0-task13</BlokServerPackageVersion>',
    );
    expect(project).toContain('Version="$(BlokServerPackageVersion)"');
    expect(project).not.toContain('PackageReference Include="Blok.Server"');
  });

  it('copies every workspace manifest before the immutable yarn install', () => {
    const dockerfile = read('packages/server/Dockerfile');
    const beforeInstall = dockerfile.slice(0, dockerfile.indexOf('yarn install --immutable'));
    const workspaces = readdirSync(join(repoRoot, 'packages'))
      .filter((name) => existsSync(join(repoRoot, 'packages', name, 'package.json')));

    // yarn.lock lists every workspace; a missing manifest makes --immutable refuse the install.
    expect(workspaces.filter((name) => !beforeInstall.includes(`COPY packages/${name}/package.json packages/${name}/package.json`))).toEqual([]);
  });

  it('copies every local resolution target before the immutable yarn install', () => {
    const dockerfile = read('packages/server/Dockerfile');
    const beforeInstall = dockerfile.slice(0, dockerfile.indexOf('yarn install --immutable'));
    const manifest = JSON.parse(read('package.json')) as { resolutions?: Record<string, string> };
    const localTargets = Object.values(manifest.resolutions ?? {})
      .map((spec) => /^(?:portal|link|file):\.\/(.+)$/.exec(spec)?.[1])
      .filter((target): target is string => target !== undefined);

    // yarn resolves a portal by reading its manifest; without it --immutable fails with "Manifest not found".
    expect(localTargets.filter((target) => !beforeInstall.includes(`COPY ${target}/ ${target}/`))).toEqual([]);
  });

  it('copies every yarn patch before the immutable yarn install', () => {
    const dockerfile = read('packages/server/Dockerfile');
    const beforeInstall = dockerfile.slice(0, dockerfile.indexOf('yarn install --immutable'));
    const dockerignore = read('.dockerignore').split('\n');
    const patchDirs = [...read('yarn.lock').matchAll(/#~\/([^":]+)\/[^/":]+\.patch/g)]
      .map((match) => match[1])
      .filter((dir, index, all) => all.indexOf(dir) === index);

    // yarn reads each patch file while resolving; without it --immutable fails with ENOENT.
    expect(patchDirs.filter((dir) => !beforeInstall.includes(`COPY ${dir}/ ${dir}/`))).toEqual([]);
    expect(patchDirs.filter((dir) => !dockerignore.includes(`!${dir}`))).toEqual([]);
  });

  // The .NET major is server-dotnet-major-law.test.ts's to judge.
  it('builds the C# host from the root context into .NET runtime-deps', () => {
    const dockerfile = read('packages/server/Dockerfile');
    const workflow = read(RELEASE_WORKFLOW);

    expect(dockerfile).toMatch(
      /^FROM --platform=\$BUILDPLATFORM mcr\.microsoft\.com\/dotnet\/sdk:\d+\.0[^\n]* AS publish/m,
    );
    // The .NET SDK image has no node, so the JavaScript runtime is built in a
    // stage of its own and copied in; without that stage the embedded bundle
    // is missing from the image and every conversion fails at load.
    expect(dockerfile).toContain(
      'COPY --from=runtime-build /workspace/packages/server/dotnet/ packages/server/dotnet/',
    );
    expect(dockerfile).toMatch(/^FROM --platform=\$BUILDPLATFORM node:\d+[^\n]* AS runtime-build/m);
    expect(dockerfile).toContain('yarn install --immutable');
    expect(dockerfile).toContain('node scripts/build-server-runtime.mjs');
    expect(dockerfile).toContain(
      'packages/server/dotnet/Blok.Server.Host/Blok.Server.Host.csproj',
    );
    expect(dockerfile).toContain('ARG TARGETARCH');
    expect(dockerfile).toContain('rid=linux-x64');
    expect(dockerfile).toContain('rid=linux-arm64');
    expect(dockerfile).toContain('--runtime "$rid"');
    expect(dockerfile).not.toContain('--runtime linux-x64');
    expect(dockerfile).toContain('--self-contained true');
    expect(dockerfile).toContain('-p:PublishSingleFile=true');
    expect(dockerfile).not.toContain('IncludeNativeLibrariesForSelfExtract');
    expect(dockerfile).toContain('-p:SkipBlokServerRuntimeBuild=true');
    expect(dockerfile).toContain('ARG BLOK_SERVER_VERSION');
    expect(dockerfile).toContain('-p:BlokServerVersion=$BLOK_SERVER_VERSION');
    expect(dockerfile).toMatch(/^FROM mcr\.microsoft\.com\/dotnet\/runtime-deps:\d+\.0/m);

    const runtimeStage = dockerfile.slice(
      dockerfile.lastIndexOf('FROM mcr.microsoft.com/dotnet/runtime-deps:'),
    );

    expect(runtimeStage).not.toContain('useradd');
    expect(runtimeStage).toContain('COPY --from=publish --chown=65532:65532 /data /data');

    // The managed single-file host bundles no natives, so it never extracts:
    // USER 65532 needs no writable base directory at all.
    expect(runtimeStage).not.toContain('DOTNET_BUNDLE_EXTRACT_BASE_DIR');
    expect(runtimeStage).not.toContain('/var/tmp/.net');
    expect(runtimeStage).toMatch(/^WORKDIR \/data$/m);
    expect(runtimeStage).toMatch(/^USER 65532:65532$/m);
    expect(dockerfile).toContain('EXPOSE 4000');
    expect(dockerfile).toContain('ENTRYPOINT ["/blok-server"]');
    expect(dockerfile).not.toMatch(/\bgo(?:lang)?\b/i);
    expect(dockerfile).not.toContain('distroless');

    expect(workflow).toMatch(
      /docker build --platform linux\/amd64 -f packages\/server\/Dockerfile[\s\S]*?^\s+\.$/m,
    );
    expect(workflow).toMatch(
      /docker buildx build[\s\S]*--platform linux\/amd64,linux\/arm64[\s\S]*--push/m,
    );
  });

  it('documents a loopback Docker port, persistent data, and TLS termination', () => {
    const readme = read('packages/server/README.md');

    expect(readme).toContain('--network host');
    expect(readme).toContain('--listen 127.0.0.1:4000');
    expect(readme).toMatch(/-p 127\.0\.0\.1:4000:4000[\s\S]*--auth ticket/);
    expect(readme).toContain('--listen 0.0.0.0:4000');
    expect(readme).toContain('target=/data');
    expect(readme).toContain('--storage-dir /data');
    expect(readme).toMatch(/Alpine|musl/);
    expect(readme).toMatch(/TLS[^\n]*(reverse proxy|hosting platform)|(reverse proxy|hosting platform)[^\n]*TLS/i);
  });

  it('documents the doc endpoint wire and links the page host guide', () => {
    const readme = read('packages/server/README.md');

    // A never-saved document must answer 200 with a JSON null, not 404.
    expect(readme).toMatch(/`200`[^\n]*`null`/);
    expect(readme).toContain('{"data": null, "version": "0"}');
    expect(readme).toMatch(/PUT[^\n]*upsert/i);
    // nuget.org renders the packed README, where a relative link breaks.
    expect(readme).toContain('https://github.com/JackUait/blok/blob/main/docs/maintainers/page-csharp-host.md');
  });

  it('keeps the root Docker context small without excluding release inputs', () => {
    const ignore = read('.dockerignore');

    const patterns = ignore.split('\n');

    for (const pattern of [
      '.git',
      'node_modules',
      '**/node_modules',
      '.yarn',
      '.venv',
      'storybook-static',
      'dist',
      '**/dist',
      '**/bin',
      '**/obj',
      'docs/dist',
      '.server-release-dist',
      '.server-release-smoke',
      '.server-test-results',
      '.server-coverage',
      '.superpowers',
      '.env',
      '.env.*',
      '.npmrc',
    ]) {
      expect(patterns).toContain(pattern);
    }

    expect(ignore).not.toMatch(/^src\/?$/m);
    expect(ignore).not.toMatch(/^scripts\/?$/m);
    expect(ignore).not.toMatch(/^packages\/server\/dotnet\/?$/m);
    expect(ignore).not.toMatch(/^package\.json$/m);
    expect(ignore).not.toMatch(/^yarn\.lock$/m);
    expect(ignore).not.toMatch(/^\.yarnrc\.yml$/m);
  });

  // The npm package and the Docker image still ship the C# host; the Go
  // server ships beside them as a module tag and its own archives.
  it('names the C# host and the Go server on the public delivery surfaces', () => {
    const publicSources = [
      read(RELEASE_WORKFLOW),
      read('packages/server/Dockerfile'),
      read(SERVER_MANIFEST),
      read('packages/server/README.md'),
      read('scripts/release-manifest.mjs'),
    ].join('\n');

    expect(publicSources).not.toContain('Go sidecar');
    expect(read(SERVER_MANIFEST)).toMatch(/C#|ASP\.NET/);
    expect(read('packages/server/README.md')).toContain('Blok.Server.AspNetCore');
    expect(read('packages/server/README.md')).not.toContain('UseMySql');
    expect(read(RELEASE_WORKFLOW)).not.toContain('MySql');
    expect(read(RELEASE_WORKFLOW)).toContain('node scripts/publish-server-go.mjs');
    expect(read('packages/server/README.md')).toContain('github.com/JackUait/blok/packages/server/go/v3');
    expect(read('packages/server/README.md')).toContain('checksums-go.txt');
  });

  it('ships an npm wrapper that verifies the C# host it downloads', () => {
    const wrapper = read('packages/server/bin/blok-server.mjs');

    expect(wrapper).toContain('checksums.txt');
    expect(wrapper).toContain('createHash');
    expect(wrapper).toContain('ghcr.io/jackuait/blok-server');
    expect(wrapper).toMatch(/realpathSync\(process\.argv\[1\]\)/);
  });

  describe('release smokes on Alpine and as USER 65532', () => {
    const loadJobs = (): Record<string, { steps?: WorkflowStep[] }> =>
      (parse(read(RELEASE_WORKFLOW)) as Workflow).jobs;

    it('starts the musl-amd64 archive on Alpine with no extraction directory', () => {
      const steps = loadJobs()['release-server']?.steps ?? [];
      const smoke = steps.find((step) => step.name === 'Smoke musl-amd64 archive on Alpine');

      expect(smoke?.run).toContain('blok-server_linux_musl_amd64.tar.gz');
      expect(smoke?.run).toMatch(/runtime-deps:\d+\.0-alpine/);
      expect(smoke?.run).toContain('--platform linux/amd64');
      expect(smoke?.run).toContain('/blok-server --help');
      // The host is fully managed: nothing is unpacked and no native is loaded.
      expect(smoke?.run).not.toContain('DOTNET_BUNDLE_EXTRACT_BASE_DIR');
      expect(smoke?.run).not.toContain('libyrs.so');
      expect(smoke?.run).not.toContain('ld-musl');

      const source = read(RELEASE_WORKFLOW);

      expect(source.indexOf('Smoke musl-amd64 archive on Alpine'))
        .toBeGreaterThan(source.indexOf('node scripts/publish-server.mjs --version'));
    });

    it('starts the image as USER 65532 with an unwritable home and no extraction directory', () => {
      const steps = loadJobs()['release-server']?.steps ?? [];
      const smoke = steps.find(
        (step) => step.name ===
          'Smoke image starts as USER 65532 without an extraction directory',
      );

      expect(smoke?.run).toContain('--env HOME=/nonexistent');
      expect(smoke?.run).toContain('test "$(id -u)" = "65532"');
      expect(smoke?.run).toContain('test ! -w "$HOME"');
      expect(smoke?.run).toContain('/blok-server --help');
      expect(smoke?.run).not.toContain('DOTNET_BUNDLE_EXTRACT_BASE_DIR');
      expect(smoke?.run).not.toContain('libyrs.so');

      const source = read(RELEASE_WORKFLOW);
      const smokeIndex = source.indexOf(
        'Smoke image starts as USER 65532 without an extraction directory',
      );

      expect(smokeIndex).toBeGreaterThan(
        source.indexOf('docker build --platform linux/amd64'),
      );
      expect(smokeIndex).toBeLessThan(source.indexOf('Log in to GHCR'));
    });
  });
});
