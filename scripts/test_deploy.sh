#!/usr/bin/env bash
# Regression tests for scripts/deploy.sh against a fake gnokey.
# Nothing touches a network. Each case sets the package status the fake chain
# reports and checks the exit code and how many transactions were sent.
#
#   ./scripts/test_deploy.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK" "$ROOT/build/testnet"' EXIT
ADDR=g1fakeaddr000000000000000000000000000000

mkdir -p "$WORK/bin"
cat > "$WORK/bin/gnokey" <<'FAKE'
#!/usr/bin/env bash
# Fake gnokey. State lives in $FAKE_DIR:
#   status            default status for every path: live|inert|absent|unknown|unknown-then-absent
#   maketx.log        one line per maketx call
#   published/<path>  marks a path published by addpkg (it then reports live)
#   queries           count of status queries (for unknown-then-absent)
set -u
d="$FAKE_DIR"
if [ "$1" = query ]; then
  kind="$2"; path=""
  while [ $# -gt 0 ]; do [ "$1" = -data ] && path="$2"; shift; done
  case "$kind" in
    vm/qpkgmeta_json)
      n=$(( $(cat "$d/queries" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$d/queries"
      if [ -e "$d/published/$(echo "$path" | tr / _)" ]; then echo '{"status":"live"}'; exit 0; fi
      case "$(cat "$d/status")" in
        live)   echo '{"status":"live"}' ;;
        inert)  echo '{"status":"inert"}' ;;
        absent) echo 'package not found' >&2; exit 1 ;;
        unknown) echo 'connection refused' >&2; exit 1 ;;
        unknown-then-absent)
          if [ "$n" -le 2 ]; then echo 'timeout' >&2; exit 1; else echo 'package not found' >&2; exit 1; fi ;;
      esac ;;
    vm/qfile)
      # path = gno.land/<kind>/<addr>/falsis/<name>/<file>
      rel="${path#gno.land/}"; k="${rel%%/*}"; rest="${rel#*/*/falsis/}"
      printf 'height: 1\ndata: '; cat "$FAKE_BUILD/$k/$rest" ;;
  esac
  exit 0
fi
if [ "$1" = maketx ]; then
  echo "$*" >> "$d/maketx.log"
  case "$*" in *"-simulate only"*) [ -e "$d/simfail" ] && exit 1; exit 0 ;; esac
  path=""; while [ $# -gt 0 ]; do [ "$1" = -pkgpath ] && path="$2"; shift; done
  touch "$d/published/$(echo "$path" | tr / _)"
  exit 0
fi
exit 0
FAKE
chmod +x "$WORK/bin/gnokey"

PASS=0; FAIL=0
run_case() { # name status want_exit want_maketx [extra env...]
  local name="$1" status="$2" want_exit="$3" want_tx="$4"; shift 4
  local d="$WORK/$name"; mkdir -p "$d/published"
  echo "$status" > "$d/status"; : > "$d/maketx.log"
  env PATH="$WORK/bin:$PATH" FAKE_DIR="$d" FAKE_BUILD="$ROOT/build/testnet" \
    ADDR="$ADDR" KEY=fake NET=testnet WAIT=2 POLL=1 "$@" \
    "$ROOT/scripts/deploy.sh" > "$d/out" 2>&1
  local got_exit=$? got_tx; got_tx=$(wc -l < "$d/maketx.log" | tr -d ' ')
  if [ "$got_exit" = "$want_exit" ] && [ "$got_tx" = "$want_tx" ]; then
    echo "PASS $name (exit $got_exit, maketx $got_tx)"; PASS=$((PASS + 1))
  else
    echo "FAIL $name: exit $got_exit (want $want_exit), maketx $got_tx (want $want_tx)"
    sed 's/^/     /' "$d/out" | tail -15; FAIL=$((FAIL + 1))
  fi
}

run_case live                live                0 0
run_case absent              absent              0 3
run_case unknown             unknown             1 0
run_case unknown_then_absent unknown-then-absent 0 3
run_case inert_timeout       inert               1 0
mkdir -p "$WORK/simfail"; touch "$WORK/simfail/simfail"
run_case simfail             absent              1 3 SIMULATE=1

echo "$PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
