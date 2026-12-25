import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { isReleaseVersion } from './release-version.mjs';

export const RELEASE_PACKAGES = [
  { name: '@bloklabs/core', manifestPath: 'package.json' },
  { name: '@bloklabs/react', manifestPath: 'packages/react/package.json' },
  { name: '@bloklabs/vue', manifestPath: 'packages/vue/package.json' },
  { name: '@bloklabs/svelte', manifestPath: 'packages/svelte/package.json', after: '3.0.2' },
  { name: '@bloklabs/solid', manifestPath: 'packages/solid/package.json', after: '3.0.2' },
  { name: '@bloklabs/angular', manifestPath: 'packages/angular/package.json' },
  { name: '@bloklabs/cli', manifestPath: 'packages/cli/package.json' },
  { name: '@bloklabs/presets', manifestPath: 'packages/presets/package.json' },
  { name: '@bloklabs/server', manifestPath: 'packages/server/package.json' },
  { name: '@bloklabs/mcp', manifestPath: 'packages/mcp/package.json', after: '1.16.1' },
];

export const SERVER_NUGET_PACKAGES = [
  'Blok.Server',
  'Blok.Server.AspNetCore',
  'Blok.Server.Mcp',
  'Blok.Mcp',
];

/** The last release each package did NOT ship in; see SERVER_ASSET_SINCE for why. */
export const SERVER_NUGET_AFTER = {
  'Blok.Server.Mcp': '2.0.0',
  'Blok.Mcp': '2.0.0',
};

/** The NuGet packages a given release is actually expected to carry. */
export function requiredNuGetPackagesFor(version, packageIds = SERVER_NUGET_PACKAGES) {
  return packageIds.filter((id) => {
    const after = SERVER_NUGET_AFTER[id];

    return after === undefined || compareVersions(version, after) > 0;
  });
}

export const SERVER_RELEASE_ASSETS = [
  'blok-server_darwin_amd64.tar.gz',
  'blok-server_darwin_arm64.tar.gz',
  'blok-server_linux_amd64.tar.gz',
  'blok-server_linux_arm64.tar.gz',
  'blok-server_linux_musl_amd64.tar.gz',
  'blok-server_linux_musl_arm64.tar.gz',
  'blok-server_windows_amd64.zip',
  'blok-server_windows_arm64.zip',
  'checksums.txt',
];

/**
 * The release each asset first shipped in. An entry here is required only from
 * that version onward.
 *
 * Adding a name to SERVER_RELEASE_ASSETS applies it to whatever tag is being
 * verified — and a main push verifies the version in package.json, which is the
 * already-published release. So adding the musl archives two days after v1.12.0
 * shipped made every subsequent main push demand two files that release could
 * never have had, and the failure took the whole docs deploy down with it.
 */
export const SERVER_ASSET_SINCE = {
  'blok-server_linux_musl_amd64.tar.gz': '1.13.0',
  'blok-server_linux_musl_arm64.tar.gz': '1.13.0',
};

/** Numeric per-part compare; a prerelease sorts before the release it leads to. */
export function compareVersions(left, right) {
  const split = (version) => {
    const [core, prerelease] = version.split('-');
    return { parts: core.split('.').map(Number), prerelease };
  };
  const a = split(left);
  const b = split(right);

  for (let i = 0; i < 3; i += 1) {
    if (a.parts[i] !== b.parts[i]) return a.parts[i] - b.parts[i];
  }

  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === undefined) return 1;
  if (b.prerelease === undefined) return -1;

  return a.prerelease < b.prerelease ? -1 : 1;
}

/** The assets a given release is actually expected to carry. */
export function requiredAssetsFor(version, assets = SERVER_RELEASE_ASSETS) {
  return assets.filter((name) => {
    const since = SERVER_ASSET_SINCE[name];

    return since === undefined || compareVersions(version, since) >= 0;
  });
}

const GHCR_MANIFEST_ACCEPT = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

export function releaseVersionFromTag(tag) {
  const version = tag.startsWith('v') ? tag.slice(1) : '';

  if (!isReleaseVersion(version)) {
    throw new Error(`Invalid package release tag: ${tag}`);
  }

  return version;
}

export function assertLockstepManifestVersions(version, manifests) {
  const mismatches = manifests
    .filter((manifest) => manifest.version !== version)
    .map((manifest) => `${manifest.name} has version ${manifest.version}`);

  if (mismatches.length > 0) {
    throw new Error(`Package manifests do not match ${version}: ${mismatches.join('; ')}`);
  }
}

const waitFor = (milliseconds) => new Promise((resolve) => {
  setTimeout(resolve, milliseconds);
});

export async function lookupNpmVersion(name, version) {
  const packagePath = encodeURIComponent(name);
  const versionPath = encodeURIComponent(version);
  const response = await fetch(`https://registry.npmjs.org/${packagePath}/${versionPath}`, {
    headers: { accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`npm registry returned ${response.status}`);
  }

  const manifest = await response.json();

  return manifest.version;
}

export async function lookupNuGetVersion(packageId, version, fetchImpl = fetch) {
  const packagePath = packageId.toLowerCase();
  const response = await fetchImpl(
    `https://api.nuget.org/v3-flatcontainer/${packagePath}/index.json`,
    { headers: { accept: 'application/json' } },
  );

  if (!response.ok) {
    throw new Error(`NuGet registry returned ${response.status}`);
  }

  const index = await response.json();
  const versions = Array.isArray(index.versions) ? index.versions : [];
  const publishedVersion = versions.find((candidate) => candidate === version);

  if (publishedVersion === undefined) {
    throw new Error('version not found');
  }

  return publishedVersion;
}

export async function lookupGitHubReleaseAssets(tag, fetchImpl = fetch) {
  const response = await fetchImpl(
    `https://api.github.com/repos/JackUait/blok/releases/tags/${encodeURIComponent(tag)}`,
    {
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
      },
    },
  );

  if (!response.ok) {
    throw new Error(`GitHub release API returned ${response.status}`);
  }

  const release = await response.json();

  if (!Array.isArray(release.assets)) {
    throw new Error('GitHub release assets are missing');
  }

  return release.assets
    .map((asset) => asset?.name)
    .filter((name) => typeof name === 'string');
}

export async function lookupGhcrVersion(version, fetchImpl = fetch) {
  const manifestUrl =
    `https://ghcr.io/v2/jackuait/blok-server/manifests/${encodeURIComponent(version)}`;
  const manifestHeaders = { accept: GHCR_MANIFEST_ACCEPT };
  let response = await fetchImpl(manifestUrl, { headers: manifestHeaders });

  if (response.status === 401) {
    const tokenUrl =
      'https://ghcr.io/token?service=ghcr.io&scope=repository%3Ajackuait%2Fblok-server%3Apull';
    const tokenResponse = await fetchImpl(tokenUrl, {
      headers: { accept: 'application/json' },
    });

    if (!tokenResponse.ok) {
      throw new Error(`GHCR token service returned ${tokenResponse.status}`);
    }

    const tokenBody = await tokenResponse.json();
    const token = typeof tokenBody.token === 'string'
      ? tokenBody.token
      : tokenBody.access_token;

    if (typeof token !== 'string' || token.length === 0) {
      throw new Error('GHCR token service returned no token');
    }

    response = await fetchImpl(manifestUrl, {
      headers: {
        ...manifestHeaders,
        authorization: `Bearer ${token}`,
      },
    });
  }

  if (!response.ok) {
    throw new Error(`GHCR registry returned ${response.status}`);
  }

  return version;
}

export async function verifyPublishedPackageVersions(version, {
  attempts = 6,
  lookupVersion = lookupNpmVersion,
  onRetry = () => {},
  packageNames = RELEASE_PACKAGES
    .filter(({ after }) => after === undefined || compareVersions(version, after) > 0)
    .map(({ name }) => name),
  retryDelayMs = 10_000,
  wait = waitFor,
} = {}) {
  let failures = [];

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const results = await Promise.all(packageNames.map(async (name) => {
      try {
        const publishedVersion = await lookupVersion(name, version);

        return publishedVersion === version
          ? null
          : `${name} published ${publishedVersion}`;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        return `${name} unavailable (${message})`;
      }
    }));

    failures = results.filter((result) => result !== null);

    if (failures.length === 0) {
      return;
    }

    if (attempt < attempts) {
      onRetry({ attempt, failures });
      await wait(retryDelayMs);
    }
  }

  throw new Error(`Package release ${version} is not fully published: ${failures.join('; ')}`);
}

export async function verifyPublishedServerDelivery(version, {
  attempts = 12,
  lookupNuGetVersion: lookupNuGet = lookupNuGetVersion,
  lookupReleaseAssets = lookupGitHubReleaseAssets,
  lookupContainerVersion = lookupGhcrVersion,
  nugetPackageIds = requiredNuGetPackagesFor(version),
  onRetry = () => {},
  requiredAssets = requiredAssetsFor(version),
  retryDelayMs = 10_000,
  wait = waitFor,
} = {}) {
  let failures = [];

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    failures = [];

    for (const packageId of nugetPackageIds) {
      try {
        const publishedVersion = await lookupNuGet(packageId, version);

        if (publishedVersion !== version) {
          failures.push(`${packageId} published ${publishedVersion}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        failures.push(`${packageId} unavailable (${message})`);
      }
    }

    try {
      const assets = await lookupReleaseAssets(`v${version}`);
      const missingAssets = requiredAssets.filter((name) => !assets.includes(name));

      if (missingAssets.length > 0) {
        failures.push(`missing release assets: ${missingAssets.join(', ')}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      failures.push(`release assets unavailable (${message})`);
    }

    try {
      const publishedVersion = await lookupContainerVersion(version);

      if (publishedVersion !== version) {
        failures.push(
          `ghcr.io/jackuait/blok-server:${version} resolved ${publishedVersion}`,
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      failures.push(
        `ghcr.io/jackuait/blok-server:${version} unavailable (${message})`,
      );
    }

    if (failures.length === 0) {
      return;
    }

    if (attempt < attempts) {
      onRetry({ attempt, failures });
      await wait(retryDelayMs);
    }
  }

  throw new Error(
    `Server delivery ${version} is not fully published: ${failures.join('; ')}`,
  );
}

export function readReleaseManifests() {
  return RELEASE_PACKAGES.map(({ name, manifestPath }) => {
    const manifestUrl = new URL(`../${manifestPath}`, import.meta.url);
    const manifest = JSON.parse(readFileSync(manifestUrl, 'utf-8'));

    return { name, version: manifest.version };
  });
}

// includeServerDelivery is false on a push to main. npm is published before the
// release commit is pushed, but NuGet, the release assets and the GHCR image are
// pushed by release-server.yml, which first waits for the very CI run that
// triggers this docs deploy — so the server half cannot be satisfied yet. The
// release and workflow_dispatch paths carry a tag and still check everything.
export async function verifyDocsRelease(tag, {
  includeServerDelivery = true,
  manifests = readReleaseManifests(),
  verifyPackages = verifyPublishedPackageVersions,
  verifyServerDelivery = verifyPublishedServerDelivery,
} = {}) {
  const version = releaseVersionFromTag(tag);

  assertLockstepManifestVersions(version, manifests);
  await verifyPackages(version, {
    onRetry: ({ attempt, failures }) => {
      console.warn(
        `Package registry verification attempt ${attempt} failed: ${failures.join('; ')}`,
      );
    },
  });

  if (!includeServerDelivery) {
    return version;
  }

  await verifyServerDelivery(version, {
    onRetry: ({ attempt, failures }) => {
      console.warn(
        `Server delivery verification attempt ${attempt} failed: ${failures.join('; ')}`,
      );
    },
  });

  return version;
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const args = process.argv.slice(2);
  const packagesOnly = args.includes('--packages-only');
  const tag = args.find((arg) => !arg.startsWith('--'));

  if (!tag) {
    console.error('Usage: node scripts/verify-docs-release.mjs <release-tag> [--packages-only]');
    process.exitCode = 1;
  } else {
    try {
      const version = await verifyDocsRelease(tag, { includeServerDelivery: !packagesOnly });

      console.log(packagesOnly
        ? `Verified published package family ${version}.`
        : `Verified published package family and server delivery ${version}.`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
