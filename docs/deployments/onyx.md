# Onyx testnet deployment and live demo

Network `onyx-1`, RPC `https://rpc.onyx.testnets.gno.land:443`, recorded 2026-12-17 (UTC).
Gas price at the time: 1 ugnot per 1,000 gas (from the node's simulation answer).

Deployer `falsis`: `g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz`
Challenger `bob`: `g1eq02erdfs0d2vfu44wy9zntk3h5ask4r7twzuf`
Both are demo wallets funded from the Onyx faucet. Every claim below was opened by the team's own wallet; the lying claims are deliberate demo data.

Arena: https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena

## Toolchain

The nodes report version `v1.0.0-rc.0`, but their `chain/banker`, `chain/runtime` and `chain/runtime/unsafe` sources (read back with `vm/qfile`) are identical to gno master from 2026-08-12 (`33763e82`) onward. Tests were run with gno master `b7190c08` (2026-12-17); see `docs/test-results/gnovm.txt`. The gno `v1.0.0` tag does **not** match the chain: it has no `chain/runtime/unsafe`, and its `gnokey` cannot decode the chain's `bank.TransferEvent`.

## Packages

Published by `ADDR=g194dl… KEY=falsis NET=testnet ./scripts/deploy.sh` (full log: `onyx-deploy.log`). Each package went inert → live, and its on-chain `.gno` files were compared with the local build.

| Package | Block | Gas used | Tx hash |
|---|---|---|---|
| `p/g194dl…cvpz/falsis/life` | 1933145 | 16,664,241 | `ic+kvS04oFPhpnojrUawkm41HPvVq+Jry/84wH/QxxQ=` |
| `p/g194dl…cvpz/falsis/trace` | 1933158 | 11,395,833 | `Zk0A2IW4Re11Tn7aQJE09oHxonPY258/nXh1Labwc3M=` |
| `r/g194dl…cvpz/falsis/arena` | 1933170 | 26,805,908 | `FUbXg/tgUyJFp2A2fqHI3Bvs+QhKjBU7OV2nRDVtZYM=` |

## Demo transactions

| # | Step | Signer | Block | Gas used | Storage fee | Total tx cost | Tx hash |
|---|---|---|---|---|---|---|---|
| 1 | `OpenClaim` honest, R-pentomino, 1,024 gens, window 30 | falsis | 1933192 | 39,973,896 | 1,162,500 ugnot (11,625 B) | 1,262,500 ugnot | `9ye5wRdvqpPY9npOt2uXJE003UT8N8hccTnIXvPbA3o=` |
| 2 | `OpenClaim` lie at gen 617, full boards, window 300 | falsis | 1933195 | 39,902,445 | 1,129,800 ugnot | 1,229,800 ugnot | `r1fB600uDTKaGKRQAoVW4HWOwKutPy3TzlfnlODlZdU=` |
| 2 | `falsis watch` (live `ClaimInfo` check) → fraud at 617, exit code 3 | bob | — | — | — | — | — |
| 2 | `Challenge` gen 617, full board | bob | 1933201 | 45,753,132 | 43,700 ugnot (437 B) | 143,700 ugnot | `cPm8x//wOGYKmiP2lJMOk+sebaJwJT0lWlfaJV3d/00=` |
| 1 | `Finalize` at block 1933212 (deadline 1933222) | bob | — | — | — | rejected in simulation: `challenge window open until block 1933222` | — |
| 1 | `Finalize` after the deadline, by a third party | bob | 1933226 | 5,161,649 | 1,000 ugnot (10 B) | 101,000 ugnot | `wBtcYJv1FadUCoJmPE5vu1widtdxc72abw8nDWjgBSo=` |
| 3 | `OpenClaim` lie at gen 617, hash-only trace (`-no-boards`), Acorn | falsis | — | 40,220,944 | — | — | `ZbIOtJ5/IqYjCeH+gnZANtV4l0CPrkjZTFeyLeJMkOE=` |
| 3 | `Challenge` gen 617, leaf hash only | bob | 1933232 | 34,036,985 | 7,900 ugnot | — | `Vt5TPbIAM22ceYHtc5nKUu3kz+8ZoB9Q6L+ZKOZuuvY=` |

Balances checked around the payouts:

- Bob before the challenge on claim 2: 10,000,000 ugnot. After: 10,856,300 ugnot = + 1,000,000 bond − 100,000 gas fee − 43,700 storage fee.
- Proposer before `Finalize(1)`: 75,655,500 ugnot. After: 76,655,500 ugnot = + 1,000,000 bond (bob paid the gas).

Final state: 3 claims, 0 open, 2 slashed, 1 final, 0 GNOT locked, 2 GNOT slashed.

## Rejected calls (FR-06, simulation against live state, nothing broadcast)

Run with `gnokey maketx call … -simulate only` after the demo above. Every call was refused by the realm, so no state, counter or balance could change.

| Call | Claim state | Realm answer |
|---|---|---|
| `Challenge(2, …)` again, valid proof | slashed | `arena: claim is slashed` |
| `Challenge(1, …)` | final | `arena: claim is final` |
| `Finalize(1)` again | final | `arena: claim is final` |
| `Finalize(2)` | slashed | `arena: claim is slashed` |
| `Finalize(99)` | does not exist | `arena: no claim #99` |
| `Finalize(1)` with `-send 5ugnot` | final | `arena: this call takes no coins; remove -send` |
| `Bench(seed, 2)` with `-send 5ugnot` | — | `arena: this call takes no coins; remove -send` |

## Repeated measurements (FR-13): three runs, median and range

Runs 2 and 3 were made by `scripts/bench_onyx.sh` (raw rows with tx hashes: [`onyx-bench.tsv`](onyx-bench.tsv)), with `-max-deposit` caps on every transaction (2 GNOT for `OpenClaim`, 0.2 GNOT for `Challenge`, 0.1 GNOT for `Finalize`): all stayed under their cap (FR-12). Seeds differ between runs (R-pentomino, Acorn, Diehard, Gosper, `random:7`–`random:10`), and every lie is at generation 617.

| Call | Claims | Gas used, median | Gas range | Storage fee, median |
|---|---|---|---|---|
| `OpenClaim`, honest, 1,024 gens | #1, #4, #5 | 40,378,406 | 39,973,896 – 40,620,050 | 1,131,400 ugnot |
| `OpenClaim`, lie, full boards | #2, #6, #7 | 40,735,055 | 39,902,445 – 40,920,288 | 1,130,600 ugnot |
| `OpenClaim`, lie, hash only | #3, #8, #9 | 41,186,579 | 40,220,944 – 41,350,645 | 1,133,450 ugnot |
| `Challenge`, full board | #2, #6, #7 | 45,753,132 | 45,748,482 – 45,869,615 | 42,900 ugnot |
| `Challenge`, leaf hash only | #3, #8, #9 | 34,130,888 | 34,036,985 – 34,188,699 | 7,900 ugnot |
| `Finalize` | #1, #4, #5 | 5,198,146 | 5,161,649 – 5,198,379 | 500 ugnot |
| `Bench(rpentomino, 64)` (simulated) | — | 201,690,631 | 201,690,610 – 201,690,631 | 500 ugnot |

After all runs: 9 claims, 6 slashed, 3 final, 0 GNOT locked.

## arena2 and p/replay (2026-12-18)

Two more packages, published with `scripts/deploy.sh` (`REALMS=arena2`, `PKGS="life trace replay"`); both auto-enabled on Onyx and their on-chain source matches the local build.

| Package | Block | Gas used | Tx hash |
|---|---|---|---|
| `r/…/falsis/arena2` (data availability) | 1938096 | 38,341,157 | `SGwz4CN21Bmku9hdz3FOLAA42xfKh6AB9qCACOTySas=` |
| `p/…/falsis/replay` (game replays) | 1938311 | 10,832,757 | `4ETKKZ01G7DUKLtWZDSQAnaHDlLuR4cCwbFd5MVHAGE=` |

arena2 demo, traces withheld on purpose: claim #1 bisected in 10 requests and slashed at 617, claim #2 slashed by timeout (`SlashSilent`), claim #3 answered a spot check and was finalized. Every transaction: [`DATA_AVAILABILITY.md`](../DATA_AVAILABILITY.md#live-run-on-onyx-2026-12-18).

`arena2` is now a prototype (source in `gno/r/prototypes/arena2/`): a review found that it paid request bonds to the revealer, so a liar could win back its bond. Arena v2 below replaces it.

## arena/v2 (2026-12-18)

| Package | Block | Gas used | Tx hash |
|---|---|---|---|
| `r/…/falsis/arena3` (prototype: escrow, heavy storage) | 1938939 | — | `+j+6cU5AMe8STm22dENVgg2bKWk82A88xjuzbakiVWw=` |
| `r/…/falsis/arena/v2` (escrow + packed storage) | 1939062 | 41,370,228 | `qg1HwZmBTomZcZYFNOchRoGTBK40bQMedlKHjRetHOc=` |

Both auto-enabled; arena/v2's on-chain source matches the local build. arena3 ran one bisection (slashed at 617, watcher net only +76,400 ugnot because of storage deposits) and one honest finalize. Arena v2 demo, traces withheld: claim #1 bisected in 10 requests and slashed at 617 (watcher net +966,600 ugnot), claim #2 answered once and was slashed by timeout, claim #3 answered a spot check and was finalized. Every transaction: [`DATA_AVAILABILITY.md`](../DATA_AVAILABILITY.md#live-run-on-onyx-2026-12-18).

Onyx totals for the shipped realms (`arena` + `arena/v2`) after the demos: 12 claims, 8 slashed (one of them by timeout), 4 final. Five more were opened later for the Hunt view ([below](#open-claims-for-the-hunt-view-2026-12-18)). Prototypes: `arena2` 3 claims (2 slashed, 1 final), `arena3` 2 claims (1 slashed, 1 final). 0 GNOT locked in all of them.

## Bench (simulation only, nothing broadcast)

| Call | Gas used | Result |
|---|---|---|
| `Bench(rpentomino, 64)` | 201,690,610 | returned 69, same as the CLI's local value; storage 5 B |
| `Bench(rpentomino, 1024)` | > 3,000,000,000 | **out of gas at the block gas limit** (`MaxGas` 3,000,000,000 in Onyx consensus params) |

Running 1,024 generations on-chain does not fit in one Onyx block. The same 1,024-generation claim was refuted by one `Challenge` of 45.8M gas (full board) or 34.0M gas (hash only).

## Limits of these numbers

- The "storage fee" column is what the node reported as `STORAGE FEE`.
- These figures are from Onyx. They are not mainnet figures.
- The trace URIs point at `raw.githubusercontent.com/karagozemin/falsis/main/demo/…` (repository https://github.com/karagozemin/Falsis). All three resolve, and the `root` in each downloaded file equals the root stored in its claim (`ClaimInfo`).

## Open claims for the Hunt view (2026-12-18)

So the web app's Hunt view always has something real to catch, Bob (`g1eq02er…wzuf`) opened five claims on `r/…/falsis/arena` with the longest window the realm allows (200,000 blocks). Their traces, with boards, are public at `https://falsis.vercel.app/traces/`. A visitor who slashes one signs the `Challenge` in Adena and receives the 1 GNOT bond.

| Claim | Seed | Lie | Block | Tx hash |
|---|---|---|---|---|
| #10 | Acorn | generation 333 | 1950426 | `FY8/cCjYedQBKouRAsHsCtbbljivfqlw0NTIDvc1vyU=` |
| #11 | R-pentomino | generation 777 | 1950428 | `hkxnDCtyZxS18lfnyAgIm/ua93S4XdFVewR2tTruIHE=` |
| #12 | Gosper glider gun | generation 501 | 1950429 | `YQ+mfzO0KIi8blB9mCK5gfvM2h0BiCNEW7BfD4QfQF4=` |
| #13 | Diehard | generation 64 | 1950431 | `kxgCUdXZChADkyIQ6b2aZjAgkBq2kx+m2DMzl4joQUU=` |
| #14 | Glider | none (honest) | 1950433 | `SEoPyzXqOYkYQjOQkFC2gvhE/3mrDkBMCm0ImCyS5uo=` |

Each cost Bob about 1.18 GNOT in gas and storage plus the 1 GNOT bond. Before publishing, the Challenge arguments the browser builds for claim #10 were simulated against Onyx (`-simulate only`, 45,787,095 gas, `ClaimSlashed`); nothing was broadcast.
