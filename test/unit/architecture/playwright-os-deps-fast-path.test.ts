/**
 * The OS-deps script must not run `apt-get update` when the image's package
 * lists and the seeded .debs already satisfy Playwright: update waits about
 * 20s per index when the mirror's DNS fails. Runs against stubbed npx, sudo
 * and apt-get.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const script = resolve(
  __dirname,
  '../../../.github/actions/setup-playwright-browsers/install-os-deps.sh',
);

const MISSING_OUTPUT = [
  'Missing system dependencies (3):',
  '  fonts-ipafont-gothic',
  '  libstdc++6',
  '  xfonts-scalable:amd64',
].join('\n');

type Stub = {
  /** Exit codes for each `install-deps --dry-run` call, in order. */
  dryRunExits: number[];
  /** What the first dry run prints. */
  dryRunOutput: string;
  aptInstallExit?: number;
  fullInstallExit?: number;
  /** What the full install prints. */
  fullInstallOutput?: string;
  /** Files under the stand-in /etc/apt/sources.list.d. Default: an ubuntu.sources with universe. */
  sources?: Record<string, string>;
};

const UBUNTU_SOURCES = [
  'Types: deb',
  'URIs: mirror+file:/etc/apt/apt-mirrors.txt',
  'Suites: resolute resolute-updates resolute-backports',
  'Components: main universe restricted multiverse',
].join('\n');

const MICROSOFT_LIST =
  'deb [arch=amd64] https://packages.microsoft.com/ubuntu/26.04/prod resolute main';

let dir = '';

const writeStub = (name: string, body: string): void => {
  const path = join(dir, name);

  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
};

const aptDir = (): string => join(dir, 'apt');

const run = (stub: Stub): { calls: string[]; status: number | null; stdout: string } => {
  const log = join(dir, 'calls.log');
  const counter = join(dir, 'dry-runs');

  mkdirSync(join(aptDir(), 'sources.list.d'), { recursive: true });
  writeFileSync(join(aptDir(), 'apt-mirrors.txt'), 'http://mirror.test/ubuntu/\tpriority:1\n');
  writeFileSync(join(dir, 'os-release'), 'NAME="Ubuntu"\nVERSION_CODENAME=resolute\n');
  for (const [name, body] of Object.entries(stub.sources ?? { 'ubuntu.sources': UBUNTU_SOURCES })) {
    writeFileSync(join(aptDir(), 'sources.list.d', name), `${body}\n`);
  }

  writeFileSync(log, '');
  writeFileSync(counter, '0');
  writeStub('sudo', '"$@"');
  writeStub('apt-get', `echo "apt-get $*" >> "${log}"; exit ${stub.aptInstallExit ?? 0}`);
  writeStub(
    'npx',
    [
      `echo "npx $*" >> "${log}"`,
      'if [[ " $* " == *" --dry-run "* ]]; then',
      `  n=$(cat "${counter}"); echo $((n + 1)) > "${counter}"`,
      `  codes=(${stub.dryRunExits.join(' ')})`,
      `  if (( n == 0 )); then printf '%s\\n' "${stub.dryRunOutput}"; fi`,
      '  exit "${codes[$n]:-0}"',
      'fi',
      `printf '%s\\n' "${stub.fullInstallOutput ?? ''}"`,
      `exit ${stub.fullInstallExit ?? 0}`,
    ].join('\n'),
  );

  const result = spawnSync('bash', [script, 'chromium', 'firefox'], {
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH ?? ''}`,
      BLOK_APT_DIR: aptDir(),
      BLOK_OS_RELEASE: join(dir, 'os-release'),
    },
    encoding: 'utf8',
  });
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);

  return { calls, status: result.status, stdout: result.stdout };
};

describe('Playwright OS-deps fast path (install-os-deps.sh)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dir = mkdtempSync(join(tmpdir(), 'pw-os-deps-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('touches no apt at all when every dependency is already installed', () => {
    const { calls, status } = run({
      dryRunExits: [0],
      dryRunOutput: 'All system dependencies are installed.',
    });

    expect(calls.filter((call) => call.startsWith('apt-get'))).toEqual([]);
    expect(calls).toEqual(['npx playwright install-deps --dry-run chromium firefox']);
    expect(status).toBe(0);
  });

  it('installs only the missing packages without apt-get update, then re-checks', () => {
    const { calls, status } = run({ dryRunExits: [1, 0], dryRunOutput: MISSING_OUTPUT });

    expect(calls.some((call) => call.includes('update'))).toBe(false);
    expect(calls.some((call) => call === 'npx playwright install-deps chromium firefox')).toBe(
      false,
    );
    expect(calls).toEqual([
      'npx playwright install-deps --dry-run chromium firefox',
      'apt-get install -y --no-install-recommends fonts-ipafont-gothic libstdc++6 xfonts-scalable:amd64',
      'npx playwright install-deps --dry-run chromium firefox',
    ]);
    expect(status).toBe(0);
  });

  it('falls back to the full install-deps when the dry run names no package', () => {
    const { calls, status } = run({
      dryRunExits: [1],
      dryRunOutput: "'apt-get install -s' exited with code 100:\nE: Unable to locate package libfoo",
    });

    expect(calls.at(-1)).toBe('npx playwright install-deps chromium firefox');
    expect(calls.filter((call) => call.startsWith('apt-get'))).toEqual([]);
    expect(status).toBe(0);
  });

  it('falls back to the full install-deps when the offline install fails', () => {
    const { calls, status } = run({
      dryRunExits: [1],
      dryRunOutput: MISSING_OUTPUT,
      aptInstallExit: 100,
    });

    expect(calls.at(-1)).toBe('npx playwright install-deps chromium firefox');
    expect(status).toBe(0);
  });

  it('falls back to the full install-deps when the re-check still finds gaps', () => {
    const { calls, status } = run({ dryRunExits: [1, 1], dryRunOutput: MISSING_OUTPUT });

    expect(calls.at(-1)).toBe('npx playwright install-deps chromium firefox');
    expect(status).toBe(0);
  });

  it('fails the step when the full install-deps fails', () => {
    const { calls, status } = run({
      dryRunExits: [1],
      dryRunOutput: 'nothing parseable',
      fullInstallExit: 1,
    });

    expect(calls.at(-1)).toBe('npx playwright install-deps chromium firefox');
    expect(status).not.toBe(0);
  });

  it('adds Ubuntu main and universe from the mirror list when no apt source has universe', () => {
    const { calls, status, stdout } = run({
      dryRunExits: [1],
      dryRunOutput: "'apt-get install -s' exited with code 100:\nE: Unable to locate package fonts-unifont",
      sources: { 'microsoft-prod.list': MICROSOFT_LIST },
    });
    const added = join(aptDir(), 'sources.list.d', 'blok-ubuntu.sources');

    expect(existsSync(added)).toBe(true);
    expect(readFileSync(added, 'utf8')).toContain(
      [
        'Types: deb',
        `URIs: mirror+file:${join(aptDir(), 'apt-mirrors.txt')}`,
        'Suites: resolute resolute-updates resolute-security',
        'Components: main universe',
      ].join('\n'),
    );
    expect(stdout).toContain('::warning title=Playwright OS deps::');
    expect(stdout).toContain(MICROSOFT_LIST);
    expect(calls.at(-1)).toBe('npx playwright install-deps chromium firefox');
    expect(status).toBe(0);
  });

  it('leaves the apt sources alone when one already has universe', () => {
    run({ dryRunExits: [1], dryRunOutput: 'nothing parseable' });

    expect(existsSync(join(aptDir(), 'sources.list.d', 'blok-ubuntu.sources'))).toBe(false);
  });

  it('puts apt errors in a CI error when the full install fails', () => {
    const { stdout, status } = run({
      dryRunExits: [1],
      dryRunOutput: 'nothing parseable',
      fullInstallExit: 1,
      fullInstallOutput: 'Reading package lists...\nE: Unable to locate package fonts-unifont',
    });

    expect(stdout).toContain(
      '::error title=Playwright OS deps failed::E: Unable to locate package fonts-unifont',
    );
    expect(status).not.toBe(0);
  });
});
