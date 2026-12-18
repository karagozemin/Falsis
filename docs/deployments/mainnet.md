# Mainnet deployment (gnoland-1)

Network `gnoland-1`, RPC `https://rpc.gno.land:443`. Recorded 2026-12-17 (UTC).

| | |
|---|---|
| Realm | `gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena` |
| Page | https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena |
| Packages | `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/life`, `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/trace` |
| Deployer | `g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz` |
| Source | commit `ef96ade` of https://github.com/karagozemin/Falsis, `YOURADDR` replaced by the deployer address, `*_test.gno` removed (what `scripts/deploy.sh` builds) |

## Status: live

Mainnet runs the `inert` code submission policy (`params/vm:p:code_submission_policy`). `addpkg` stores a package without running it, and it becomes callable once an address in `params/vm:p:pkg_approvers` sends `enablepkg`. All three packages were published on 2026-12-17 and enabled by the Gno package approvers; the arena became `live` on 2026-12-18 at about 01:50 UTC.

Source check after activation (2026-12-18): every `.gno` file listed on chain by `vm/qfile` was read back and compared with the local build (`YOURADDR` replaced, `*_test.gno` removed). All six files are byte-identical, and there are no extra files on chain.

| Package | Files on chain | Source |
|---|---|---|
| `p/…/falsis/life` | `codec.gno`, `life.gno`, `svg.gno`, `gnomod.toml` | identical |
| `p/…/falsis/trace` | `trace.gno`, `gnomod.toml` | identical |
| `r/…/falsis/arena` | `arena.gno`, `render.gno`, `gnomod.toml` | identical |

The realm answers `ClaimCount()` and renders its home page at https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena.

| Package | Block | Gas used | Tx hash | Status |
|---|---|---|---|---|
| `p/…/falsis/life` | 2356579 | 16,663,311 | `x9AJqL+Zu97s1e4ontmJR6vaj17b7VzmoFmExxoYukY=` | live |
| `p/…/falsis/trace` | 2356759 | 11,395,957 | `r1tQuVXEFU01SGVw/k2tqGeeQ+OG3HaHyO6xWg/V0p8=` | live |
| `r/…/falsis/arena` | 2356760 | 26,806,032 | `t79d/+PQT3GCgEH5YGHqUK8mLEPFJwu5seauZ1jVbyQ=` | live |

Before publishing, all three passed `SIMULATE=1` on mainnet (gas 16.7M, 11.4M, 26.8M) and every target path was `absent`.

The packages have no `init()` and no state that depends on the enable height, so enabling them later changed nothing in how they behave.

Check the status yourself:

```bash
gnokey query vm/qpkgmeta_json -remote https://rpc.gno.land:443 \
  -data gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena
```

## Live demo on mainnet

Run on 2026-12-18 (UTC) right after activation, with the same CLI and the same public trace files as the Onyx demo (`demo/lie.json`, `demo/honest.json`; both downloaded from their URLs and compared byte for byte with the local files first). One wallet played both roles, so the bond of the slashed claim went back to the same address; the slash itself is the real on-chain verdict. Gas price on mainnet: 1 ugnot per 1,000 gas, the same as Onyx.

| # | Step | Block | Gas used | Storage fee | Total tx cost | Tx hash |
|---|---|---|---|---|---|---|
| 1 | `OpenClaim`: R-pentomino, 1,024 gens, **lie at generation 617**, full boards, window 300 | 2360086 | 40,011,704 | 1,162,200 ugnot (11,622 B) | 1,262,200 ugnot | `SZPU4/AptFQybmiyUdEeNW/yEd11AlW7HygsFgINZEs=` |
| 1 | `falsis watch -net mainnet`: trace matches claim #1 on-chain, **FRAUD at generation 617**, exit code 3 | — | — | — | — | — |
| 1 | `Challenge` at generation 617, full board, `ClaimSlashed`, 1 GNOT bond paid to the challenger | 2360088 | 45,744,929 | 43,700 ugnot (437 B) | 143,700 ugnot | `v/YP2iJ5h537THZio/zxLziMcJ2zYA/FaGtAzilyZIQ=` |
| 2 | `OpenClaim`: R-pentomino, 1,024 gens, honest, window 30 | 2360090 | 39,865,341 | 1,129,100 ugnot (11,291 B) | 1,229,100 ugnot | `rKgDog/hpxXBH9xfeyU23pZ0v6bHCqdX5fCHadzVSSA=` |
| 2 | `falsis watch -net mainnet`: all 1,024 generations check out, nothing to challenge, exit code 0 | — | — | — | — | — |
| 2 | `Finalize` after the deadline (block 2360120), `ClaimFinalized`, 1 GNOT bond returned | 2360124 | 4,859,296 | 2,000 ugnot (20 B) | 102,000 ugnot | `KKFeMxyPFG/0UK59UPGRZREd3RpM72VcEWIPzTEdv0s=` |

The deployer balance went from 7,147,800 to 4,410,800 ugnot: −2,737,000 ugnot, exactly the sum of the four total tx costs, since both bonds came back.

Final state: 2 claims, 0 open, 1 slashed, 1 final, 0 GNOT locked, 1 GNOT slashed. Claim pages: [#1 slashed at 617](https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena:claim/1) · [#2 final](https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena:claim/2).

### Two wallets: Alice lies, Bob catches her (claim #3)

A controlled demo with two different wallets, both owned by the Falsis team. The lie is deliberate demo data; what is real is that a second wallet, with no help from the first, found it from the public trace and was paid by the realm.

- **Alice** (proposer): `g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz`
- **Bob** (watcher): `g1eq02erdfs0d2vfu44wy9zntk3h5ask4r7twzuf`

| Step | Who | Block | Gas used | Total tx cost | Tx hash |
|---|---|---|---|---|---|
| `OpenClaim`: R-pentomino, 1,024 gens, lie at generation 617, 1 GNOT bond | Alice | 2360582 | 40,068,779 | 1,228,800 ugnot | `OlkEbQcFk6VGcMKgBL+G1BsdRQ3ByOxSXG644uaMeII=` |
| Bob downloads `lie.json` from the claim's public trace URI, `falsis watch -net mainnet -key bob`: trace matches claim #3, **FRAUD at generation 617**, exit code 3 | Bob | — | — | — | — |
| `Challenge` at 617, full board, `ClaimSlashed`, bond paid to Bob | Bob | 2360590 | 45,762,891 | 142,700 ugnot (storage 42,700) | `RPOG8KmBvrdJkgtZ7squK8hexCJe96EDcSQgHviGLuI=` |

| Balance | Before | After | Change |
|---|---|---|---|
| Bob | 2,000,000 ugnot | 2,857,300 ugnot | **+857,300** (bond − 142,700 tx cost) |
| Alice | 4,410,800 ugnot | 2,182,000 ugnot | −2,228,800 (lost bond + 1,228,800 tx cost) |

Page: [claim #3, slashed at 617, bond to g1eq02er…wzuf](https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena:claim/3). The web app's *Prove it in 30 seconds* tour (https://falsis.vercel.app/#tour) re-checks this claim in the browser, with no wallet, and compares its verdict with the chain.

Final state after both demos: 3 claims, 0 open, 2 slashed, 1 final, 0 GNOT locked.

**Rejected calls** (simulated against live mainnet state, nothing broadcast):

| Call | Claim state | Realm answer |
|---|---|---|
| `Finalize(2)` before the deadline | open, block ≤ 2360120 | `arena: challenge window open until block 2360120` |
| `Challenge(1, …)` again, valid proof | slashed | `arena: claim is slashed` |
| `Finalize(1)` | slashed | `arena: claim is slashed` |
| `Finalize(2)` again | final | `arena: claim is final` |
| `Finalize(99)` | does not exist | `arena: no claim #99` |
| `Finalize(2)` with `-send 5ugnot` | — | `arena: this call takes no coins; remove -send` |

**Mainnet matches Onyx.** `Challenge` used 45,744,929 gas on mainnet against an Onyx median of 45,753,132 (−0.02%); `OpenClaim` 40.0M and 39.9M, inside the Onyx range of 39.9M–41.4M; storage fees match the Onyx runs. The Onyx measurements in the README therefore hold for mainnet.

The web app reads all three claims on mainnet (https://falsis.vercel.app/#net=mainnet) and its *Verify* view, run on claim #1, matches the trace to the on-chain claim and finds the lie at generation 617.

## arena2 and replay (2026-12-18)

Published with `scripts/deploy.sh` (`PKGS="life trace replay" REALMS="arena arena2"`, `MAXDEP=1500000ugnot`). The three existing packages were skipped as live and their source re-checked.

| Package | Block | Gas used | Tx hash | Status |
|---|---|---|---|---|
| `p/…/falsis/replay` | 2361331 | 10,832,840 | `DGwBFHhdPrAI6oXrwTBd8wot3bSDTGCllUEv0oO4OQg=` | **live** (enabled 2026-12-18; on-chain source matches the local build) |
| `r/…/falsis/arena2` | 2361368 | 38,341,240 | `k3Xpb3dYM29oORjU6Wu0avZBZqfisTFqnistyeExWbw=` | inert; superseded by arena v2, do not enable |

Cost: 100,000 ugnot in gas fees for both (deployer balance 2,182,000 → 2,082,000 ugnot). Once enabled, re-run the same command: it skips live packages and compares the on-chain source with the local build.

**`arena2` is superseded and should not be enabled.** After it was published, a review found that it paid each request bond to the revealer, so a liar answering a 10-request bisection won back its 1 GNOT bond from the watcher. The fix is arena v2: escrowed request bonds and packed storage ([details](../DATA_AVAILABILITY.md#how-we-got-here-two-prototypes-and-a-review)).

## arena/v2 (2026-12-18)

Published with `scripts/deploy.sh` (`PKGS="life trace replay" REALMS="arena arena/v2"`, `MAXDEP=1500000ugnot`). The four existing packages were skipped.

| Package | Block | Gas used | Tx hash | Status |
|---|---|---|---|---|
| `r/…/falsis/arena/v2` | 2367700 | 41,370,321 | `FwlOpG4mqWNEmZ67Zi/uLl30dHjodONUCmpV0BuGAGA=` | inert, awaiting `enablepkg` |

Deployer balance 5,674,600 → 5,554,600 ugnot. The first enable attempt failed because the storage deposit needed more than the 1.5 GNOT `max_deposit` cap, so the same source was re-submitted at block 2372086 with a 10 GNOT cap (tx `5EhMpW13e3eqyiJ86mr7OxeoGS73m+aalTCs1mLdxoU=`, 41,985,888 gas; the creator may replace its own parked package). The approvers should enable `falsis/arena/v2` and `falsis/replay`, not `falsis/arena2`.

## Open claims for the Hunt view (2026-12-18)

Two lying claims with the longest window the realm allows (200,000 blocks), so visitors can catch a real lie on mainnet from the web app's Hunt view and sign the `Challenge` in Adena. Traces, with boards: `https://falsis.vercel.app/traces/mainnet-*.json`.

| Claim | Proposer | Seed | Lie | Block | Tx hash | Tx cost |
|---|---|---|---|---|---|---|
| #4 | Alice `g194dl0…cvpz` | R-pentomino | generation 450 | 2372414 | `3tm4wi07TAwvRAxUKXoeyzew+DQ/TqogcvagY/ielmU=` | 1,177,900 ugnot + 1 GNOT bond |
| #5 | Bob `g1eq02er…wzuf` | Acorn | generation 888 | 2372415 | `+XrByII+65sBZKiNI8gBoqKO8ZNchpQhL4w8LRPnEp8=` | 1,178,400 ugnot + 1 GNOT bond |

The `Challenge` the browser builds for claim #5 was simulated on mainnet (`-simulate only`, 45,835,049 gas, `ClaimSlashed`); nothing was broadcast.
