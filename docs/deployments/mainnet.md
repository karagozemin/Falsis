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

## After approval

```bash
ADDR=g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz KEY=falsis NET=mainnet ./scripts/deploy.sh
```

The script does not publish again: for each package it waits until the status is `live`, then compares every on-chain `.gno` file with the local build. Then the Onyx demo is repeated on mainnet (honest claim → finalize, lying claim → challenge), and its transactions are added here.
