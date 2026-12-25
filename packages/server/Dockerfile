ARG BUILDPLATFORM
# The embedded document runtime is JavaScript, so it is built once on the build
# host — the .NET SDK image has no node, and the bundle is the same for every
# target architecture.
FROM --platform=$BUILDPLATFORM node:26-bookworm-slim AS runtime-build
WORKDIR /workspace

COPY package.json yarn.lock .yarnrc.yml ./
# yarn.lock names patch files that the install reads.
COPY .yarn/patches/ .yarn/patches/
COPY packages/angular/package.json packages/angular/package.json
COPY packages/cli/package.json packages/cli/package.json
COPY packages/mcp/package.json packages/mcp/package.json
COPY packages/presets/package.json packages/presets/package.json
COPY packages/react/package.json packages/react/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/solid/package.json packages/solid/package.json
COPY packages/svelte/package.json packages/svelte/package.json
COPY packages/vue/package.json packages/vue/package.json
# node:26 ships neither Corepack (Node stopped distributing it in 25,
# nodejs/node#57617) nor Yarn Classic (the node:24 image installed that
# separately; node:26 does not), so installing Corepack is the only route to
# the pinned yarn@4.9.4. Without it this step exits 127.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN npm install -g corepack@0.35.0 \
    && corepack enable \
    && yarn install --immutable
COPY . .
RUN node scripts/build-server-runtime.mjs

FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS publish
WORKDIR /workspace

COPY --from=runtime-build /workspace/packages/server/dotnet/ packages/server/dotnet/

ARG BLOK_SERVER_VERSION=dev
ARG TARGETARCH
RUN case "$TARGETARCH" in \
      amd64) rid=linux-x64 ;; \
      arm64) rid=linux-arm64 ;; \
      *) echo "unsupported target architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac \
    && dotnet publish packages/server/dotnet/Blok.Server.Host/Blok.Server.Host.csproj \
      --configuration Release \
      --runtime "$rid" \
      --self-contained true \
      --output /out \
      -p:PublishSingleFile=true \
      -p:DebugType=None \
      -p:DebugSymbols=false \
      -p:AssemblyName=blok-server \
      -p:BlokServerVersion=$BLOK_SERVER_VERSION \
      -p:ContinuousIntegrationBuild=true \
      -p:SkipBlokServerRuntimeBuild=true \
    && mkdir /data \
    && chown 65532:65532 /data

FROM mcr.microsoft.com/dotnet/runtime-deps:10.0
# The base image ships Ubuntu fixes days after they land, and the CI scan
# fails on any fixable HIGH. This targets the final platform, so the arm64
# push needs QEMU (release-server.yml).
# Reads only `main`, from a temporary sources copy: every package in this base
# image is in main, and the other components are ~30 MB of indexes that a
# slow mirror turned into a cancelled 5-minute CI job. Check again if this
# image ever installs a package from universe.
RUN mkdir /tmp/apt-main \
    && sed 's/^Components: .*/Components: main/' /etc/apt/sources.list.d/ubuntu.sources \
       > /tmp/apt-main/ubuntu.sources \
    && grep -qx 'Components: main' /tmp/apt-main/ubuntu.sources \
    && apt_main="-o Dir::Etc::SourceParts=/tmp/apt-main -o Dir::Etc::SourceList=/dev/null -o Acquire::Languages=none -o Acquire::Retries=5" \
    && apt-get $apt_main update \
    && DEBIAN_FRONTEND=noninteractive apt-get $apt_main upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /tmp/apt-main
COPY --from=publish --chown=65532:65532 /data /data
COPY --from=publish --chown=65532:65532 /out/blok-server /blok-server

WORKDIR /data
USER 65532:65532
EXPOSE 4000
ENTRYPOINT ["/blok-server"]
