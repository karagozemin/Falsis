#!/usr/bin/env bash
# Type-checks and exercises r/arena under the Go toolchain by substituting
# Go stubs for the Gno-only builtins (realm, address) and the chain stdlib.
# This catches type errors and logic bugs in the realm; the final word on
# Gno compatibility is still `gno test` / gnodev (see README).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
S="$ROOT/scripts/stubs"

mkdir -p "$TMP/banker" "$TMP/runtime/unsafe" "$TMP/life" "$TMP/trace" "$TMP/arena"
cp "$S/chain.go" "$TMP/"
cp "$S/banker/banker.go" "$TMP/banker/"
cp "$S/runtime/runtime.go" "$TMP/runtime/"
cp "$S/runtime/unsafe/unsafe.go" "$TMP/runtime/unsafe/"
for p in life trace arena; do
  dir="$ROOT/gno/p/$p"; [ -d "$dir" ] || dir="$ROOT/gno/r/$p"
  for f in "$dir"/*.gno; do
    case "$f" in *_gnovm_test.gno) continue;; esac   # needs the real GnoVM
    cp "$f" "$TMP/$p/$(basename "${f%.gno}").go"
  done
done
cp "$S/arena_stub.go.txt" "$TMP/arena/zz_stub.go"
cp "$S/arena_flow_test.go.txt" "$TMP/arena/flow_test.go"
[ -n "${EXTRA_TEST:-}" ] && cp "$EXTRA_TEST" "$TMP/arena/extra_test.go"
perl -pi -e 's#"gno.land/p/[^"]*/proofstep/(life|trace)"#"chain/$1"#' "$TMP"/trace/*.go "$TMP"/arena/*.go
printf 'module chain\n\ngo 1.21\n' > "$TMP/go.mod"
cd "$TMP"
go vet ./...
go test -count=1 ./... "$@"
