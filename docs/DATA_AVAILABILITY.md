# Data availability: arena v2

v1 (`r/falsis/arena`) assumes the proposer publishes its trace. A proposer that opens a lying claim and never publishes the trace cannot be challenged, because nobody holds the committed leaves needed for a proof. Once the window closes it gets its bond back.

Arena v2 (`r/falsis/arena/v2`, `package arena`) removes that assumption. It keeps every v1 call unchanged and adds a **challenge-for-data** game with **timeout slashing** and **escrowed request bonds**:

- A watcher can force the proposer to reveal any single committed leaf.
- A proposer that does not answer in time loses its bond.
- A watcher binary-searches the revealed leaves, so even a fully withheld trace ends at the first wrong generation with both Merkle paths on-chain. The ordinary one-step `Challenge` then finishes it.
- Catching a liar pays. On Onyx the watcher netted **+966,600 ugnot** on a 10-request bisection, after every fee and storage deposit.

| | |
|---|---|
| Realm (Onyx) | [`gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena/v2`](https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena/v2) |
| Source | [`gno/r/arena/v2/`](../gno/r/arena/v2/) |
| Tests | [`flow_gnovm_test.gno`](../gno/r/arena/v2/flow_gnovm_test.gno): 6 GnoVM flows. Each one checks that the realm holds exactly what it owes. |
| CLI | `falsis bisect` (watcher), `falsis reveal` (proposer) |
| Mainnet | published 2026-12-18, re-submitted at block 2372086 with a higher deposit cap (tx `5EhMpW13e3eqyiJ86mr7OxeoGS73m+aalTCs1mLdxoU=`); inert until the approvers enable it. The earlier prototype `arena2` is published but inert and must not be enabled ([why](#how-we-got-here-two-prototypes-and-a-review)). |

## Calls

| Call | Who | Coins | What it does |
|---|---|---|---|
| `RequestLeaf(id, gen)` | any watcher (direct user call) | exactly `RequestBond` = 0.1 GNOT | Opens one pending request. Allowed only while the claim is open and before its deadline, when no other request is pending, for a generation not yet revealed, and at most 40 times per claim. |
| `RevealLeaf(id, gen, leaf, path)` | anyone holding the trace | none | Answers the pending request. The realm checks `leaf` under the committed root at index `gen` and stores the leaf and its path. It moves the request bond into escrow and extends the deadline to at least `now + RevealWindow`, so the watcher can act on the answer. |
| `SlashSilent(id)` | anyone | none | Runs after the request is due (`RevealWindow` = 30 blocks) and still unanswered. It slashes the claim, marks it *data withheld*, pays the bond to the requester and refunds every request bond to its watcher. |
| `RevealedGens(id)`, `RevealedLeaf(id, gen)`, `PendingRequest(id)`, `RequestsLocked()` | read-only | — | What `falsis bisect` and the web app read. |

`OpenClaim` also stores the two endpoint leaves and their paths (generation 0 and the final generation) as already revealed, so the first request can go straight to the midpoint. `Finalize` refuses while a request is pending.

## Where the request bonds go

| Outcome | Claim bond goes to | Request bonds (pending and escrowed) go to |
|---|---|---|
| Lie proven by `Challenge` | the challenger | each watcher who paid one (refund) |
| Proposer silent, `SlashSilent` | the watcher whose request went unanswered | each watcher who paid one (refund) |
| Honest, `Finalize` | the proposer | the proposer, which answered every request |

A liar keeps nothing: it cannot win back its bond by charging the watcher for answers. An honest proposer is paid for every answer, so spamming it with requests costs the spammer.

## Storage layout, and why it matters

In Gno, whoever's transaction creates storage pays a deposit for it (100 ugnot per byte on Onyx). Whoever's transaction frees that storage gets the deposit back. Arena v2 is laid out so the watcher's side is cheap:

- The pending request lives in fixed fields of the claim (`Pending`, `PendingGen`, `PendingBy`, `PendingDue`), not in a separate object.
- Each revealed leaf and its Merkle path are packed into one string of `32 + 11 × 32` bytes, not 12 separate hash objects.

| Call (measured on Onyx) | Storage | Deposit | Total tx cost |
|---|---|---|---|
| `OpenClaim`, 1,024 gens | 13,628 B | 1,362,800 ugnot | ≈ 1.41 GNOT plus the bond |
| `RequestLeaf` (watcher) | 44 B | 4,400 ugnot | 12,400 ugnot |
| `RevealLeaf` (proposer) | 555 B | 55,500 ugnot | 80,500 ugnot |
| `Challenge` after a bisection | frees storage | refund | **−94,600 ugnot**: the watcher is paid back |

## The game

```mermaid
stateDiagram-v2
    [*] --> Open: OpenClaim + bond<br/>(endpoints revealed)
    Open --> Requested: RequestLeaf(gen) + 0.1 GNOT
    Requested --> Open: RevealLeaf(gen) checked under root<br/>request bond to escrow, window extended
    Requested --> Slashed: SlashSilent after 30 blocks<br/>bond → requester, request bonds refunded
    Open --> Slashed: Challenge(g) with revealed paths<br/>request bonds refunded
    Open --> Final: Finalize after deadline<br/>bond + escrow → proposer
```

```mermaid
sequenceDiagram
    autonumber
    actor P as Proposer (withholds trace)
    participant A as arena v2
    actor W as Watcher (no trace)
    W->>A: ClaimInfo, RevealedGens → leaves 0 and 1024
    W->>W: recompute honest leaves from the on-chain seed
    loop while hi − lo > 1 (10 times for 1,024 generations)
        W->>A: RequestLeaf(mid) + 0.1 GNOT
        alt proposer answers within 30 blocks
            P->>A: RevealLeaf(mid, leaf, path)
            A->>A: VerifyLeaf under root, bond to escrow
            W->>W: leaf == honest? lo = mid : hi = mid
        else silence
            W->>A: SlashSilent → bond + request bonds back
        end
    end
    W->>A: Challenge(hi, honest board[lo], path[lo], leaf[hi], path[hi])
    A-->>W: slashed: bond + every request bond
```

**Why the search ends at the lie.** Leaf 0 matches the honest seed, because the realm checked it at opening. If the final leaf differs, some adjacent pair `lo, lo+1` has a matching leaf followed by a different one. The watcher keeps the invariant *leaf[lo] matches, leaf[hi] differs* and halves `hi − lo` with every answer. When `hi = lo + 1`, the watcher holds the honest board for `lo`, which hashes to the revealed leaf. Both paths are already stored on-chain. That is exactly a v1 fraud proof.

**Why an honest proposer is safe.** Every request is answered with a leaf from the real trace, which always verifies. Each answer costs the proposer about 80,500 ugnot and earns it the 100,000 ugnot request bond at `Finalize`. A pending request blocks `Finalize`, but each answer extends the window by only 30 blocks, and requests are capped at 40 per claim.

**Why a liar cannot dodge.** Every answer must verify under the root committed at opening, so a proposer cannot reveal a "nicer" leaf than the one it committed to. Answering truthfully walks the watcher to the lie and earns nothing. Not answering loses the bond by timeout.

## Live run on Onyx (2026-12-18)

These runs used two of the Falsis team's demo wallets: Alice (`g194dl0…cvpz`) proposes and Bob (`g1eq02er…wzuf`) watches. The lies are deliberate demo data. Every claim names `https://falsis.vercel.app/withheld` as its trace URI and **no trace was published**, so Bob only had the on-chain seed. Fees were set close to the gas used: 8,000 ugnot for a request, 25,000 for a reveal, 40,000 for a challenge.

The realm was published at block 1939062 (tx `qg1HwZmBTomZcZYFNOchRoGTBK40bQMedlKHjRetHOc=`, 41,370,228 gas).

### Claim #1: bisection to generation 617

| # | Bob `RequestLeaf` | Alice `RevealLeaf` | Revealed leaf | Range after |
|---|---|---|---|---|
| 1 | 512: `M0gDLcPBsYgCSKqYl/Ptx+fQpJ9iv6/KOdX8kvMJqJ4=` | `U1WK2YYvBObjpej5o/NVBjXvlNr9KlEx6MtZfQ0mWI0=` | matches | 512…1024 |
| 2 | 768: `WM9Tr0QaPhS7bKi2QIiDbTg1kz5gOVpMG94DzOtIB6s=` | `JD5G/pvg4TvtDxrLdgi0IArX647dzZxL72Y1ReEkeQA=` | differs | 512…768 |
| 3 | 640: `FKfqXnxeblAEXuLWlFRq/zTHUQFOK5O0GABolaYBjaw=` | `M/XcxSC+dxWX7FzQRNQzuWLQCC8unDTCnoxPCm/PB2s=` | differs | 512…640 |
| 4 | 576: `uQPFjXziAPEG+p8ZzqfD2LDIlUxExt4v1HkLRKUSTH8=` | `9qhMQIpZqQdsdVU2emh/P1zP0sNiKRtLYBERsZaWDo8=` | matches | 576…640 |
| 5 | 608: `25BWqqh5tYlB8uIGfged/c46j258q49fnmJwPsMzayI=` | `tfGFCVwbeEK/hYlCZyq+iyv4u8es9wEWx+HKyMY9+h4=` | matches | 608…640 |
| 6 | 624: `+ansiTxejOI2vbVSA7e7v4ysJr519qCAjp7HIP2Pxek=` | `l5bY/1wUDLs5Ru1omhtJ9uHjcN/2GL/uLkERR8eX6G8=` | differs | 608…624 |
| 7 | 616: `QLG1SK/O477UdV7BH01+0X1o8O5jLX/1EUimz5AK32Q=` | `MNO+OfcPwlzMzhqvxSnl1CwP2aVngr66V1lRcN+tsqc=` | matches | 616…624 |
| 8 | 620: `QRkdZ9MFOXlNHMpEmJZdHEiISHQ3IT4nalSow+wq/ag=` | `x32RDdhuAd93EOe1E01D2GH4YvRIAjCddKjDLHPmapE=` | differs | 616…620 |
| 9 | 618: `lEoO+tmsexR6oJxZg7jSwdM4hxFp7GpqYNgbWU1JNRM=` | `TuwjfCu82JomZsBl9R+H/cFnWDO6WQtoTRsZCDDgFls=` | differs | 616…618 |
| 10 | 617: `AFoO/kOcZ9Fb9rIjSQo9BJ3K5v/jcf0GLRg0DBTbS+M=` | `ntDWOc9Yp3L763/j3/PnWsx0RddGb2Rfb1Ux+O8mMzU=` | differs | 616…617 |

Alice opened the claim at block 1939078 (tx `y3KnNvUuyjaJcSYrx2/g7+Wh/csJZfhrKmqCywksb2I=`). Bob's `Challenge(1, 617, board 616, revealed path 616, revealed leaf 617, revealed path 617)` slashed it at block 1939117 (tx `n5x2nXEe9m8EU5hSRlFw6DGv9Kpti9sB9DFIu6utY8k=`, 34,709,777 gas). Page: [claim #1](https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena/v2:claim/1).

| | Bob (watcher) | Alice (liar) |
|---|---|---|
| Paid | 10 request bonds (1,000,000 ugnot), plus 128,000 in fees and deposits | the 1 GNOT bond, 1,411,000 to open, and 836,000 for 10 reveals |
| Received | the 1,000,000 bond, his 10 request bonds back, and a 94,600 storage refund | nothing |
| **Net** | **+966,600 ugnot** (12,826,400 → 13,793,000) | **−3,247,000 ugnot** |

### Claim #2: answers once, then goes silent

| Step | Tx | Block | Tx cost (ugnot) |
|---|---|---|---|
| Alice opens the same lie, trace withheld | `9jf/ebKavy1CsNbeR2BCXRPfFXxD/gXSfyO0l0dDr78=` | 1939125 | 1,377,600 |
| Bob `RequestLeaf(2, 512)` | `VzMnQ6w5oXnX8D5VWoILX7rHe09NTIdsM/LwjmUAJ4M=` | 1939126 | 15,900 |
| Alice `RevealLeaf(2, 512)` | `YaOY0n6E0USYkVz6Wo25XzzdQYLDic01NJ/kkgyU84A=` | 1939127 | 111,900 |
| Bob `RequestLeaf(2, 768)`; Alice stays silent | `6OOPjBkeRY87Arrikgi3XheJkNhjtxj6fSy1q5hahww=` | 1939128 | 12,400 |
| Bob `SlashSilent(2)` after block 1939158 | `jCw3PJPJafqyt2zeMiJ6h50V7Dmz+Tumo+nidIHCWTM=` | 1939161 | −30,300 (refund) |

Bob went from 13,793,000 to 14,795,000 ugnot, **+1,002,000**: the bond plus both request bonds back, less his fees. Page: [claim #2, "Slashed: data withheld"](https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena/v2:claim/2).

### Claim #3: honest proposer answers and finalizes

| Step | Tx | Block |
|---|---|---|
| Alice opens an honest claim (window 30), trace withheld | `FOl0cLsNLKbV1lAmpE+y1gRjuljRAHxGRJIt/k6MyEE=` | 1939163 |
| `falsis bisect`: "every revealed leaf matches … Nothing to challenge" | — | — |
| Bob spot-checks with `RequestLeaf(3, 300)` | `5boasn00xcemPqgDb9/t2Xsu8kDHT4ofzT+rAo659Vw=` | 1939165 |
| Alice `RevealLeaf(3, 300)`; request bond into escrow; window → 1939196 | `tK7N90RFdsmBVviqbv4IS7jih5JeaY9+Hi7wiCS2q0Q=` | 1939166 |
| `Finalize(3)`: Alice receives **1,100,000** (bond plus the escrowed request bond) | `FJQh2DjQgIvhp6Cv5wcqpqN87TjO6034XxeM/UGkHUI=` | 1939198 |

All three claims are closed, and arena v2 holds 0 GNOT.

## How we got here: two prototypes and a review

The data-availability game went through two prototypes before arena v2. Both are kept in [`gno/r/prototypes/`](../gno/r/prototypes/) because they are live on Onyx and their source must stay verifiable. Neither is the realm to use.

| Realm | Request bond | Storage per request / reveal | Watcher net on a 10-request bisection |
|---|---|---|---|
| `falsis/arena2` | **paid to the revealer on every answer** | 955 B / 5,427 B | **negative**: the 10 request bonds (1 GNOT) went to the liar, which won back its bond |
| `falsis/arena3` | escrowed, refunded on a slash | 955 B / 5,427 B | **+76,400 ugnot**: storage deposits ate almost the whole reward |
| `falsis/arena/v2` | escrowed, refunded on a slash, paid to an honest proposer at `Finalize` | **44 B / 555 B** | **+966,600 ugnot** |

- **An external review of `arena2` found the first problem.** With a 1 GNOT bond and 10 requests of 0.1 GNOT, each paid to whoever answers, the watcher pays the liar as much as it wins. Escrow fixes the incentive.
- **Measuring `arena3` live found the second.** The pending request and the reveals were separate objects, so the watcher paid about 96,000 ugnot of deposit per request. That deposit went back to the proposer when its answer freed the storage. Packing the state into fixed fields and one string per reveal fixes the cost.
- **`arena2` was also published on mainnet** (block 2361368) before the review. It is inert and should **not** be enabled. Arena v2 replaces it.

### Prototype records on Onyx

All prototype claims are closed, with 0 GNOT locked.

| Realm | Deploy tx | Claims |
|---|---|---|
| `falsis/arena2` | `SGwz4CN21Bmku9hdz3FOLAA42xfKh6AB9qCACOTySas=` (block 1938096) | #1 bisected in 10 requests and slashed at 617 (`BH/bhEjBJSwd1Ha4SZGe6Mx99NmdRGkp2rswld3auf8=`); #2 slashed by timeout (`P/g82Q8yumcgcAVMm/Luh+Es3tv4spZawW+LDST95DI=`); #3 honest, finalized (`uvI3wT66io+1uoO9WGsT07O8saBzg1fgT5C3jzgJtfQ=`) |
| `falsis/arena3` | `+j+6cU5AMe8STm22dENVgg2bKWk82A88xjuzbakiVWw=` (block 1938939) | #1 bisected and slashed at 617 (`c1LHe6AIA3BZjvPHgEdmTMlPDntXZ2bYGIG1fyi+F98=`, watcher net +76,400); #2 honest, finalized (`E55OOyUoh/8QuLsxDNntOFSo5vcF0MAcnOJ95LVTU04=`) |

## Using it

```bash
P=gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena/v2

# watcher: no trace needed. Prints the one next action and exits 3 when a slash is ready.
./falsis bisect -net testnet -claim 1 -pkg $P -key bob -gas 8000000 -fee 8000ugnot
#   RequestLeaf (with -send 100000ugnot)  → run it, wait for the answer, run bisect again
#   SlashSilent                           → the request is overdue
#   Challenge                             → two adjacent leaves are revealed and disagree (use -gas 40000000)

# proposer: answers the pending request from its own trace file
./falsis reveal -net testnet -trace lie.json -claim 1 -pkg $P -key alice -gas 25000000 -fee 25000ugnot
```

## Limits

- **One request at a time.** Only one request can be pending per claim, so a bisection over 1,024 generations needs up to 10 × 30 blocks. Each answer extends the window by 30 blocks, so the watcher always has time for its next step.
- **The request bond is the anti-spam price.** At 0.1 GNOT, an honest proposer's answer costs it about 80,500 ugnot and earns it 100,000 at `Finalize`. The first reveal on a claim costs more (865 B of storage, about 111,800 ugnot) because it creates the escrow list.
- **Requests are capped.** `MaxRequests` = 40 bounds the claim's state and its gas. log₂(4,096) = 12 requests are enough for the longest trace.
- **One honest watcher is still needed.** Data availability is now enforced, but at least one honest watcher must be online during the window. That is the standard optimistic assumption.
