#!/usr/bin/env bash
# Runs the pure Gno packages under the regular Go toolchain.
# Gno is a subset of Go, so p/life and p/trace compile as Go unchanged:
# this script copies *.gno -> *.go into a scratch module, rewrites the
# on-chain import path to the local one, and runs `go test`.
# The realm (r/arena) uses Gno-only builtins (realm, cross) and must be
# tested with `gno test` instead.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/life" "$TMP/trace"
for f in "$ROOT"/gno/p/life/*.gno; do cp "$f" "$TMP/life/$(basename "${f%.gno}").go"; done
for f in "$ROOT"/gno/p/trace/*.gno; do cp "$f" "$TMP/trace/$(basename "${f%.gno}").go"; done
perl -pi -e 's#"gno.land/p/[^"]*/proofstep/life"#"mirror/life"#' "$TMP"/trace/*.go
printf 'module mirror\n\ngo 1.21\n' > "$TMP/go.mod"
cd "$TMP"
go vet ./...
go test -count=1 -v ./... "$@"
