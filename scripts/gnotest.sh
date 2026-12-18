#!/usr/bin/env bash
# Runs all three packages under the real GnoVM.
# The sources use the placeholder namespace YOURADDR (uppercase, not a valid
# package path element), so this copies gno/ to build/gnotest with a valid
# local test namespace and runs `gno test` there. gnowork.toml links the
# local packages so p/trace and r/arena resolve their imports locally.
#
#   ./scripts/gnotest.sh            # namespace "falsistest"
#   NS=g1abc... ./scripts/gnotest.sh  # test under your real address
set -euo pipefail
command -v gno >/dev/null || { echo "gno not found in PATH (see docs.gno.land/builders/install)"; exit 1; }
NS="${NS:-falsistest}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/build/gnotest"
rm -rf "$OUT"; mkdir -p "$OUT"
cp -R "$ROOT/gno/." "$OUT/"
grep -rl YOURADDR "$OUT" | while read -r f; do perl -pi -e "s/YOURADDR/$NS/g" "$f"; done
cd "$OUT"
echo "gno test under namespace $NS"
gno test ./p/life ./p/trace ./p/replay ./r/arena ./r/arena/v2 ./r/prototypes/arena2 ./r/prototypes/arena3 -v "$@"
