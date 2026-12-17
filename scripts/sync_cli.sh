#!/usr/bin/env bash
# Copies the on-chain pure packages into the CLI so off-chain and on-chain
# code are byte-identical (only the import path line differs).
# Run after any change to gno/p/*; CI can run it and `git diff --exit-code`.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
for p in life trace; do
  dst="$ROOT/cmd/proofstep/internal/$p"
  rm -rf "$dst"; mkdir -p "$dst"
  for f in "$ROOT"/gno/p/$p/*.gno; do
    case "$f" in *_test.gno) continue;; esac
    cp "$f" "$dst/$(basename "${f%.gno}").go"
  done
done
perl -pi -e 's#"gno.land/p/[^"]*/proofstep/life"#"proofstep/internal/life"#' "$ROOT"/cmd/proofstep/internal/trace/*.go
echo "synced"
