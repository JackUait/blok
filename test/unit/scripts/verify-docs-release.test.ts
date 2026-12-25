import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAMILY } from '../../../scripts/release-manifest.mjs';

const loadVerifier = async () => import('../../../scripts/verify-docs-release.mjs');

describe('docs release verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts stable and prerelease version tags', async () => {
    const { releaseVersionFromTag } = await loadVerifier();

    expect(releaseVersionFromTag('v2.3.4')).toBe('2.3.4');
    expect(releaseVersionFromTag('v2.3.4-beta.5')).toBe('2.3.4-beta.5');
  });

  it('rejects tags that are not valid release versions', async () => {
    const { releaseVersionFromTag } = await loadVerifier();

    expect(() => {
      releaseVersionFromTag('docs-2.3.4');
    }).toThrow('Invalid package release tag');
    expect(() => {
      releaseVersionFromTag('v2.3');
    }).toThrow('Invalid package release tag');
    expect(() => {
      releaseVersionFromTag('v2.3.4+build.1');
    }).toThrow('Invalid package release tag');
  });

  it('requires every lockstep manifest to match the release version', async () => {
    const { assertLockstepManifestVersions } = await loadVerifier();
    const manifests = [
      { name: '@bloklabs/core', version: '2.3.4' },
      { name: '@bloklabs/react', version: '2.3.3' },
    ];

    expect(() => assertLockstepManifestVersions('2.3.4', manifests))
      .toThrow('@bloklabs/react has version 2.3.3');
  });

  it('covers every package published by the lockstep release', async () => {
    const { RELEASE_PACKAGES } = await loadVerifier();

    expect(RELEASE_PACKAGES.map(({ name }: { name: string }) => name))
      .toEqual(FAMILY.map(({ npmName }) => npmName));
  });

  it('retries registry propagation before accepting the package release', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();
    const attempts = new Map<string, number>();
    const lookupVersion = vi.fn(async (name: string) => {
      const attempt = (attempts.get(name) ?? 0) + 1;

      attempts.set(name, attempt);

      if (name === '@bloklabs/cli' && attempt === 1) {
        throw new Error('not found');
      }

      return '2.3.4';
    });
    const wait = vi.fn(async () => {});

    await verifyPublishedPackageVersions('2.3.4', {
      attempts: 2,
      lookupVersion,
      packageNames: ['@bloklabs/core', '@bloklabs/cli'],
      retryDelayMs: 1,
      wait,
    });

    expect(wait).toHaveBeenCalledOnce();
    expect(attempts.get('@bloklabs/cli')).toBe(2);
  });

  it('rejects a release when any package version is absent', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();

    await expect(verifyPublishedPackageVersions('2.3.4', {
      attempts: 2,
      lookupVersion: async (name: string) => (
        name === '@bloklabs/vue' ? '2.3.3' : '2.3.4'
      ),
      packageNames: ['@bloklabs/core', '@bloklabs/vue'],
      retryDelayMs: 1,
      wait: async () => {},
    })).rejects.toThrow('@bloklabs/vue published 2.3.3');
  });

  it('keeps the original seven default publication checks at 1.16.1', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();
    const checkedNames: string[] = [];
    const lookupVersion = vi.fn(async (name: string, version: string) => {
      checkedNames.push(name);

      return version;
    });

    await verifyPublishedPackageVersions('1.16.1', {
      attempts: 1,
      lookupVersion,
    });

    expect(checkedNames).toEqual([
      '@bloklabs/core',
      '@bloklabs/react',
      '@bloklabs/vue',
      '@bloklabs/angular',
      '@bloklabs/cli',
      '@bloklabs/presets',
      '@bloklabs/server',
    ]);
  });

  it('does not require Svelte or Solid from 3.0.2, which shipped before the packages existed', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();
    const checkedNames: string[] = [];

    await verifyPublishedPackageVersions('3.0.2', {
      attempts: 1,
      lookupVersion: async (name: string, version: string) => {
        checkedNames.push(name);

        return version;
      },
    });

    expect(checkedNames).toEqual(FAMILY.map(({ npmName }) => npmName).filter((name) => !['@bloklabs/svelte', '@bloklabs/solid'].includes(name)));
  });

  it('requires every family package, Svelte and Solid included, after 3.0.2', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();
    const checkedNames: string[] = [];

    await verifyPublishedPackageVersions('3.0.3', {
      attempts: 1,
      lookupVersion: async (name: string, version: string) => {
        checkedNames.push(name);

        return version;
      },
    });

    expect(checkedNames).toEqual(FAMILY.map(({ npmName }) => npmName));
  });

  it('requires MCP in the default publication gate after 1.16.1', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();
    const checkedNames: string[] = [];
    const lookupVersion = vi.fn(async (name: string, version: string) => {
      checkedNames.push(name);

      return version;
    });

    await verifyPublishedPackageVersions('2.3.4', {
      attempts: 1,
      lookupVersion,
    });

    expect(checkedNames).toContain('@bloklabs/mcp');
  });

  it('rejects a later release when default MCP lookup returns 404', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();
    const lookupVersion = vi.fn(async (name: string, version: string) => {
      if (name === '@bloklabs/mcp') {
        throw new Error('npm registry returned 404');
      }

      return version;
    });

    await expect(verifyPublishedPackageVersions('2.3.4', {
      attempts: 1,
      lookupVersion,
    })).rejects.toThrow(
      'Package release 2.3.4 is not fully published: ' +
      '@bloklabs/mcp unavailable (npm registry returned 404)',
    );
  });

  it('rejects an explicit MCP check at the historical cutoff when MCP returns 404', async () => {
    const { verifyPublishedPackageVersions } = await loadVerifier();
    const lookupVersion = vi.fn(async () => {
      throw new Error('npm registry returned 404');
    });

    await expect(verifyPublishedPackageVersions('1.16.1', {
      attempts: 1,
      lookupVersion,
      packageNames: ['@bloklabs/mcp'],
    })).rejects.toThrow(
      'Package release 1.16.1 is not fully published: ' +
      '@bloklabs/mcp unavailable (npm registry returned 404)',
    );
    expect(lookupVersion).toHaveBeenCalledOnce();
    expect(lookupVersion).toHaveBeenCalledWith('@bloklabs/mcp', '1.16.1');
  });

  it('pins the two NuGet packages, eight host archives, and checksums', async () => {
    const { SERVER_NUGET_PACKAGES, SERVER_RELEASE_ASSETS } = await loadVerifier();

    expect(SERVER_NUGET_PACKAGES).toEqual([
      'Blok.Server',
      'Blok.Server.AspNetCore',
      'Blok.Server.Mcp',
      'Blok.Mcp',
    ]);
    expect(SERVER_RELEASE_ASSETS).toEqual([
      'blok-server_darwin_amd64.tar.gz',
      'blok-server_darwin_arm64.tar.gz',
      'blok-server_linux_amd64.tar.gz',
      'blok-server_linux_arm64.tar.gz',
      'blok-server_linux_musl_amd64.tar.gz',
      'blok-server_linux_musl_arm64.tar.gz',
      'blok-server_windows_amd64.zip',
      'blok-server_windows_arm64.zip',
      'checksums.txt',
    ]);
  });

  // Adding an asset to the list retroactively invalidated every release
  // published before it existed. musl archives landed two days after v1.12.0
  // shipped, so verifying v1.12.0 — which is what a main push does, since it
  // reads the version out of package.json — demanded two files that release
  // could never have had. The docs then stopped deploying entirely for three
  // days: the failure took the whole workflow down with it.
  describe('requiredAssetsFor', () => {
    it('does not demand an asset from a release published before it existed', async () => {
      const { requiredAssetsFor } = await loadVerifier();

      expect(requiredAssetsFor('1.12.0')).not.toContain('blok-server_linux_musl_amd64.tar.gz');
      expect(requiredAssetsFor('1.12.0')).not.toContain('blok-server_linux_musl_arm64.tar.gz');
    });

    it('still demands the assets that release did ship', async () => {
      const { requiredAssetsFor } = await loadVerifier();

      expect(requiredAssetsFor('1.12.0')).toEqual([
        'blok-server_darwin_amd64.tar.gz',
        'blok-server_darwin_arm64.tar.gz',
        'blok-server_linux_amd64.tar.gz',
        'blok-server_linux_arm64.tar.gz',
        'blok-server_windows_amd64.zip',
        'blok-server_windows_arm64.zip',
        'checksums.txt',
      ]);
    });

    it('demands them from the first release that ships them onward', async () => {
      const { requiredAssetsFor, SERVER_RELEASE_ASSETS } = await loadVerifier();

      expect(requiredAssetsFor('1.13.0')).toEqual(SERVER_RELEASE_ASSETS);
      expect(requiredAssetsFor('2.0.0')).toEqual(SERVER_RELEASE_ASSETS);
    });

    it('compares versions numerically, not as strings', async () => {
      const { requiredAssetsFor } = await loadVerifier();

      // '1.9.0' > '1.13.0' lexically, and that inversion is the whole bug class.
      expect(requiredAssetsFor('1.9.0')).not.toContain('blok-server_linux_musl_amd64.tar.gz');
    });

    it('treats a prerelease as older than the release it leads to', async () => {
      const { requiredAssetsFor } = await loadVerifier();

      expect(requiredAssetsFor('1.13.0-beta.1')).not.toContain(
        'blok-server_linux_musl_amd64.tar.gz',
      );
    });
  });

  it('looks up an exact version in the public NuGet flat-container index', async () => {
    const { lookupNuGetVersion } = await loadVerifier();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      versions: ['2.3.3', '2.3.4'],
    })));

    await expect(lookupNuGetVersion('Blok.Server.AspNetCore', '2.3.4', fetchImpl))
      .resolves.toBe('2.3.4');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.nuget.org/v3-flatcontainer/blok.server.aspnetcore/index.json',
      { headers: { accept: 'application/json' } },
    );
  });

  it('looks up the release assets from the tagged GitHub release', async () => {
    const { lookupGitHubReleaseAssets } = await loadVerifier();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      assets: [{ name: 'checksums.txt' }, { name: 'server.tar.gz' }],
    })));

    await expect(lookupGitHubReleaseAssets('v2.3.4', fetchImpl))
      .resolves.toEqual(['checksums.txt', 'server.tar.gz']);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.github.com/repos/JackUait/blok/releases/tags/v2.3.4',
      {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
        },
      },
    );
  });

  it('authenticates anonymously before checking the versioned GHCR manifest', async () => {
    const { lookupGhcrVersion } = await loadVerifier();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('', {
        status: 401,
        headers: {
          'www-authenticate': 'Bearer realm="https://ghcr.io/token",service="ghcr.io",scope="repository:jackuait/blok-server:pull"',
        },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: 'registry-token' })))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));

    await expect(lookupGhcrVersion('2.3.4', fetchImpl)).resolves.toBe('2.3.4');

    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      'https://ghcr.io/token?service=ghcr.io&scope=repository%3Ajackuait%2Fblok-server%3Apull',
      { headers: { accept: 'application/json' } },
    );
    expect(fetchImpl).toHaveBeenNthCalledWith(
      3,
      'https://ghcr.io/v2/jackuait/blok-server/manifests/2.3.4',
      {
        headers: {
          accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json',
          authorization: 'Bearer registry-token',
        },
      },
    );
  });

  // 2.0.0 shipped before the C# MCP existed, so verifying it must not ask for it.
  it('asks NuGet for the MCP packages only after 2.0.0', async () => {
    const { verifyPublishedServerDelivery } = await loadVerifier();
    const checked = async (version: string): Promise<string[]> => {
      const ids: string[] = [];

      await verifyPublishedServerDelivery(version, {
        attempts: 1,
        lookupNuGetVersion: async (id: string) => {
          ids.push(id);

          return version;
        },
        lookupReleaseAssets: async () => [],
        lookupContainerVersion: async () => version,
        requiredAssets: [],
      });

      return ids;
    };

    expect(await checked('2.0.0')).toEqual(['Blok.Server', 'Blok.Server.AspNetCore']);
    expect(await checked('2.0.1')).toEqual(['Blok.Server', 'Blok.Server.AspNetCore', 'Blok.Server.Mcp', 'Blok.Mcp']);
  });

  it('retries until NuGet, release assets, and the image are all observable', async () => {
    const { verifyPublishedServerDelivery } = await loadVerifier();
    let attempt = 0;
    const wait = vi.fn(async () => {});

    await verifyPublishedServerDelivery('2.3.4', {
      attempts: 2,
      lookupNuGetVersion: async () => '2.3.4',
      lookupReleaseAssets: async () => {
        attempt += 1;

        return attempt === 1 ? [] : ['a.tar.gz', 'checksums.txt'];
      },
      lookupContainerVersion: async () => {
        if (attempt === 1) {
          throw new Error('not found');
        }

        return '2.3.4';
      },
      nugetPackageIds: ['Blok.Server', 'Blok.Server.AspNetCore'],
      requiredAssets: ['a.tar.gz', 'checksums.txt'],
      retryDelayMs: 1,
      wait,
    });

    expect(wait).toHaveBeenCalledOnce();
  });

  it('names every missing server output after propagation retries are exhausted', async () => {
    const { verifyPublishedServerDelivery } = await loadVerifier();

    await expect(verifyPublishedServerDelivery('2.3.4', {
      attempts: 1,
      lookupNuGetVersion: async (name: string) => (
        name === 'Blok.Server' ? '2.3.3' : '2.3.4'
      ),
      lookupReleaseAssets: async () => [],
      lookupContainerVersion: async () => {
        throw new Error('manifest missing');
      },
      nugetPackageIds: ['Blok.Server', 'Blok.Server.AspNetCore'],
      requiredAssets: ['a.tar.gz', 'checksums.txt'],
      wait: async () => {},
    })).rejects.toThrow(
      'Blok.Server published 2.3.3; missing release assets: a.tar.gz, checksums.txt; ' +
      'ghcr.io/jackuait/blok-server:2.3.4 unavailable (manifest missing)',
    );
  });

  /**
   * npm is published before the release commit is pushed, but NuGet, the release
   * assets and the GHCR image are pushed by release-server.yml, which first waits
   * for the very CI run that triggers the docs deploy. So on a push to main the
   * server half cannot be satisfied yet and the job fails for a 12-20 minute
   * window after every bump. The tag path still checks everything.
   */
  describe('server delivery is only checked when the release has had a chance to publish', () => {
    const manifests = [{ name: '@bloklabs/core',
      version: '2.3.4' }];

    it('skips the server delivery check when server delivery is excluded', async () => {
      const { verifyDocsRelease } = await loadVerifier();
      const verifyPackages = vi.fn(async () => {});
      const verifyServerDelivery = vi.fn(async () => {});

      await verifyDocsRelease('v2.3.4', {
        includeServerDelivery: false,
        manifests,
        verifyPackages,
        verifyServerDelivery,
      });

      expect(verifyPackages).toHaveBeenCalledOnce();
      expect(verifyServerDelivery).not.toHaveBeenCalled();
    });

    it('checks server delivery by default', async () => {
      const { verifyDocsRelease } = await loadVerifier();
      const verifyPackages = vi.fn(async () => {});
      const verifyServerDelivery = vi.fn(async () => {});

      await verifyDocsRelease('v2.3.4', { manifests,
        verifyPackages,
        verifyServerDelivery });

      expect(verifyServerDelivery).toHaveBeenCalledOnce();
    });
  });
});
