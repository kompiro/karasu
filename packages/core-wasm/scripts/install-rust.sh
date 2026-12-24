#!/usr/bin/env bash
# Installs rustup and the toolchain rust-toolchain.toml pins, without touching
# PATH or the dev container image. Safe to run again.
set -euo pipefail

RUSTUP_VERSION=1.29.4
here=$(cd "$(dirname "$0")/.." && pwd)
rustup="$HOME/.cargo/bin/rustup"

if [ ! -x "$rustup" ]; then
  target="$(uname -m)-unknown-linux-gnu"
  url="https://static.rust-lang.org/rustup/archive/$RUSTUP_VERSION/$target/rustup-init"
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL -o "$tmp/rustup-init" "$url"
  echo "$(curl -fsSL "$url.sha256" | cut -d' ' -f1)  $tmp/rustup-init" | sha256sum -c -
  chmod +x "$tmp/rustup-init"
  "$tmp/rustup-init" -y --no-modify-path --profile minimal --default-toolchain none
fi
cd "$here"
"$rustup" toolchain install
"$HOME/.cargo/bin/cargo" --version
