#!/bin/bash
# Installs Playwright's apt OS deps for the given browsers.
# `playwright install-deps` always runs `apt-get update` first. When the
# mirror's DNS fails, each index waits about 20s, which adds minutes. So try
# the image's package lists plus the seeded .debs first, and fall back to the
# full install-deps (with update) when that is not enough.
# Usage: install-os-deps.sh <browser>...
# Keep it bash 3.2 safe: the unit test runs it on macOS.
set -uo pipefail

APT_DIR="${BLOK_APT_DIR:-/etc/apt}"
OS_RELEASE="${BLOK_OS_RELEASE:-/etc/os-release}"

# Runner image ubuntu26/20261207.23 booted once with no Ubuntu archive source:
# apt-get update read only packages.microsoft.com, so the fonts in universe
# were "unable to locate". Add one from the image's own mirror list.
ensure_ubuntu_universe() {
  local universe='^[[:space:]]*(Components:|deb[[:space:]]).*[[:space:]]universe([[:space:]]|$)'
  if grep -qsE "$universe" "$APT_DIR/sources.list" "$APT_DIR"/sources.list.d/*; then
    return
  fi
  local file="$APT_DIR/sources.list.d/blok-ubuntu.sources"
  local codename uri keyring=/usr/share/keyrings/ubuntu-archive-keyring.gpg
  codename="$(sed -n 's/^VERSION_CODENAME=//p' "$OS_RELEASE" 2>/dev/null | tr -d '"')"
  echo "::warning title=Playwright OS deps::No apt source has Ubuntu universe; adding ${file}"
  grep -rH . "$APT_DIR/sources.list" "$APT_DIR/sources.list.d" 2>/dev/null
  if [[ -z "$codename" ]]; then
    return
  fi
  uri="http://archive.ubuntu.com/ubuntu/"
  if [[ -s "$APT_DIR/apt-mirrors.txt" ]]; then
    uri="mirror+file:$APT_DIR/apt-mirrors.txt"
  fi
  {
    echo "Types: deb"
    echo "URIs: $uri"
    echo "Suites: $codename $codename-updates $codename-security"
    echo "Components: main universe"
    if [[ -f "$keyring" ]]; then
      echo "Signed-By: $keyring"
    fi
  } | sudo tee "$file" >/dev/null
}

full_install() {
  echo "Falling back to the full playwright install-deps (runs apt-get update)"
  ensure_ubuntu_universe
  local log status errors
  log="$(mktemp)"
  npx playwright install-deps "$@" 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  if (( status != 0 )); then
    # The step's only annotation is otherwise "exit code 1"; this puts apt's
    # reason where the Production Readiness explainer reads it.
    errors="$(grep -E '^E: ' "$log" | head -5)"
    if [[ -z "$errors" ]]; then
      errors="playwright install-deps exited with code $status"
    fi
    while IFS= read -r line; do
      echo "::error title=Playwright OS deps failed::$line"
    done <<<"$errors"
  fi
  rm -f "$log"
  exit "$status"
}

# The dry run simulates `apt-get install -s` with the current lists and exits
# non-zero when it would install anything, or when a package is unknown.
if out="$(npx playwright install-deps --dry-run "$@" 2>&1)"; then
  echo "$out"
  exit 0
fi
echo "$out"

# Playwright lists each missing package as "  <name>".
missing=()
while IFS= read -r name; do
  missing+=("$name")
done < <(sed -n 's/^  \([a-z0-9][a-z0-9.+:~-]*\)$/\1/p' <<<"$out")

if (( ${#missing[@]} == 0 )); then
  full_install "$@"
fi

# Never wrap this in `timeout`: killing dpkg mid-install leaves its lock held.
if ! sudo apt-get install -y --no-install-recommends "${missing[@]}"; then
  full_install "$@"
fi

if ! npx playwright install-deps --dry-run "$@"; then
  full_install "$@"
fi
