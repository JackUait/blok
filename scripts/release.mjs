import { execSync } from 'child_process';
import { writeFileSync, unlinkSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';

import { bumpCargoWorkspaceVersion } from './release-cargo.mjs';
import { collectGprRewriteFiles, FAMILY, prepareManifestForGpr, rewriteSpecifiersForGpr } from './release-manifest.mjs';
import { isReleaseVersion } from './release-version.mjs';

/**
 * Workflows a release tag starts on its own, after `yarn release` has already
 * published npm. Their secrets are the ones nothing else would exercise first.
 */
export const RELEASE_TAG_WORKFLOWS = [
  '.github/workflows/release-server.yml',
  '.github/workflows/mirror.yml',
];

const GO_MODULE_DIRECTORY = 'packages/server/go';

// gh cannot pick a repository when the clone also has the mirror remote.
const RELEASE_REPO = 'JackUait/blok';

const RUST_WORKSPACE_DIRECTORY = 'packages/server/rust';
const RUST_RELEASE_FILES = `${RUST_WORKSPACE_DIRECTORY}/Cargo.toml ${RUST_WORKSPACE_DIRECTORY}/Cargo.lock`;
const README_PACKAGE_FILES = 'README.md static/packages';

/**
 * The family tag and the Go module's tag. A module in a subdirectory is
 * versioned only by tags under that directory. From major 2 on, the module
 * path must end in /vN, and the proxy keeps a published tag forever, so a
 * mismatch is refused here, before anything is published.
 *
 * @param {string} version - release version, no leading v
 * @param {string} goMod - packages/server/go/go.mod contents
 * @returns {{ gitTag: string, goModuleTag: string }}
 */
export function releaseGitTags(version, goMod) {
  const modulePath = /^module\s+(\S+)\s*$/m.exec(goMod)?.[1];

  if (modulePath === undefined) {
    throw new Error(`${GO_MODULE_DIRECTORY}/go.mod has no module line`);
  }

  const major = Number(version.split('.')[0]);
  const expectedEnd = major >= 2 ? `${GO_MODULE_DIRECTORY}/v${major}` : GO_MODULE_DIRECTORY;

  if (!modulePath.endsWith(`/${expectedEnd}`)) {
    throw new Error(
      `Go module path ${modulePath} cannot take version ${version}; it must end in ${expectedEnd}`,
    );
  }

  return { gitTag: `v${version}`, goModuleTag: `${GO_MODULE_DIRECTORY}/v${version}` };
}

/**
 * Secrets these workflows read that the repository does not hold.
 *
 * Actions mints GITHUB_TOKEN per run, so it is never a repository secret and
 * asking for it would fail every release.
 *
 * @param {object} opts
 * @param {string[]} opts.workflowSources - Raw workflow YAML
 * @param {string[]} opts.existingSecrets - Secret names the repository holds
 * @returns {string[]} Missing names, deduplicated and sorted
 */
export function missingWorkflowSecrets({ workflowSources, existingSecrets }) {
  const held = new Set(['GITHUB_TOKEN', ...existingSecrets]);
  const referenced = new Set();

  for (const source of workflowSources) {
    for (const [, name] of source.matchAll(/secrets\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
      referenced.add(name);
    }
  }

  return [...referenced].filter((name) => !held.has(name)).sort();
}

/**
 * Build the `npm publish` command that publishes a pre-packed tarball.
 *
 * @param {object} opts
 * @param {string} opts.packJson - Raw JSON string returned by `npm pack --json`
 * @param {string} opts.packDir  - Directory the tarball was written to
 * @param {string} opts.tag      - npm dist-tag (e.g. "beta", "latest")
 * @returns {string} The shell command to run
 */
export function gprPublishCommand({ packJson, packDir, tag }) {
  const tarballPath = join(packDir, JSON.parse(packJson)[0].filename);

  return `npm publish ${tarballPath} --tag ${tag}`;
}

/**
 * Extract the changelog section for `version` from a markdown changelog string.
 * Returns the body text (everything between the version heading and the next
 * same-level heading), or an empty string if the version is not found.
 *
 * @param {string} version - e.g. "1.2.0" or "1.0.0-beta.1"
 * @param {string} changelog - full CHANGELOG.md content
 * @returns {string}
 */
function extractChangelogSection(version, changelog) {
  // Match the heading line for this exact version (escaped for regex special chars)
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingPattern = new RegExp(`^## \\[${escapedVersion}\\]`, 'm');
  const start = changelog.search(headingPattern);

  if (start === -1) {
    return '';
  }

  // Find the next `## ` heading after the matched one
  const afterStart = changelog.indexOf('\n', start) + 1;
  const nextHeading = changelog.indexOf('\n## ', afterStart);
  const section = nextHeading === -1
    ? changelog.slice(afterStart)
    : changelog.slice(afterStart, nextHeading);

  return section.trim();
}

/**
 * Build the GitHub release notes body combining the main package and blok-cli
 * changelog sections for the given version.
 *
 * @param {string} version        - e.g. "1.2.0"
 * @param {string} mainChangelog  - root CHANGELOG.md content
 * @param {string} cliChangelog   - packages/cli/CHANGELOG.md content
 * @returns {string} Markdown release notes body
 */
/**
 * Publish a package to both npm and GitHub Packages, always restoring the
 * original package name even if either publish step throws.
 *
 * Errors are re-thrown so the caller can abort the release — nothing is
 * silently swallowed.
 *
 * @param {object} opts
 * @param {() => void} opts.publishToNpm - Callback that runs the npm publish
 * @param {() => void} opts.publishToGpr - Callback that runs the GPR publish
 * @param {() => void} opts.restoreName  - Callback that restores package.json name
 * @returns {Promise<void>}
 */
export async function publishPackagePair({ publishToNpm, publishToGpr, restoreName }) {
  try {
    publishToNpm();
    publishToGpr();
  } finally {
    restoreName();
  }
}

export async function waitForSuccessfulCi({ sha, getRuns, sleep, attempts = 360 }) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const run = getRuns(sha)[0];

    if (run?.status === 'completed') {
      if (run.conclusion === 'success') {
        return;
      }

      throw new Error(`CI failed for ${sha} with conclusion ${run.conclusion}`);
    }

    if (attempt < attempts - 1) {
      await sleep();
    }
  }

  throw new Error(`CI did not complete for ${sha} after ${attempts} checks`);
}

// Homebrew's rustup is keg-only, so its cargo is often not on PATH.
const CARGO_FALLBACK_DIRS = ['/opt/homebrew/opt/rustup/bin', '/usr/local/opt/rustup/bin'];

/**
 * PATH with cargo on it, or undefined when cargo is nowhere.
 *
 * @param {object} opts
 * @param {Record<string, string | undefined>} opts.env - process.env
 * @param {(path: string) => boolean} opts.exists - existsSync
 * @returns {string | undefined}
 */
export function cargoPath({ env, exists }) {
  const path = env.PATH ?? '';
  const onPath = path.split(':').filter(Boolean);

  if (onPath.some((dir) => exists(join(dir, 'cargo')))) {
    return path;
  }

  const cargoHome = env.CARGO_HOME ?? join(env.HOME ?? '', '.cargo');
  const found = [join(cargoHome, 'bin'), ...CARGO_FALLBACK_DIRS].find((dir) => exists(join(dir, 'cargo')));

  return found === undefined ? undefined : [found, ...onPath].join(':');
}

const RELEASE_FLAGS = new Map([
  ['--dry-run', 'isDryRun'],
  ['--skip-preflight', 'skipPreflight'],
  ['--skip-ci', 'skipCi'],
]);

export function parseReleaseArgs(args) {
  const options = { version: undefined, isDryRun: false, skipPreflight: false, skipCi: false };

  for (const arg of args) {
    if (!arg.startsWith('--')) {
      options.version ??= arg;
    } else if (RELEASE_FLAGS.has(arg)) {
      options[RELEASE_FLAGS.get(arg)] = true;
    } else {
      throw new Error(`Unknown flag ${arg}`);
    }
  }

  return options;
}

export function buildReleaseNotes(version, mainChangelog, cliChangelog) {
  const mainSection = extractChangelogSection(version, mainChangelog);
  const cliSection = extractChangelogSection(version, cliChangelog);

  const parts = [];

  if (mainSection) {
    parts.push(mainSection);
  }

  if (cliSection) {
    parts.push(`## blok-cli\n\n${cliSection}`);
  }

  return parts.join('\n\n');
}

// --- Only run the release flow when executed directly (not imported by tests) ---

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);

if (isDirectRun) {
  // Load .env so BLOK_NPM_TOKEN is available without polluting the shell profile
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf-8').split('\n')) {
      const match = line.match(/^\s*([\w]+)\s*=\s*(.+)\s*$/);

      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2];
      }
    }
  }

  let cleanupNpmrc = false;

  process.once('exit', () => {
    if (cleanupNpmrc && existsSync('.npmrc')) {
      unlinkSync('.npmrc');
    }
  });

  const usage = 'Usage: yarn release <version> [--dry-run] [--skip-preflight] [--skip-ci]';
  let options;

  try {
    options = parseReleaseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n${usage}`);
    process.exit(1);
  }

  const { version, isDryRun, skipPreflight, skipCi } = options;

  if (!version) {
    console.error(usage);
    console.error('Examples:');
    console.error('  yarn release 1.0.0            # stable');
    console.error('  yarn release 1.0.0-beta.1     # beta (auto-detected)');
    process.exit(1);
  }

  if (!isReleaseVersion(version)) {
    console.error(`Invalid release version: ${version}`);
    process.exit(1);
  }

  const isBeta = version.includes('-');
  const tag = isBeta ? 'beta' : 'latest';
  const { gitTag, goModuleTag } = releaseGitTags(version, readFileSync(`${GO_MODULE_DIRECTORY}/go.mod`, 'utf8'));

  function run(cmd, opts = {}) {
    console.log(`\n> ${cmd}`);

    return execSync(cmd, { stdio: 'inherit', ...opts });
  }

  function runCapture(cmd, opts = {}) {
    return execSync(cmd, { encoding: 'utf-8', ...opts }).trim();
  }

  // --- Validate ---

  const status = runCapture('git status --porcelain');

  if (status) {
    console.error('Working tree is not clean. Commit or stash changes first.');
    process.exit(1);
  }

  if (runCapture('git branch --show-current') !== 'main') {
    console.error('Releases must run from main.');
    process.exit(1);
  }

  const npmToken = process.env.BLOK_NPM_TOKEN;

  if (npmToken) {
    // Write a project-scoped .npmrc so npm publish uses the automation token
    writeFileSync('.npmrc', `//registry.npmjs.org/:_authToken=${npmToken}\n`);
    cleanupNpmrc = true;
  }

  try {
    runCapture('npm whoami');
  } catch {
    console.error('Not logged in to npm. Set BLOK_NPM_TOKEN in .env or run `npm login` first.');
    process.exit(1);
  }

  // The tag pushed below starts these workflows unattended, long after npm has
  // gone public. A secret nobody created only surfaces there, so the family is
  // already irreversibly shipped when it does — that is how NUGET_API_KEY, and
  // then BLOK_GITHUB_TOKEN, each reached a tag they could not serve.
  const absentSecrets = missingWorkflowSecrets({
    workflowSources: RELEASE_TAG_WORKFLOWS.map((file) => readFileSync(file, 'utf-8')),
    existingSecrets: runCapture(`gh secret list -R ${RELEASE_REPO} --json name --jq '.[].name'`).split('\n').filter(Boolean),
  });

  if (absentSecrets.length > 0) {
    console.error(
      `The release tag runs workflows that read secrets this repository does not hold: ${absentSecrets.join(', ')}.\n` +
      `Create each one with \`gh secret set <NAME>\` before releasing.`,
    );
    process.exit(1);
  }

  // Checked before the version bump: cargo update runs right after it, and a
  // missing cargo would leave every manifest bumped.
  const releasePath = cargoPath({ env: process.env, exists: existsSync });

  if (releasePath === undefined) {
    console.error('cargo not found on PATH, in CARGO_HOME/bin or in Homebrew rustup. Install rustup first.');
    process.exit(1);
  }

  process.env.PATH = releasePath;

  // The crates go up last, after npm and the tags. Missing credentials there
  // would leave a release that ships every build but Rust.
  if (!isDryRun && !process.env.CARGO_REGISTRY_TOKEN
    && !existsSync(join(process.env.CARGO_HOME ?? join(process.env.HOME ?? '', '.cargo'), 'credentials.toml'))) {
    console.error('No crates.io token. Run `cargo login` or set CARGO_REGISTRY_TOKEN in .env first.');
    process.exit(1);
  }

  // --- Preflight ---

  console.log(`\nReleasing ${version} (tag: ${tag})${isDryRun ? ' [DRY RUN]' : ''}\n`);

  let sourceSha = '';

  if (!isDryRun) {
    sourceSha = runCapture('git rev-parse HEAD');
    run('git fetch origin main');

    if (runCapture('git rev-parse origin/main') !== sourceSha) {
      throw new Error('Local main is not the current origin/main; refusing to publish');
    }

    if (skipCi) {
      console.warn(`\nSkipping the CI wait for ${sourceSha} (--skip-ci).`);
    } else {
      await waitForSuccessfulCi({
        sha: sourceSha,
        getRuns: (sha) => JSON.parse(runCapture(
          `gh run list -R ${RELEASE_REPO} --workflow CI --branch main --event push --commit ${sha} --limit 1 --json status,conclusion`,
        )),
        sleep: () => new Promise((resolve) => setTimeout(resolve, 10_000)),
      });
    }

    if (
      runCapture('git rev-parse HEAD') !== sourceSha ||
      runCapture('git status --porcelain') !== ''
    ) {
      throw new Error('Release source changed while CI was running; refusing to publish');
    }
  }

  // --- Bump versions: root via npm, workspaces by manifest edit (lockstep) ---

  run(`npm version ${version} --no-git-tag-version`);

  const WORKSPACE_MANIFESTS = [
    'packages/react/package.json',
    'packages/vue/package.json',
    'packages/svelte/package.json',
    'packages/solid/package.json',
    'packages/angular/package.json',
    'packages/cli/package.json',
    'packages/presets/package.json',
    'packages/server/package.json',
    'packages/mcp/package.json',
  ];

  for (const manifestPath of WORKSPACE_MANIFESTS) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));

    manifest.version = version;

    // Adapters peer on the core at the released version (lockstep family).
    if (manifest.peerDependencies && '@bloklabs/core' in manifest.peerDependencies
      && manifest.peerDependencies['@bloklabs/core'] !== '*') {
      manifest.peerDependencies['@bloklabs/core'] = `^${version}`;
    }

    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }

  const cargoManifest = `${RUST_WORKSPACE_DIRECTORY}/Cargo.toml`;

  writeFileSync(cargoManifest, bumpCargoWorkspaceVersion(readFileSync(cargoManifest, 'utf-8'), version));
  // CI builds with --locked, so the lock must carry the new crate versions.
  run('cargo update --workspace --offline', { cwd: RUST_WORKSPACE_DIRECTORY });

  // yarn.lock records the workspaces' peer ranges; without this sync the
  // release commit fails CI's `yarn install --immutable` with YN0028.
  run('yarn install --mode=update-lockfile');

  // The Go copy of the runtime is tracked and carries VERSION; preflight checks it.
  run('node scripts/build-server-runtime.mjs');
  // The ops fixture records the runtime's VERSION answer.
  run('node scripts/generate-documents-ops-fixture.mjs');
  run('node scripts/generate-readme-packages.mjs');

  // --- Build the whole family + CLI as one parallel task graph ---

  // Before preflight: its unit tests compare dist with the bumped manifests.
  run('node scripts/build-all.mjs --with-cli');

  if (!skipPreflight) {
    run('yarn release:preflight');
  }

  if (!isDryRun) {
    run(`git add package.json yarn.lock packages/server/go/internal/jsruntime/blok-server-runtime.js test/unit/server-conformance/fixtures/documents/ops.json ${RUST_RELEASE_FILES} ${README_PACKAGE_FILES} ${WORKSPACE_MANIFESTS.join(' ')}`);
    run(`git commit -m "chore(release): ${version}"`);

    if (runCapture('git status --porcelain') !== '') {
      throw new Error('Release build changed tracked source; refusing to publish');
    }

    run('git fetch origin main');

    if (runCapture('git rev-parse origin/main') !== sourceSha) {
      throw new Error('Origin main changed during release preparation; refusing to publish');
    }
  }

  // --- Publish the whole family: npmjs @bloklabs/* + GHP @dodopizza/* mirrors ---

  const publishSuffix = isDryRun ? ' --dry-run' : '';

  const writeNpmrc = () => {
    if (npmToken) {
      writeFileSync('.npmrc', `//registry.npmjs.org/:_authToken=${npmToken}\n`);
    }
  };

  const writeGprNpmrc = () => {
    const gprToken = process.env.BLOK_GITHUB_TOKEN;

    if (gprToken) {
      writeFileSync('.npmrc', [
        '@dodopizza:registry=https://npm.pkg.github.com',
        `//npm.pkg.github.com/:_authToken=${gprToken}`,
        '',
      ].join('\n'));
    }
  };

  for (const entry of FAMILY) {
    const originalManifest = readFileSync(entry.manifestPath, 'utf-8');
    const originalDistFiles = new Map(
      collectGprRewriteFiles(entry).map((file) => [file, readFileSync(file, 'utf-8')]),
    );

    await publishPackagePair({
      publishToNpm: () => {
        writeNpmrc();

        const packJson = runCapture(
          'npm pack --ignore-scripts --pack-destination /tmp --json',
          { cwd: entry.packDir },
        );

        run(gprPublishCommand({ packJson, packDir: '/tmp', tag }) + publishSuffix);
        console.log(`\nPublished ${entry.npmName} to npm`);
      },
      publishToGpr: () => {
        const gprManifest = prepareManifestForGpr(JSON.parse(originalManifest), entry);

        writeFileSync(entry.manifestPath, JSON.stringify(gprManifest, null, 2) + '\n');

        // Shipped files reference the core by npm name; the mirror tarball
        // must reference the mirror's core name in every file it packs —
        // bundles, types, sources, docs (see release-manifest.mjs).
        for (const [file, source] of originalDistFiles) {
          writeFileSync(file, rewriteSpecifiersForGpr(source));
        }

        writeGprNpmrc();

        const packJson = runCapture(
          'npm pack --ignore-scripts --pack-destination /tmp --json',
          { cwd: entry.packDir },
        );

        run(gprPublishCommand({ packJson, packDir: '/tmp', tag }) + publishSuffix);
        console.log(`\nPublished ${entry.gprName} to GitHub Packages`);
      },
      restoreName: () => {
        writeFileSync(entry.manifestPath, originalManifest);

        for (const [file, source] of originalDistFiles) {
          writeFileSync(file, source);
        }

        if (existsSync('.npmrc')) {
          unlinkSync('.npmrc');
        }
      },
    });
  }

  cleanupNpmrc = false; // the family loop always removes .npmrc in restoreName

  if (isDryRun) {
    run('git checkout -- package.json yarn.lock packages/server/go/internal/jsruntime/blok-server-runtime.js test/unit/server-conformance/fixtures/documents/ops.json ' + RUST_RELEASE_FILES + ' ' + README_PACKAGE_FILES + ' ' + WORKSPACE_MANIFESTS.join(' '));
    console.log(`\nDry run complete for ${version} — nothing was published.`);
    process.exit(0);
  }

  if (runCapture('git status --porcelain') !== '') {
    throw new Error('Release publication changed tracked source; refusing to push');
  }

  run(`git tag ${gitTag}`);
  run(`git tag ${goModuleTag}`);
  run('git push');
  run(`git push origin ${goModuleTag}`);
  run(`git push origin ${gitTag}`);

  // --- GitHub release ---

  const prereleaseFlag = isBeta ? ' --prerelease' : '';

  const mainChangelog = existsSync('CHANGELOG.md')
    ? readFileSync('CHANGELOG.md', 'utf-8')
    : '';
  const cliChangelogPath = join(fileURLToPath(new URL('.', import.meta.url)), '../packages/cli/CHANGELOG.md');
  const cliChangelog = existsSync(cliChangelogPath)
    ? readFileSync(cliChangelogPath, 'utf-8')
    : '';

  const releaseNotes = buildReleaseNotes(version, mainChangelog, cliChangelog);
  let notesFlag = '';

  if (releaseNotes) {
    const notesFile = `/tmp/blok-release-notes-${version}.md`;

    writeFileSync(notesFile, releaseNotes);
    notesFlag = ` --notes-file ${notesFile}`;
  }

  run(`gh release create ${gitTag} -R ${RELEASE_REPO} --draft${prereleaseFlag}${notesFlag}`);

  // Safe to re-run: it skips crates crates.io already has at this version.
  run(`node scripts/publish-rust-crates.mjs ${version}`);

  console.log(`\nReleased ${version} successfully.`);
}
