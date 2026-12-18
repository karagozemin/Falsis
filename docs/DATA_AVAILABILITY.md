# Data availability: `arena2`

v1 (`r/falsis/arena`) assumes the proposer publishes its trace. A proposer that opens a lying claim and never publishes the trace cannot be challenged, because nobody holds the committed leaves needed for a proof. Once the window closes it gets its bond back.

`r/falsis/arena2` removes that assumption. It keeps every v1 call unchanged and adds a **challenge-for-data** game with **timeout slashing**:

- A watcher can force the proposer to reveal any single committed leaf.
- A proposer that does not answer in time loses its bond.
- A watcher binary-searches the revealed leaves, so even a fully withheld trace ends at the first wrong generation with both Merkle paths on-chain. The ordinary one-step `Challenge` then finishes it.

| | |
|---|---|
| Realm (Onyx) | [`gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena2`](https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena2) |
| Source | [`gno/r/arena2/`](../gno/r/arena2/) |
| Tests | [`flow_gnovm_test.gno`](../gno/r/arena2/flow_gnovm_test.gno): 5 GnoVM flows |
| CLI | `falsis reveal` (proposer), `falsis bisect` (watcher) |
| Mainnet | published 2026-12-18, block 2361368, tx `k3Xpb3dYM29oORjU6Wu0avZBZqfisTFqnistyeExWbw=`; inert until the approvers enable it |

## Calls

| Call | Who | Coins | What it does |
|---|---|---|---|
| `RequestLeaf(id, gen)` | any watcher (direct user call) | exactly `RequestBond` = 0.1 GNOT | Opens one pending request. Allowed only while the claim is open, before its deadline, when no other request is pending, for a generation not yet revealed, and at most 40 times per claim. |
| `RevealLeaf(id, gen, leaf, path)` | anyone holding the trace | none | Answers the pending request. The realm checks `leaf` under the committed root at index `gen`, stores leaf and path, pays the request bond to the revealer, and extends the deadline to at least `now + RevealWindow` so the watcher can act on the answer. |
| `SlashSilent(id)` | anyone | none | After the request is due (`RevealWindow` = 30 blocks) and unanswered: slashes the claim, marks it *data withheld*, and pays bond + request bond to the requester. |
| `RevealedGens(id)`, `RevealedLeaf(id, gen)`, `PendingRequest(id)`, `RequestsLocked()` | read-only | — | What `falsis bisect` and the web app read. |

`OpenClaim` also stores the two endpoint leaves and paths (generation 0 and the final generation) as already revealed, so the first request can go straight to the midpoint. `Finalize` refuses while a request is pending. A slash by `Challenge` refunds a pending request bond to its requester.

## The game

```mermaid
stateDiagram-v2
    [*] --> Open: OpenClaim + bond<br/>(endpoints revealed)
    Open --> Requested: RequestLeaf(gen) + 0.1 GNOT
    Requested --> Open: RevealLeaf(gen) checked under root<br/>revealer earns 0.1 GNOT, window extended
    Requested --> Slashed: SlashSilent after 30 blocks<br/>bond + request bond → requester
    Open --> Slashed: Challenge(g) with revealed paths
    Open --> Final: Finalize after deadline<br/>(no pending request)
```

```mermaid
sequenceDiagram
    autonumber
    actor P as Proposer (withholds trace)
    participant A as arena2
    actor W as Watcher (no trace)
    W->>A: ClaimInfo, RevealedGens → leaves 0 and 1024
    W->>W: recompute honest leaves from the on-chain seed
    loop while hi − lo > 1 (10 times for 1,024 generations)
        W->>A: RequestLeaf(mid) + 0.1 GNOT
        alt proposer answers within 30 blocks
            P->>A: RevealLeaf(mid, leaf, path)
            A->>A: VerifyLeaf under root
            A-->>P: request bond
            W->>W: leaf == honest? lo = mid : hi = mid
        else silence
            W->>A: SlashSilent → bond + request bond
        end
    end
    W->>A: Challenge(hi, honest board[lo], path[lo], leaf[hi], path[hi])
    A-->>W: slashed, bond paid
```

**Why the search ends at the lie.** Leaf 0 matches the honest seed (the realm checked it at opening). If the final leaf differs, some adjacent pair `lo, lo+1` has a matching leaf followed by a different one. The watcher keeps the invariant *leaf[lo] matches, leaf[hi] differs* and halves `hi − lo` with every answer. When `hi = lo + 1`, the watcher holds the honest board for `lo`, which hashes to the revealed leaf, plus both paths already stored on-chain. That is exactly a v1 fraud proof.

**Why an honest proposer is safe.** Every request is answered with a leaf from the real trace, which always verifies. Each answer pays the proposer 0.1 GNOT, so spamming requests costs the watcher, not the proposer. A pending request blocks `Finalize` but extends the window only by 30 blocks after the answer, and requests are capped at 40 per claim.

**Why a liar cannot dodge.** Every answer must verify under the root committed at opening, so a proposer cannot reveal a "nicer" leaf than the one it committed to. Answering truthfully walks the watcher to the lie; not answering loses the bond by timeout.

## Live run on Onyx (2026-12-18)

Two of the Falsis team's demo wallets: Alice (`g194dl0…cvpz`) proposes, Bob (`g1eq02er…wzuf`) watches. The lie is deliberate demo data. Every claim names `https://falsis.vercel.app/withheld` as its trace URI and **no trace was published**: Bob only had the on-chain seed.

### Claim #1: bisection to generation 617

Alice opened a 1,024-generation claim that lies at generation 617 (tx `pqZUPGt8PCAs2TrUjnE6WIJR++dS/NZdNupHFFxwilo=`, block 1938112). Bob ran `falsis bisect`; Alice answered each request with `falsis reveal`.

| # | Bob `RequestLeaf` | Alice `RevealLeaf` | Revealed leaf | Range after |
|---|---|---|---|---|
| 1 | 512: `mgc/4+nN5iEs3T9RrbTrlZyGGFwWgIK+aEdZfuvWafg=` | `wt9b0h9sYTwNwgq4/FsBkKvvTbbhTIpcr7gP9MOFGP8=` | matches | 512…1024 |
| 2 | 768: `lj8xyOQzS08rAFVRd9KGAxAesePgF25UOMurupSOIi4=` | `+0E772W8R4WF0y1axyVbbb6VmpEcIjzdHYZbkLNUkcc=` | differs | 512…768 |
| 3 | 640: `dyf4+hVMwYu7yl54aUcmsGZAayZVmAe8FWNSsbj12fw=` | `F25nVj4h9niTPjf1EmsB3S3TpFpO/PfT7jEjygHJQzs=` | differs | 512…640 |
| 4 | 576: `coqaxdSWxiPcI3IQ2Au8dM2n2Vw1lo4zSiqrSbNwmK0=` | `8u3SgQKmqm3jXOwku5dA6YZeSJVsmc+hwnbf2WNd9/4=` | matches | 576…640 |
| 5 | 608: `bpMLs68xRMw0M2GUYAptID4Kp+Gn6ReMDEOmc1k9Tec=` | `mrj3qQgSJ+4qtOojBRXLCPEE0JnzljYYPEMyq0kbhao=` | matches | 608…640 |
| 6 | 624: `d6SdsVGWl1Z6yj2yz9Mw0F2mwj1adMeJCrLF8DxR8mI=` | `1zJqmKHMbgC334Evc9QA1gqZ5WGwsnnl13+xn4irPQk=` | differs | 608…624 |
| 7 | 616: `HQv4ZPkx0dnXNByFQ3PYsMfXefdLC381I1wJ3gcgzeI=` | `x2D4XtSFXIw5VGbpcYQHpd0jooqI7xpPS9tqzD/pACw=` | matches | 616…624 |
| 8 | 620: `7g7jPijh+MMZsFb29xtga2kOEItsBycqnMc0PFINCeg=` | `U5a5G5TlKcaUeCHoE+FLVFzWQmOdqqvKafR5xh4XelY=` | differs | 616…620 |
| 9 | 618: `WR1Tx4CKvxJ9ou5nHF48UGFdcUsGtUnyqkaMz0Z5q94=` | `WfDXHbsToLQuYLioD7rw+yjS5cTqQqhomLQrjf4AK/s=` | differs | 616…618 |
| 10 | 617: `zGnKBsib1FcBMYVhELjArbIZbbVREv6nXs8xMpWJJiw=` | `qbm7Jjd23rsBhtostquw5GDKJ8WDDTQnrgsXhjLC25M=` | differs | 616…617 |

Bob's `Challenge(1, 617, board 616, revealed path 616, revealed leaf 617, revealed path 617)` slashed the claim at block 1938151 (tx `BH/bhEjBJSwd1Ha4SZGe6Mx99NmdRGkp2rswld3auf8=`, 34,378,289 gas) and paid him the 1 GNOT bond. Page: [claim #1](https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena2:claim/1).

### Claim #2: silent proposer slashed by timeout

| Step | Tx | Block |
|---|---|---|
| Alice opens the same lie, trace withheld | `ufOmRdQ4LKJqM7eKZr07LwFfoQWJ/hf4kO2NBvOSOzw=` | 1938154 |
| Bob `RequestLeaf(2, 512)` | `s8MH1vIyOjfd9vm6thB5JLWXC0tdmRHoEzuzra/AqS0=` | 1938156 |
| Bob `SlashSilent` too early (simulated) | rejected: `reveal window open until block 1938186` | — |
| Alice stays silent; Bob `SlashSilent(2)` | `P/g82Q8yumcgcAVMm/Luh+Es3tv4spZawW+LDST95DI=` | 1938193 |

The realm paid Bob 1,100,000 ugnot (bond + his request bond). His balance went from 12,603,500 to 13,690,800 ugnot (+1,087,300 after the 12,700 ugnot fee). Page: [claim #2, "Slashed: data withheld"](https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena2:claim/2).

### Claim #3: honest proposer answers and finalizes

| Step | Tx | Block |
|---|---|---|
| Alice opens an honest claim (window 30), trace withheld | `j7V2oVzAFQqJ4sl3mLSlLzpgDVCVbu288ymDwRIEFyI=` | 1938198 |
| `falsis bisect` | "every revealed leaf matches … Nothing to challenge" | — |
| Bob spot-checks `RequestLeaf(3, 300)` | `UzxNte1AaWTsxQRS95ihv5jbfLackcVJIbRnQ6eDXHo=` | 1938203 |
| Alice `RevealLeaf(3, 300)`, earns 100,000 ugnot, window → 1938234 | `hrjvOPqlY+yMJ+pfrDoZ0+HfEVbWf+P95iubTmIVXXY=` | 1938204 |
| `Finalize(3)`: 1 GNOT bond back to Alice | `uvI3wT66io+1uoO9WGsT07O8saBzg1fgT5C3jzgJtfQ=` | 1938237 |

## Costs (Onyx, gas used)

| Call | Gas | Note |
|---|---|---|
| `OpenClaim` (arena2) | 43.4M | storage ≈ 24 KB (2.4 GNOT deposit): endpoint reveals are stored |
| `RequestLeaf` | 4.9M – 5.6M | |
| `RevealLeaf` | 14.3M – 18.8M | grows slightly with the number of stored reveals |
| `SlashSilent` | 5.5M | |
| `Challenge` from revealed leaves | 34.4M | leaf-hash form; no full claimed board needed |

A full bisection over 1,024 generations is 10 request/reveal pairs plus one `Challenge`: about 253M gas in total, spread over 21 transactions. Running the 1,024 generations on-chain in a single transaction is impossible (out of gas at the 3,000M block limit).

## Using it

```bash
P=gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena2

# watcher: no trace needed. Prints the one next action and exits 3 when a slash is ready.
./falsis bisect -net testnet -claim 1 -pkg $P -key bob
#   RequestLeaf (with -send 100000ugnot)  → run it, wait for the answer, run bisect again
#   SlashSilent                           → the request is overdue
#   Challenge                             → two adjacent leaves are revealed and disagree

# proposer: answers the pending request from its own trace file
./falsis reveal -net testnet -trace lie.json -claim 1 -pkg $P -key alice
```

## Limits

- One request at a time per claim, so a bisection over 1,024 generations needs about 10 × 30 blocks in the worst case. The claim window must be long enough for that, or the requests extend it (each answer adds 30 blocks after the reveal).
- The request bond (0.1 GNOT) is the anti-spam price. It is paid to the proposer when it answers, so a watcher that requests without reason pays an honest proposer.
- `MaxRequests` = 40 bounds the claim's state and its gas. log₂(4,096) = 12 requests suffice for the longest trace.
- Data availability for watchers is now enforced, but **one honest watcher online during the window** is still required. That is the standard optimistic assumption.
