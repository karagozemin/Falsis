# DoraHacks submission: Falsis — Life Arena

Gnome Tavern Hackathon (DoraHacks #2470).

> **Compute 1,024 steps off-chain. Prove a lie in one.**
> Falsis makes expensive computations independently verifiable on Gno.land.
>
> No wallet, 30 seconds: https://falsis.vercel.app/#tour

## Details (top of the form)

- **Mainnet deployment link:** https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena
  *(Falsis runs on Gno.land mainnet (gnoland-1) and Onyx testnet; the web app switches between both. Full demo on both: on mainnet 3 claims (2 lies slashed at generation 617, one of them by a second wallet; 1 honest claim finalized); on Onyx 12 claims, 8 lies slashed (one after a bisection with the trace withheld, one by timeout), 4 honest claims finalized. Lying claims are also kept open on both networks (mainnet #4 and #5, Onyx #10–#13) so anyone can slash one from the app's Hunt view with Adena.)*
- **Mainnet realm path:** `gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena`
  (packages: `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/life`, `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/trace`)
- **Testnet (live, full demo):** https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena
- **Data availability (Onyx):** https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena/v2
- **Second use case, game replays (mainnet and Onyx):** `gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/replay`
- **Web app:** https://falsis.vercel.app (mirror: https://karagozemin.github.io/Falsis/)
- **Repository:** https://github.com/karagozemin/Falsis (Apache-2.0)

## Short description

Falsis is an optimistic verifiable-computation protocol for Gno.land, demonstrated through Conway's Game of Life. A proposer commits to an off-chain simulation and locks a GNOT bond. An independent watcher can prove a wrong transition with two Merkle membership proofs. The realm recomputes one generation and settles the bond. Life Arena makes disputes visible through on-chain-rendered boards. The protocol assumes publicly available trace data and an active honest watcher.

## Longer description

Long computations are expensive or impossible to run on-chain, and off-chain results normally have to be trusted. Falsis brings the optimistic-rollup idea to Gno.land as a small, reusable protocol:

1. **Claim.** `OpenClaim` stores the seed, the final board, the Merkle root of all 1,025 generations and a bond. Both ends are proven against the root.
2. **Watch.** Anyone recomputes the published trace (CLI or web app) and compares it leaf by leaf with the claim on-chain.
3. **Challenge.** At the first wrong generation, two Merkle paths and one board are enough: the realm runs `Step` once. A lie is slashed and the bond goes to the challenger.
4. **Finalize.** If no valid proof arrives before the deadline, anyone can return the bond to the proposer.

What is in the repo:

- `p/…/falsis/life`: bit-parallel 64×64 torus Life engine (B3/S23), canonical 512-byte encoding, SVG rendering. Pure, importable.
- `p/…/falsis/trace`: domain-separated SHA-256 Merkle trace and the one-step fraud verifier. Pure, importable.
- `r/…/falsis/arena`: claims, bonds, deadlines, payouts and a gnoweb UI drawn by `Render`.
- `r/…/falsis/arena/v2`: `arena` plus data availability: `RequestLeaf`, `RevealLeaf`, `SlashSilent` (a silent proposer loses its bond; a binary search over revealed leaves pins the lie even when the trace is withheld). Request bonds are held in escrow: refunded to the watchers on a slash, paid to an honest proposer at `Finalize`.
- `p/…/falsis/replay`: second use case, verifiable game replays: a forged high score is proven by re-running one tick.
- `cmd/falsis`: Go CLI (`propose`, `watch`, `bisect`, `reveal`, `bench`) that prints `gnokey` commands and never signs.
- `app/`: web app that reads the realm live, creates claims and watches them in the browser, with the same rules as the realm (checked byte for byte against the CLI). Its 30-second tour re-checks a real mainnet slash with no wallet.

## Evidence

- **On mainnet:** claim #1 (lie at generation 617) slashed by one `Challenge` (45,744,929 gas, tx `v/YP2iJ5h537THZio/zxLziMcJ2zYA/FaGtAzilyZIQ=`); claim #2 (honest) finalized after its window. Every on-chain source file is byte-identical to the repository.
- **Two wallets on mainnet (controlled demo, both wallets ours, lie is demo data):** Alice (`g194dl0…cvpz`) opened claim #3 with a lie at 617 (tx `OlkEbQcFk6VGcMKgBL+G1BsdRQ3ByOxSXG644uaMeII=`). Bob (`g1eq02er…wzuf`) downloaded the public trace, found the lie with `falsis watch`, and slashed it (tx `RPOG8KmBvrdJkgtZ7squK8hexCJe96EDcSQgHviGLuI=`). Bob +857,300 ugnot net.
- **Data availability on Onyx (arena v2, traces withheld):** claim #1 bisected in 10 requests and slashed at 617 (tx `n5x2nXEe9m8EU5hSRlFw6DGv9Kpti9sB9DFIu6utY8k=`), watcher net +966,600 ugnot after every fee and deposit; claim #2 slashed by timeout with `SlashSilent` (tx `jCw3PJPJafqyt2zeMiJ6h50V7Dmz+Tumo+nidIHCWTM=`); claim #3 (honest) answered a spot check and finalized with bond + request bond. Every tx, and the review that led to escrow: `docs/DATA_AVAILABILITY.md`.
- **On Onyx:** 9 claims. 3 honest claims finalized by a third party with the bond refunded; 6 lies (full board and hash only) slashed at generation 617 with the bond paid to the challenger. Balances were checked before and after. Seven replay or invalid calls were all rejected. Tx hashes: `docs/deployments/onyx.md`.
- **Gas, median of 3 runs on Onyx:** `Challenge` 45.8M (full board) / 34.1M (hash only). `Bench(64)` 201.7M. `Bench(1024)` does not fit under the 3,000,000,000 block gas limit.
- **Challenger net on Onyx:** +856,300 ugnot (1 GNOT bond − gas fee − storage fee).
- **Tests:** 55 GnoVM tests (44 shipped, 11 for prototypes) (gno master, matching the chain's stdlib), 25 pure Go tests, 37 realm tests against chain stubs, 6 deploy-script regression cases, and JS-vs-Go equivalence checks.

## Assumptions and limits

- In `arena` (mainnet) the trace must be publicly available. Arena v2 enforces availability on-chain and is live on Onyx and published on mainnet, awaiting approval.
- At least one honest watcher must be online before the deadline.
- A copied proof that lands first wins the bond. Commit-reveal is on the roadmap.
- Opening a claim costs about 1.2 GNOT in gas and storage on top of the bond (measured).
- The software is experimental; there is no upper bond limit in the code.
