<p align="center"><img src="app/Falsis-Logo.png" width="150" alt="Falsis logo"></p>

<h1 align="center">Falsis</h1>

<p align="center">
  <b>Compute 1,024 steps off-chain. Prove a lie in one.</b><br>
  Falsis makes expensive computations independently verifiable on Gno.land.
</p>

<p align="center">
  <a href="https://falsis.vercel.app/#tour"><b>Prove it in 30 seconds</b></a> ·
  <a href="https://falsis.vercel.app"><b>Web app</b></a> ·
  <a href="https://youtu.be/69c5V5SAxvk"><b>Demo video</b></a> ·
  <a href="docs/ARCHITECTURE.md"><b>Architecture</b></a> ·
  <a href="https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena"><b>Realm on mainnet</b></a> ·
  <a href="https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena"><b>Realm on Onyx</b></a> ·
  <a href="docs/DATA_AVAILABILITY.md"><b>Data availability</b></a> ·
  <a href="docs/deployments/onyx.md"><b>Every tx hash</b></a>
</p>

<p align="center">
  <img alt="Gno.land" src="https://img.shields.io/badge/Gno.land-mainnet%20%2B%20Onyx-0B0F1A?labelColor=3CF2A6&color=0B0F1A">
  <img alt="GnoVM tests" src="https://img.shields.io/badge/GnoVM%20tests-43%2F43-3CF2A6?labelColor=0B0F1A">
  <img alt="Go tests" src="https://img.shields.io/badge/Go%20tests-25%2F25-3CF2A6?labelColor=0B0F1A">
  <img alt="Realm tests" src="https://img.shields.io/badge/realm%20tests-37%2F37-3CF2A6?labelColor=0B0F1A">
  <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-4CC9FF?labelColor=0B0F1A">
</p>

---

A proposer runs a long computation off-chain and posts the result with **a Merkle root over every intermediate state** and a GNOT bond. Anyone can re-run it. If a single step is wrong, the watcher sends **one transaction**: the realm checks two Merkle paths, recomputes **just that step**, slashes the liar and pays the bond to the watcher. If nobody proves a lie before the deadline, the result is final and the bond goes back.

The main computation in this build is Conway's Game of Life on a 64×64 torus. It is deterministic, costs the same per step, and you can see the lie: one wrong cell in generation 617 of 1,024. The same proof also verifies [game replays](docs/GAME_REPLAY.md), and [arena v2](docs/DATA_AVAILABILITY.md) catches a proposer that hides its trace.

**No wallet, 30 seconds:** open [falsis.vercel.app/#tour](https://falsis.vercel.app/#tour). Your browser downloads the trace of a lie that was slashed on Gno.land mainnet, recomputes all 1,024 generations, finds the wrong cell at 617, builds the fraud proof, and compares its verdict with the real mainnet transaction.

```
Running 1,024 generations on-chain   ████████████████████████████████████████  > 3,000M gas   out of gas
Proving one of them was a lie        ▌                                              45.8M gas   1.5% of a block
```

## Contents

- [Status](#status)
- [The problem](#the-problem)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Try it](#try-it)
- [Security model](#security-model)
- [Gas, storage and incentives](#gas-storage-and-incentives)
- [Proven on a live chain](#proven-on-a-live-chain)
- [Data availability: arena v2](#data-availability-arena-v2)
- [Second use case: game replays](#second-use-case-game-replays)
- [PRD traceability](#prd-traceability)
- [Tests](#tests)
- [Deploy](#deploy)
- [Repository layout](#repository-layout)
- [Roadmap](#roadmap)

## Status

Falsis is deployed on **Gno.land mainnet (`gnoland-1`)** and **Onyx testnet (`onyx-1`)** under the same paths. Checked on 2026-12-18:

| Package | Path | Onyx | Mainnet |
|---|---|---|---|
| Life engine | `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/life` | ✅ live | ✅ live |
| Merkle trace | `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/trace` | ✅ live | ✅ live |
| Arena realm | `gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena` | ✅ live | ✅ live |
| Arena v2, data availability | `gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena/v2` | ✅ live | ⏳ published, awaiting approval |
| Game replays | `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/replay` | ✅ live | ✅ live |

The three core packages were enabled on mainnet by the Gno package approvers on 2026-12-18. `replay` was enabled on mainnet the same day. Arena v2 is live on Onyx and published on mainnet (block 2372086); it becomes callable once the approvers enable it. Its first prototype, `arena2`, was also published on mainnet (block 2361368) but must not be enabled: a review found that its request bonds paid the liar ([details](docs/DATA_AVAILABILITY.md#how-we-got-here-two-prototypes-and-a-review)).
- Every on-chain `.gno` file was read back with `vm/qfile` and is byte-identical to this repository's build.
- The full demo then ran on mainnet: a lie slashed at generation 617 and an honest claim finalized ([transactions](docs/deployments/mainnet.md#live-demo-on-mainnet)).
- Then a two-wallet run: Alice lied, Bob found it on his own from the public trace and took her bond ([claim #3](#two-wallets-on-mainnet)).

Check the status yourself:

```bash
gnokey query vm/qpkgmeta_json -remote https://rpc.gno.land:443 \
  -data gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena
```

| | Link |
|---|---|
| Web app | https://falsis.vercel.app (mirror: https://karagozemin.github.io/Falsis/) |
| Realm, Onyx | https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena |
| Realm, mainnet | https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena |
| Demo video | https://youtu.be/69c5V5SAxvk |
| Deployment records | [`docs/deployments/onyx.md`](docs/deployments/onyx.md) · [`docs/deployments/mainnet.md`](docs/deployments/mainnet.md) |

## The problem

Blockchains can't run long computations, and results computed off-chain have to be trusted. We measured both sides on Onyx instead of assuming them:

| Call | Gas | Share of a 3,000M block |
|---|---|---|
| `Bench(1024)`: run all 1,024 generations on-chain | > 3,000M | **out of gas** |
| `Bench(64)`: run 64 generations on-chain | 201.7M | 6.7% |
| `Challenge`: prove one step wrong (full board) | 45.8M | 1.5% |
| `Challenge`: prove one step wrong (leaf hash only) | 34.1M | 1.1% |

Running the computation on-chain is impossible. Catching a lie in it costs 1.5% of a block, and only when someone lies. Honest claims cost the chain no computation at all.

Optimistic rollups such as Arbitrum and Optimism solve the same problem for whole virtual machines. Falsis brings the idea to Gno.land as a small, reusable protocol. Because each state is only 512 bytes, the proof itself needs **one** round instead of a bisection game ([why](docs/ARCHITECTURE.md#6-why-one-round-is-enough)). Arena v2 adds a bisection only over *data*, for the case where the proposer hides its trace.

## How it works

```mermaid
sequenceDiagram
    autonumber
    actor P as Proposer
    participant A as arena realm
    actor W as Watcher
    P->>P: run B0 → B1024 off-chain, Merkle root over 1,025 leaves
    P->>A: OpenClaim(seed, final, root, paths, window, traceURI) + bond
    A->>A: seed = leaf 0, final = leaf 1024? lock bond
    W->>A: ClaimInfo(id)
    W->>W: download trace, check it matches, recompute every generation
    alt a step is wrong at generation g
        W->>A: Challenge(id, g, B[g-1] + path, leaf[g] + path)
        A->>A: both paths under root? Step(B[g-1]) ≠ leaf[g]?
        A-->>W: claim slashed, bond paid to the watcher
    else nobody finds a lie before the deadline
        W->>A: Finalize(id), callable by anyone
        A-->>P: claim final, bond returned
    end
```

**1. Commit.** The proposer computes generations 0 to 1,024 and hashes each one into a leaf:

```
leaf(i) = SHA256(0x00 ‖ "falsis/life/v1" ‖ u64be(i) ‖ board_i)     board = 512 bytes
node    = SHA256(0x01 ‖ left ‖ right)
pad     = SHA256(0x02 ‖ "falsis/life/v1" ‖ "pad")                   1,025 leaves → 2,048, depth 11
```

`OpenClaim` checks that the seed is leaf 0 and the final board is leaf 1,024 under that root, so neither end can be swapped later. The bond is locked.

**2. Watch.** The proposer publishes the trace at `traceURI`. A watcher (the web app or `falsis watch`) first checks that the file matches the on-chain claim: root, seed, gens, status and deadline. If anything doesn't match, it stops (fail-closed). Then it recomputes every generation from the seed and finds the first leaf that breaks the rules. The watcher needs only the leaf hashes, not the proposer's boards.

**3. Prove.** One `Challenge` carries the board at `g-1` with its path and the proposer's leaf at `g` with its path. The realm verifies both paths, runs `Step` once and compares. If they differ, the claim is slashed: state changes first, then the bond is paid. If they match, the call reverts and nothing changes.

**4. Settle.** After the deadline, anyone can call `Finalize`, and the bond always goes to the proposer.

**Why this is sound.** Leaf 0 is the real seed. If the final result is wrong, some committed step `g-1 → g` must break the rule. At the first such `g` the previous board is correct and committed, so the proof always exists. If every step follows the rule, no challenge can succeed, so **an honest claim can never be slashed**.

## Architecture

```mermaid
flowchart LR
    subgraph OFF["Off-chain"]
        CLI["falsis CLI (Go)<br/>propose · watch · bisect · reveal"]
        APP["Web app<br/>Hunt · Chain · How it works"]
        HOST[("Trace file<br/>https / ipfs")]
        AD["Adena wallet"]
    end
    subgraph ON["Gno.land"]
        A["r/falsis/arena<br/>claims · bonds · Render"]
        A2["r/falsis/arena/v2<br/>+ RequestLeaf · RevealLeaf · SlashSilent"]
        T["p/falsis/trace<br/>Merkle · VerifyFraud"]
        L["p/falsis/life<br/>bit-parallel Step"]
        R["p/falsis/replay<br/>game replays"]
    end
    CLI -- "prints gnokey calls" --> A
    APP -- "JSON-RPC reads" --> A
    APP -- "m_call" --> AD -- "signed tx" --> A
    CLI -- "fetch" --> HOST
    APP -- "fetch" --> HOST
    A --> T --> L
    A2 --> T
    R --> T
```

| Path | What it is |
|---|---|
| [`p/…/falsis/life`](gno/p/life/) | 64×64 torus, B3/S23. **Bit-parallel** `Step`: each row is a `uint64`, and all 64 cells are updated at once with a bit-sliced neighbour counter. Canonical 512-byte encoding, hex, SVG. Pure, no imports. |
| [`p/…/falsis/trace`](gno/p/trace/) | Domain-separated SHA-256 Merkle trace, proofs, `VerifyEndpoints`, and `VerifyFraud` (the one-step verifier). Pure, so any realm can import it. |
| [`r/…/falsis/arena`](gno/r/arena/) | Claims, bonds through the banker, the challenge window, payouts, events (`ClaimOpened`, `ClaimSlashed`, `ClaimFinalized`), and a gnoweb UI drawn as SVG by `Render`. |
| [`r/…/falsis/arena/v2`](gno/r/arena/v2/) | Everything in `arena`, plus the data-availability game: `RequestLeaf`, `RevealLeaf`, `SlashSilent`, with request bonds held in escrow ([design and live run](docs/DATA_AVAILABILITY.md)). Earlier prototypes are in [`gno/r/prototypes/`](gno/r/prototypes/). |
| [`p/…/falsis/replay`](gno/p/replay/) | Second use case: a deterministic game whose forged high score is proven with one tick, on the same Merkle tree ([details](docs/GAME_REPLAY.md)). |
| [`cmd/falsis`](cmd/falsis/) | Go CLI: `propose` (honest or deliberately lying), `watch` (finds the first bad generation, prints the `Challenge` call), `bisect` and `reveal` (arena v2, trace withheld), `bench`, `seed`. Uses **byte-identical copies** of the on-chain packages (`scripts/sync_cli.sh`). |
| [`app/`](app/) | Static web app with no dependencies: its own SHA-256, Merkle and Life engine (`falsis-core.js`), JSON-RPC reads, Adena signing, the 30-second mainnet tour, and the bisection and replay demos (`learn.js`). |

📐 **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** has the full design:
- the board bit layout and the bit-sliced `Step`
- the tree with padding
- the claim state machine, with a sequence diagram for every call
- the order of checks in `VerifyFraud`
- invariants and trust boundaries
- the cost model
- Adena signing and the deploy state machine
- the reasons behind each design decision

## Try it

### In the browser (2 minutes)

Open **https://falsis.vercel.app**. It starts on Onyx testnet; the switch in the top bar moves to mainnet.

0. **Prove it in 30 seconds.** No wallet, no terminal. The tour reads mainnet claim #3, downloads its trace, recomputes 1,024 generations, circles the wrong cell at 617, verifies the fraud proof locally (1,248 bytes instead of re-running everything), and checks that mainnet reached the same verdict.
1. **Hunt.** Live claims from the realm on the network you pick (Onyx or mainnet). Pick an open claim, the browser downloads its published trace and hashes all 1,025 generations, you tap the broken cell, hold to build the proof, and sign a real `Challenge` in Adena on that network. The bond lands in your wallet and the payout shows your actual balance change. Onyx keeps open lying claims with long windows ready to hunt ([traces](app/traces/)).
2. **Chain → claim #2 → Verify.** The app downloads the claim's published trace, checks it against `ClaimInfo`, and recomputes it. 1,025 leaves light up and stop at **generation 617**, with the wrong cell circled.
3. **Connect Adena.** Press *Demo lie*, then *Open claim*, to open a real lying claim from a public trace. Then press *Verify* and *Challenge*, and the bond lands in your wallet. Without Adena, every action also shows the equivalent `gnokey` command.

The app never asks for a key and never signs anything itself. Deep links: `#tour`, `#net=testnet&claim=2`, `#net=testnet&tab=watch&watch=2`, `#tab=create&demo=1`.

### From the terminal (90 seconds)

```bash
cd cmd/falsis && go build -o falsis . && cd ../..
P=gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena

# 1. a dishonest proposer lies at generation 617
./cmd/falsis/falsis propose -net testnet -seed rpentomino -gens 1024 -cheat 617 \
   -uri https://raw.githubusercontent.com/<you>/<repo>/main/lie.json -pkg $P -key <KEY> -out lie.json
#    publish lie.json at that URL, then run the printed OpenClaim command

# 2. a watcher recomputes and catches it
./cmd/falsis/falsis watch -net testnet -trace lie.json -claim <ID> -pkg $P -key <WATCHER>
#    checks the file against ClaimInfo (gens, root, seed, status, deadline); fails closed
#    "FRAUD at generation 617", exit code 3; run the printed Challenge command
```

Seeds: `rpentomino`, `acorn`, `diehard`, `glider`, `gosper`, `random:<n>`, or any 1,024-character hex board.

The CLI **never signs**. It prints `gnokey` commands for you to review.
- `-net` defaults to testnet, so mainnet needs an explicit `-net mainnet`.
- `-max-deposit 2000000ugnot` adds a storage-deposit cap.
- Every value that ends up in a command is checked against a shell-safe character set.

Exit codes: `0` nothing to challenge, `1` error, `2` usage, `3` fraud found.

## Security model

| Attack | Defence |
|---|---|
| Lie in any intermediate generation | Slashed by one `Challenge` at the first wrong generation. |
| Swap the seed or the result after opening | Both are checked as leaf 0 and leaf `gens` in `OpenClaim` and stored on-chain. |
| Reuse a valid board at another generation | The generation index is inside every leaf hash; the position comes from the path bits. |
| Pass a node or a padding slot off as a leaf | Domain separation (`0x00` leaf, `0x01` node, `0x02` pad). The index must be ≤ `gens`, and the path length must equal the depth exactly. |
| Slash an honest proposer | Impossible: `VerifyFraud` reverts when the transition is correct. Tested on every transition of honest traces. |
| Double payout or re-entrancy | One-way states (Open → Slashed or Open → Finalized). State changes before coins move. |
| Grief a proposer with false challenges | A false challenge reverts and changes nothing; the attacker pays the gas. So challengers need no bond. |
| Withdraw during the window | `Finalize` requires `height > deadline`; `Challenge` requires `height ≤ deadline`. No block allows both. |
| Phantom deposit through another realm | `OpenClaim` requires a direct user call and exactly one `ugnot` coin. |
| Coins stuck outside the accounting | Only `OpenClaim` accepts coins. `Challenge`, `Finalize` and `Bench` refuse any `-send`. |
| Markdown injection through the trace URI | Allow-list: `http`, `https`, `ipfs`; safe characters; at most 200. |
| Withhold the trace so nobody can build a proof | Arena v2: any watcher can force a leaf with `RequestLeaf`; silence for 30 blocks loses the bond (`SlashSilent`). |
| Answer a data request with a fake leaf | Every `RevealLeaf` is checked under the root committed at opening. |
| Spam data requests at an honest proposer | Each request costs 0.1 GNOT, held in escrow and paid to the honest proposer at `Finalize`; at most 40 per claim. |
| Make the watcher pay the liar for answers | Request bonds are never paid on answer. A slash refunds every one to its watcher; only an honest `Finalize` releases them to the proposer. |

**Assumptions, stated rather than hidden:**

- **Data availability.** Watchers need the leaf hashes: 1,025 × 32 bytes ≈ 33 KB (about 72 KB as JSON, 1.1 MB with boards).
  - In v1 (`arena`) a proposer who posts a lie and never publishes the trace cannot be challenged. v1 makes this visible: every claim must name a public `traceURI`, and the CLI refuses to propose without one.
  - Arena v2 removes the assumption: a watcher demands leaves one at a time, a silent proposer is slashed by timeout, and a binary search over the answers ends at the lie ([live run on Onyx](docs/DATA_AVAILABILITY.md#live-run-on-onyx-2026-12-18)). Request bonds sit in escrow, so the watcher nets +0.967 GNOT on a 10-request bisection. It is live on Onyx and published on mainnet, awaiting approval.
- **At least one honest watcher** must be online during the window (30 to 200,000 blocks). This is the standard optimistic assumption.
- **Front-running.** A pending `Challenge` is public, and a copy that lands first takes the bond. The liar is still slashed. Commit-reveal challenges are on the roadmap.
- Falsis is optimistic. It is secure when the trace is available and one honest watcher is online, and it does not claim more.

## Gas, storage and incentives

Measured on Onyx (1 ugnot per 1,000 gas). Each figure is the median of three runs with different seeds; runs 2 and 3 set a deposit cap on every transaction. Raw rows: [`onyx-bench.tsv`](docs/deployments/onyx-bench.tsv).

Mainnet charges the same gas price, and its demo transactions land on the same numbers. `Challenge` used 45,744,929 gas on mainnet, 0.02% below the Onyx median. `OpenClaim` used 40.0M and 39.9M, and `Finalize` 4.9M.

| Call | Gas used (median) | Storage fee (median) |
|---|---|---|
| `Bench(rpentomino, 1024)`, simulated | **out of gas** at the 3,000M block limit | — |
| `Bench(rpentomino, 64)`, simulated | 201,690,631 | 500 ugnot |
| `OpenClaim`, 1,024 gens, two endpoint proofs | 40.4M – 41.2M | ≈ 1,131,000 ugnot |
| `Challenge`, gen 617, full board + 2 paths (depth 11) | 45,753,132 | 42,900 ugnot |
| `Challenge`, gen 617, leaf hash only | 34,130,888 | 7,900 ugnot |
| `Finalize` | 5,198,146 | 500 ugnot |

A challenge does **not** get more expensive as the computation gets longer. It costs one `Step` plus `2 × depth` hashes, and depth grows with log₂(gens).

**Incentives.**
- A challenge stores the computed board, the claimed leaf and **at most 64** differing cells, never a second full board. So the challenger's deposit is small and bounded.
- `MinBond` is 1 GNOT so that catching a lie pays. On Onyx the challenger netted **+856,300 ugnot**: the 1,000,000 bond, minus 100,000 in gas and 43,700 in storage. Balances were checked before and after. That is one testnet run at today's gas price, not a guarantee.
- Opening a claim costs the proposer about 1.2 GNOT in gas and storage on top of the bond.

Lying has negative expected value as long as one watcher is watching, and watching pays.

## Proven on a live chain

Both networks run the same packages and the same demo: a lie at generation 617 slashed by one `Challenge`, an honest claim finalized after its window. Mainnet also ran a two-wallet demo, and Onyx ran the data-availability game on arena v2. Both networks also keep lying claims open for anyone to slash from the web app's Hunt view. Every transaction hash, gas figure and balance check is in the deployment records.

| Result | Mainnet ([record](docs/deployments/mainnet.md#live-demo-on-mainnet)) | Onyx ([record](docs/deployments/onyx.md)) | Total |
|---|---|---|---|
| Claims opened (1,024 generations each) | **5** | **17** (14 on `arena`, 3 on arena v2) | **22** |
| Lies slashed | **2** at generation 617, one by a second wallet | **8**: 6 by `Challenge`, 1 after a 10-step bisection with the trace withheld, 1 by timeout (`SlashSilent`) | **10** |
| Honest claims finalized, bonds returned | **1** | **4** (by a third party) | **5** |
| Invalid calls rejected against live state | **6** | **7** + an early `Finalize` | **14** |
| Open now, waiting to be caught in the Hunt view | **2** lies ([#4](docs/deployments/mainnet.md#open-claims-for-the-hunt-view-2026-12-18), #5) | **5**: 4 lies, 1 honest ([#10–#14](docs/deployments/onyx.md#open-claims-for-the-hunt-view-2026-12-18)) | **7** |
| Bonds stuck in settled claims | 0 GNOT | 0 GNOT | 0 GNOT |

Mainnet's slashed claim:
- Page: [claim #1, slashed at 617](https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena:claim/1)
- `Challenge` tx: `v/YP2iJ5h537THZio/zxLziMcJ2zYA/FaGtAzilyZIQ=`, block 2360088, 45,744,929 gas

The rejected calls cover these cases:
- a second challenge of a slashed claim
- a challenge of a finalized claim
- a second `Finalize`
- `Finalize` on a slashed claim
- `Finalize(99)`
- `Finalize` before the deadline
- coins sent to `Finalize` and `Bench`

Every demo trace is public in [`demo/`](demo/), and the root of each downloaded file equals the root stored on-chain.

### Two wallets on mainnet

A controlled demo: both wallets belong to the Falsis team and the lie is deliberate demo data. What it shows is real: a second wallet, working only from the public trace, found the lie and the realm paid it.

| Step | Wallet | Block | Tx hash |
|---|---|---|---|
| Alice opens claim #3: 1,024 generations, lie at 617, 1 GNOT bond | Alice `g194dl0…cvpz` | 2360582 | `OlkEbQcFk6VGcMKgBL+G1BsdRQ3ByOxSXG644uaMeII=` |
| Bob downloads the trace from its public URL, `falsis watch -net mainnet -key bob`: **FRAUD at generation 617** | Bob `g1eq02er…wzuf` | — | — |
| Bob's `Challenge` slashes claim #3; the bond goes to Bob | Bob | 2360590 | `RPOG8KmBvrdJkgtZ7squK8hexCJe96EDcSQgHviGLuI=` |

Bob: 2,000,000 → 2,857,300 ugnot (**+857,300** after gas and storage). Alice: 4,410,800 → 2,182,000 ugnot (bond lost). Page: [claim #3](https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena:claim/3). Full record: [mainnet.md](docs/deployments/mainnet.md#two-wallets-alice-lies-bob-catches-her-claim-3).

## Data availability: arena v2

What if the proposer never publishes the trace? In arena v2 a watcher bonds 0.1 GNOT and asks for any single leaf (`RequestLeaf`). The proposer has 30 blocks to answer with a leaf that verifies under its committed root (`RevealLeaf`), or anyone calls `SlashSilent` and the bond goes to the watcher. Each answer halves the search, so a watcher with only the on-chain seed pins the first wrong generation of 1,024 in 10 requests, then finishes with the ordinary one-step `Challenge` using the paths already on-chain.

```
falsis bisect -claim 1 -pkg …/arena/v2      # watcher: prints the one next action
  ask 512 ✓ · 768 ✗ · 640 ✗ · 576 ✓ · 608 ✓ · 624 ✗ · 616 ✓ · 620 ✗ · 618 ✗ · 617 ✗
  → Challenge(617) with the revealed paths: slashed
```

Request bonds are held in escrow. A slash refunds every one to its watcher, and only an honest proposer collects them, at `Finalize`. Storage is packed so a request costs the watcher 12,400 ugnot in total.

Run live on Onyx with the trace withheld: claim #1 bisected and slashed at 617 (the watcher netted **+966,600 ugnot** after every fee and deposit), claim #2 slashed by timeout after one answer, claim #3 (honest) answered a spot check and was finalized with bond + request bond. Design, the review that led here, all transactions and costs: **[docs/DATA_AVAILABILITY.md](docs/DATA_AVAILABILITY.md)**.

## Second use case: game replays

The proof works for any deterministic step function. [`p/replay`](gno/p/replay/) applies it to a game: the player claims *seed + input log = score*, commits to every tick, and anyone who replays it off-chain proves a forged tick by re-running only that tick (`replay.VerifyFraud`). In the tests a player adds 50 points at tick 700 of 1,024 (claimed 140, real 90). The watcher finds tick 700 and the verifier re-runs one tick. Same Merkle tree, separate leaf domain, live on mainnet and Onyx, playable in the web app under *How it works*. Details: **[docs/GAME_REPLAY.md](docs/GAME_REPLAY.md)**.

## PRD traceability

Every functional requirement of the product requirements document (v1.1), with its evidence:

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-01 | Deterministic Life engine, same canonical board in Go and Gno | ✅ | GnoVM + Go tests; `test_app_core.sh` (browser = CLI byte for byte) |
| FR-02 | Merkle commitment: 1,025 leaves, depth 11, endpoint proofs, negative tests | ✅ | `p/trace` tests (wrong index, padding, path length) |
| FR-03 | `OpenClaim`: min bond, window, URI, endpoints; a failed open leaves no state | ✅ | realm tests; 9 opens on Onyx |
| FR-04 | `Challenge`: lie at 617, one `Step`, claim slashed | ✅ | 1 slash on mainnet, 6 on Onyx (full board and hash only) |
| FR-05 | `Finalize` after the deadline by a third party, refund to the proposer | ✅ | 1 finalization on mainnet, 3 by a third party on Onyx; early `Finalize` rejected on both |
| FR-06 | Single payout: replays and invalid states revert | ✅ | 14 rejected calls on live mainnet and Onyx state; balance checks |
| FR-07 | Watcher checks root, seed, gens, status, deadline; fail-closed | ✅ | `falsis watch`; web app *Verify* |
| FR-08 | Trace host reachable and the file matches the root | ✅ | `demo/*.json` on GitHub raw, roots verified |
| FR-09 | Render: SVG boards, diff, hash-only explanation, truncated-diff label | ✅ | on-chain claim pages; 128-cell diff test |
| FR-10 | Deployment: three packages live, right chain, right source | ✅ | all three live on mainnet and Onyx; on-chain source byte-identical; full demo on both ([mainnet.md](docs/deployments/mainnet.md)) |
| FR-11 | Script error handling: a failed simulation exits non-zero; `unknown` never publishes | ✅ | `test_deploy.sh` against a fake `gnokey` |
| FR-12 | Storage-deposit cap and testnet default | ✅ | `-max-deposit` on the bench transactions; CLI defaults to testnet |
| FR-13 | Benchmarks: 64/1,024 `Bench`, `Challenge`, real fee and deposit table | ✅ | three-run medians above |
| FR-14 | Docs and license: real links, assumptions, reproducible demo | ✅ | this README, [ARCHITECTURE.md](docs/ARCHITECTURE.md), Apache-2.0 |
| FR-15 | Web app: live data, no fake success, wallet approvals | ✅ | https://falsis.vercel.app with Adena |

## Tests

```bash
./scripts/gnotest.sh           # GnoVM, the real thing: 55 tests incl. full realm and data-availability flows
./scripts/gotest.sh            # p/life + p/trace on the Go toolchain: 25 tests
./scripts/typecheck_realm.sh   # realm against chain stubs, every failure path: 37 tests
./scripts/test_deploy.sh       # deploy.sh against a fake gnokey (live / absent / unknown / inert / failed sim)
./scripts/test_app_core.sh     # web engine == Go CLI: trace file, OpenClaim and Challenge arguments
```

`r/arena/flow_gnovm_test.gno` runs open → challenge → slash and open → wait → finalize on the GnoVM with real crossing calls, a real banker and real block heights. `r/arena/v2/flow_gnovm_test.gno` runs the data-availability game the same way: a silent proposer slashed by timeout, a bisection to the lie with the trace withheld, an honest proposer that answers and finalizes, every watcher refunded after a silent slash, and the request rules (duplicates, wrong leaf, wrong path, coins, early slash). Every flow checks that the realm's balance equals what it owes. The 55 tests are 44 for the shipped packages and 11 for the two prototypes in `r/prototypes/`.

Highlights:
- The bit-parallel `Step` matches a cell-by-cell reference on random boards for 360 generations. Block, blinker across both torus edges, glider (home after 256 generations), extinction and overcrowding are all covered.
- Every leaf verifies. A wrong index, a wrong generation, a padding slot and a wrong path length are all rejected.
- An honest trace cannot be slashed at any transition. A lie at 217 is caught at exactly 217 and at no later generation.
- An honest claim finalizes and its bond returns once. A cheater is slashed at 617 and paid once, and every later path fails. The deadline boundary holds, and invalid opens leave no state.
- A forged game score is caught at the exact tick; an honest tick can never be challenged (`p/replay`).

The chains run recent gno master, not the `v1.0.0` tag, whose stdlib lacks `chain/runtime/unsafe`. Build `gno` from master and set `GNOROOT` to that checkout. Latest results: [`docs/test-results/gnovm.txt`](docs/test-results/gnovm.txt).

## Deploy

```bash
ADDR=g1... KEY=mykey NET=testnet SIMULATE=1 ./scripts/deploy.sh   # gas + deposit only, nothing broadcast
ADDR=g1... KEY=mykey NET=testnet ./scripts/deploy.sh
ADDR=g1... KEY=mykey NET=mainnet ./scripts/deploy.sh              # permanent paths, asks for confirmation
```

The script publishes packages in dependency order and treats each one as a small state machine ([diagram](docs/ARCHITECTURE.md#10-deployment-topology)):
- It publishes **only** from `absent`. `unknown` (an RPC error or an unexpected answer) is queried again and never leads to publishing.
- It waits through `inert` until the package is `live`.
- It compares every on-chain `.gno` file with the local build. A mismatch stops the script, because mainnet paths are permanent.

It is resumable and works on Linux and macOS. `KEY_PASSWORD_FILE=<file>` feeds the key password on stdin.

## Repository layout

```
gno/
  p/life/          engine: Step, codec, SVG                         (pure)
  p/trace/         Merkle trace, VerifyEndpoints, VerifyFraud       (pure)
  p/replay/        second use case: verifiable game replays         (pure)
  r/arena/         realm: claims, bonds, Render + GnoVM flow tests
  r/arena/v2/      arena + data availability (RequestLeaf, RevealLeaf, SlashSilent, escrow)
  r/prototypes/    arena2, arena3: earlier data-availability designs, kept because they are on Onyx
cmd/falsis/        Go CLI with byte-identical copies of p/life and p/trace (+ bisect, reveal)
app/               web app: index.html, hunt.js, app.js, learn.js, falsis-core.js
demo/              public demo traces (honest, lie, lie-hashonly)
docs/
  ARCHITECTURE.md  design, diagrams, invariants, cost model
  DATA_AVAILABILITY.md  arena v2: design, review history, live Onyx run
  GAME_REPLAY.md   second use case
  deployments/     Onyx and mainnet records: tx hashes, gas, balances, logs
  test-results/    latest GnoVM run
scripts/           deploy, tests, bench, CLI sync
```

## Roadmap

1. **Arena v2 on mainnet:** published, waiting for the approvers to enable it.
2. **Generic step interface:** one realm that takes the step function as a parameter, so Life, replays and others share the claim lifecycle ([how](docs/ARCHITECTURE.md#12-extending-falsis)).
3. **Commit-reveal challenges** against front-running.
4. **Execution bisection** for states too large to recompute in one step.
5. **Watcher network:** `falsis watch` / `falsis bisect` as a service that splits bounties.

Use cases include:
- on-chain games with heavy off-chain simulation
- verifiable leaderboards
- oracle and batch computations
- agent pipelines that commit to each step

In short, Falsis fits any long deterministic computation whose result a contract has to rely on.

## License

[Apache-2.0](LICENSE)
