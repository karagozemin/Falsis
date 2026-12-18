#!/usr/bin/env bash
# Deploys Falsis in dependency order: p/life -> p/trace -> p/replay -> r/arena -> r/arena/v2.
# PKGS picks the packages (default "life trace replay"; replay is the game-replay use case).
# REALMS picks the realms (default "arena arena/v2"; arena/v2 adds the data-availability calls).
# Works on Linux and macOS (bash 3.2+, perl).
#
#   ADDR=g1... KEY=mykey NET=testnet ./scripts/deploy.sh             # deploy to Onyx
#   ADDR=g1... KEY=mykey NET=testnet SIMULATE=1 ./scripts/deploy.sh  # gas + deposit only, nothing broadcast
#   ADDR=g1... KEY=mykey NET=mainnet ./scripts/deploy.sh             # PERMANENT paths, asks first
#
# ADDR must be the address of KEY (packages go under your own namespace).
# After each addpkg the script waits until the package status is "live"
# (published AND approved) before deploying the next one that imports it.
# It is resumable: live packages are skipped, inert ones are only waited for.
set -euo pipefail
: "${ADDR:?set ADDR to your g1 address}"
: "${KEY:?set KEY to your gnokey key name}"
NET="${NET:-testnet}"
GAS="${GAS:-60000000}"
FEE="${FEE:-120000ugnot}"          # >= 1ugnot per 1000 gas
MAXDEP="${MAXDEP:-8000000ugnot}"   # cap on the storage deposit per package
WAIT="${WAIT:-600}"                # seconds to wait for each activation
POLL="${POLL:-10}"                 # seconds between status queries
SIMULATE="${SIMULATE:-0}"
PKGS="${PKGS:-life trace replay}"
REALMS="${REALMS:-arena arena/v2}"
KEY_PASSWORD_FILE="${KEY_PASSWORD_FILE:-}"  # optional: read the key password from this file

case "$NET" in
  testnet) CHAIN=onyx-1;    REMOTE=https://rpc.onyx.testnets.gno.land:443; WEB=https://onyx.testnets.gno.land ;;
  mainnet) CHAIN=gnoland-1; REMOTE=https://rpc.gno.land:443;               WEB=https://gno.land ;;
  *) echo "NET must be testnet or mainnet"; exit 1 ;;
esac
command -v gnokey >/dev/null || { echo "gnokey not found in PATH"; exit 1; }
command -v perl   >/dev/null || { echo "perl not found in PATH"; exit 1; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/build/$NET"
rm -rf "$BUILD"; mkdir -p "$BUILD"
cp -R "$ROOT/gno/p" "$ROOT/gno/r" "$BUILD/"
# Tests stay in the repository; they are not worth a storage deposit.
find "$BUILD" -name '*_test.gno' -delete
find "$BUILD" -name '*_filetest.gno' -delete
grep -rl YOURADDR "$BUILD" | while read -r f; do perl -pi -e "s/YOURADDR/$ADDR/g" "$f"; done

if [ "$NET" = mainnet ] && [ "$SIMULATE" != 1 ]; then
  echo "About to publish PERMANENT mainnet paths:"
  for p in $PKGS; do echo "  gno.land/p/$ADDR/falsis/$p"; done
  for r in $REALMS; do echo "  gno.land/r/$ADDR/falsis/$r"; done
  printf "Type 'yes' to continue: "; read -r ok; [ "$ok" = yes ] || exit 1
fi

# gk_tx runs "gnokey maketx ...". With KEY_PASSWORD_FILE it feeds the key
# password on stdin; otherwise gnokey asks for it interactively.
gk_tx() {
  if [ -n "$KEY_PASSWORD_FILE" ]; then
    { cat "$KEY_PASSWORD_FILE"; echo; } | gnokey maketx "$1" -insecure-password-stdin "${@:2}"
  else
    gnokey maketx "$@"
  fi
}

# pkg_status prints one of: live, inert, absent, unknown.
# Only "live" counts as deployed and active. Any other answer, including a
# failed query or a status we do not recognise, is NOT success.
pkg_status() {
  local out
  if ! out="$(gnokey query vm/qpkgmeta_json -remote "$REMOTE" -data "$1" 2>&1)"; then
    if echo "$out" | grep -qiE 'not found|absent|no such|does not exist'; then echo absent; else echo unknown; fi
    return 0
  fi
  if   echo "$out" | grep -qE '"status"[[:space:]]*:[[:space:]]*"live"';   then echo live
  elif echo "$out" | grep -qE '"status"[[:space:]]*:[[:space:]]*"inert"';  then echo inert
  elif echo "$out" | grep -qE '"status"[[:space:]]*:[[:space:]]*"absent"'; then echo absent
  else echo unknown
  fi
}

wait_live() {
  local path="$1" waited=0 st
  echo "    waiting for $path to be live (max ${WAIT}s)..."
  while :; do
    st="$(pkg_status "$path")"
    case "$st" in
      live) echo "    live: $WEB/${path#gno.land/}"; return 0 ;;
      inert) echo "    inert: waiting for package approval" ;;
      absent) echo "    absent: not on chain (yet)" ;;
      *) echo "    status unknown; raw answer:"; gnokey query vm/qpkgmeta_json -remote "$REMOTE" -data "$path" 2>&1 | tail -3 | sed 's/^/      /' ;;
    esac
    if [ "$waited" -ge "$WAIT" ]; then
      echo "    $path is not live after ${WAIT}s (last status: $st). Stopping here."
      echo "    Re-run the same command later: live packages are skipped, inert ones are only waited for."
      exit 1
    fi
    sleep "$POLL"; waited=$((waited + POLL))
  done
}

# settled_status re-queries until the chain gives a definite answer (live,
# inert or absent). An "unknown" answer (RPC error, unexpected output) is
# never treated as "absent": publishing on a guess could put a second copy
# on a permanent path. If no definite answer comes within WAIT seconds, stop.
settled_status() { # path
  local path="$1" waited=0 st
  while :; do
    st="$(pkg_status "$path")"
    case "$st" in
      live|inert|absent) echo "$st"; return 0 ;;
    esac
    if [ "$waited" -ge "$WAIT" ]; then
      echo "    status of $path still unknown after ${WAIT}s; refusing to publish on a guess." >&2
      echo "    Check the RPC ($REMOTE) and re-run." >&2
      echo unknown; return 0
    fi
    echo "    status of $path unknown; asking again in ${POLL}s" >&2
    sleep "$POLL"; waited=$((waited + POLL))
  done
}

# verify_source compares every .gno file published at path with the local
# build. A live package with different code must never be treated as ours:
# mainnet paths are permanent, so a mismatch means "publish a new path".
verify_source() { # path dir
  local path="$1" dir="$2" f out remote local_
  [ "${SKIP_SOURCE_CHECK:-0}" = 1 ] && { echo "    source check SKIPPED (SKIP_SOURCE_CHECK=1)"; return 0; }
  for f in "$dir"/*.gno; do
    f="$(basename "$f")"
    if ! out="$(gnokey query vm/qfile -remote "$REMOTE" -data "$path/$f" 2>&1)"; then
      echo "    cannot read $path/$f on chain: $(echo "$out" | tail -1)"
      echo "    refusing to continue without a source check (SKIP_SOURCE_CHECK=1 to override)"; exit 1
    fi
    remote="$(printf '%s' "$out" | perl -0777 -ne 'print $1 if /data: (.*)\z/s' | perl -0777 -pe 's/\s+\z//')"
    local_="$(perl -0777 -pe 's/\s+\z//' "$dir/$f")"
    if [ "$remote" != "$local_" ]; then
      echo "    SOURCE MISMATCH: $path/$f on chain differs from $dir/$f"
      echo "    This path already holds other code. Publish under a new path (e.g. .../arena/v2)."; exit 1
    fi
  done
  echo "    source matches the local build ($(ls "$dir"/*.gno | wc -l | tr -d ' ') files)"
}

SIM_FAILED=0
deploy() { # kind name
  local path="gno.land/$1/$ADDR/falsis/$2"
  echo "==> $path"
  if [ "$SIMULATE" = 1 ]; then
    if gk_tx addpkg \
      -pkgpath "$path" -pkgdir "$BUILD/$1/$2" \
      -gas-fee "$FEE" -gas-wanted "$GAS" -max-deposit "$MAXDEP" \
      -simulate only -broadcast -chainid "$CHAIN" -remote "$REMOTE" "$KEY"; then
      echo "    simulation OK"
    else
      echo "    SIMULATION FAILED (if this package imports one that is not live yet, that is the likely cause)"
      SIM_FAILED=$((SIM_FAILED + 1))
    fi
    return 0
  fi
  # Resumable: never re-publish a package that is already on chain, and
  # publish only when the chain says the path is absent.
  local st
  st="$(settled_status "$path")"
  case "$st" in
    live)   echo "    already live"; verify_source "$path" "$BUILD/$1/$2"; return 0 ;;
    inert)  echo "    already published, waiting for approval"; wait_live "$path"; verify_source "$path" "$BUILD/$1/$2"; return 0 ;;
    absent) echo "    absent: publishing" ;;
    *)      exit 1 ;;
  esac
  gk_tx addpkg \
    -pkgpath "$path" -pkgdir "$BUILD/$1/$2" \
    -gas-fee "$FEE" -gas-wanted "$GAS" -max-deposit "$MAXDEP" \
    -broadcast -chainid "$CHAIN" -remote "$REMOTE" "$KEY"
  wait_live "$path"
  verify_source "$path" "$BUILD/$1/$2"
}

for p in $PKGS; do deploy p "$p"; done
for r in $REALMS; do deploy r "$r"; done
echo
if [ "$SIMULATE" = 1 ]; then
  echo "Simulation only: nothing was broadcast. Note GAS USED and the storage deposit above."
  if [ "$SIM_FAILED" -gt 0 ]; then
    echo "$SIM_FAILED simulation(s) FAILED. On a fresh namespace trace/arena cannot simulate until life/trace are live."
    exit 1
  fi
else
  for r in $REALMS; do echo "Realm: $WEB/r/$ADDR/falsis/$r"; done
fi
