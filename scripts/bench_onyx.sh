#!/usr/bin/env bash
# Repeats the measured calls on Onyx and appends one TSV row per transaction.
# Uses the falsis CLI to build every transaction and -max-deposit caps on all
# of them. Needs two keys whose passwords are in ~/.falsis/<key>.password.
#
#   ADDR=g1... PROPOSER=falsis CHALLENGER=bob ./scripts/bench_onyx.sh out.tsv
set -uo pipefail
OUT="${1:?output tsv}"
: "${ADDR:?deployer address}"
PROPOSER="${PROPOSER:-falsis}"
CHALLENGER="${CHALLENGER:-bob}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
F="$ROOT/cmd/falsis/falsis"
P="gno.land/r/$ADDR/falsis/arena"
U="https://raw.githubusercontent.com/karagozemin/falsis/main/demo/bench"
TMP="$(mktemp -d)"
mkdir -p "$ROOT/demo/bench"
[ -s "$OUT" ] || printf 'call\tclaim\tgas_used\tstorage_fee\ttotal_cost\theight\ttx\n' > "$OUT"

# run <cmdfile> <key> <label>: executes the gnokey command the CLI printed.
run() {
  local cmd res
  cmd="$(grep -v '^#' "$1" | sed -n '/^gnokey maketx/,$p' | tr -d '\\\n' | sed 's/gnokey maketx call/gnokey maketx call -insecure-password-stdin/')"
  res="$( { cat "$HOME/.falsis/$2.password"; echo; } | eval "$cmd" 2>&1 )"
  local id gas fee total h tx
  id="$(printf '%s\n' "$res" | sed -n 's/^(\([0-9]*\) int)$/\1/p' | head -1)"
  gas="$(printf '%s\n' "$res" | sed -n 's/^GAS USED: *//p')"
  fee="$(printf '%s\n' "$res" | sed -n 's/^STORAGE FEE: *//p')"
  total="$(printf '%s\n' "$res" | sed -n 's/^TOTAL TX COST: *//p')"
  h="$(printf '%s\n' "$res" | sed -n 's/^HEIGHT: *//p')"
  tx="$(printf '%s\n' "$res" | sed -n 's/^TX HASH: *//p')"
  if [ -z "$tx" ]; then echo "FAILED $3:"; printf '%s\n' "$res" | grep -v '^ *[0-9]\+  ' | tail -5; return 1; fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$3" "${id:-$4}" "$gas" "$fee" "$total" "$h" "$tx" >> "$OUT"
  echo "$3 ${id:-$4}: gas $gas, storage $fee, tx $tx"
  LAST_ID="$id"
}

lie() { # seed nametag noboards
  local extra=""; [ "$3" = 1 ] && extra="-no-boards"
  "$F" propose -seed "$1" -gens 1024 -cheat 617 -window 300 $extra -max-deposit 2000000ugnot \
    -uri "$U/$2.json" -pkg "$P" -key "$PROPOSER" -out "$ROOT/demo/bench/$2.json" > "$TMP/open" 2>/dev/null
  run "$TMP/open" "$PROPOSER" "OpenClaim(lie,$([ "$3" = 1 ] && echo hash-only || echo full))" || return 1
  local id="$LAST_ID"
  "$F" watch -trace "$ROOT/demo/bench/$2.json" -claim "$id" -pkg "$P" -key "$CHALLENGER" -max-deposit 200000ugnot > "$TMP/ch" 2>&1
  run "$TMP/ch" "$CHALLENGER" "Challenge($([ "$3" = 1 ] && echo hash-only || echo full))" "$id"
}

honest() { # seed nametag
  "$F" propose -seed "$1" -gens 1024 -window 30 -max-deposit 2000000ugnot \
    -uri "$U/$2.json" -pkg "$P" -key "$PROPOSER" -out "$ROOT/demo/bench/$2.json" > "$TMP/open" 2>/dev/null
  run "$TMP/open" "$PROPOSER" "OpenClaim(honest)"
  echo "$LAST_ID" >> "$TMP/honest_ids"
}

honest diehard honest-diehard
honest gosper honest-gosper
lie random:7 lie-random7 0
lie random:8 lie-random8 0
lie random:9 lie-hashonly-random9 1
lie random:10 lie-hashonly-random10 1
cp "$TMP/honest_ids" "$ROOT/demo/bench/honest_ids.txt"
echo "honest claims to finalize after their window: $(tr '\n' ' ' < "$TMP/honest_ids")"
