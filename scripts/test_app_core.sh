#!/usr/bin/env bash
# Checks that app/falsis-core.js computes exactly what the Go CLI computes:
# trace file, OpenClaim arguments and Challenge arguments. Needs node and go.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
(cd "$ROOT/cmd/falsis" && go build -o "$TMP/falsis" .)
F="$TMP/falsis"
fail=0
for seed in acorn rpentomino gosper; do
  "$F" propose -seed "$seed" -gens 1024 -cheat 617 -uri https://raw.githubusercontent.com/x/y/main/t.json -out "$TMP/t.json" > "$TMP/open.txt" 2>/dev/null
  "$F" watch -trace "$TMP/t.json" -offline > "$TMP/watch.txt" 2>/dev/null || true
  "$F" seed "$seed" > "$TMP/seed.hex"
  node - "$ROOT/app/falsis-core.js" "$TMP" "$seed" <<'JS' || fail=1
const [core, T, name] = process.argv.slice(2);
const F = require(core), fs = require("fs");
const args = (f) => [...fs.readFileSync(T + "/" + f, "utf8").matchAll(/-args '([^']*)'/g)].map((m) => m[1]);
const seed = F.boardFromHex(fs.readFileSync(T + "/seed.hex", "utf8").trim());
const t = F.build(seed, 1024, 617), go = JSON.parse(fs.readFileSync(T + "/t.json"));
const tf = F.traceFile(seed, 1024, t, true);
const open = [F.boardHex(seed), F.boardHex(t.boards[1024]), "1024", tf.root, F.encodePath(F.proof(t.leaves, 0)), F.encodePath(F.proof(t.leaves, 1024))];
const r = F.check(go);
const ch = [String(r.firstBad), F.boardHex(r.prev), r.prevPath, r.claimedArg, r.claimedPath];
const ok = JSON.stringify(tf) === JSON.stringify(go) && open.join() === args("open.txt").slice(0, 6).join() && ch.join() === args("watch.txt").slice(1).join();
console.log((ok ? "PASS " : "FAIL ") + name + ": trace file, OpenClaim args, Challenge args");
process.exit(ok ? 0 : 1);
JS
done
exit $fail
