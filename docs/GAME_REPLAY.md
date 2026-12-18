# Second use case: verifiable game replays

Falsis is not specific to the Game of Life. Any deterministic `Step(state, input) → state` with a canonical encoding can be committed with the same Merkle tree and checked with the same one-step proof. `p/replay` shows this on a different kind of computation: a game whose high score a leaderboard has to trust.

| | |
|---|---|
| Package (Onyx) | [`gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/replay`](https://onyx.testnets.gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/replay) |
| Package (mainnet) | [`gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/replay`](https://gno.land/p/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/replay), live since 2026-12-18 |
| Source | [`gno/p/replay/replay.gno`](../gno/p/replay/replay.gno) |
| Tests | [`replay_test.gno`](../gno/p/replay/replay_test.gno): 5 GnoVM tests |
| Browser demo | *How it works → Same proof, other computations* on https://falsis.vercel.app (a JS port that gives the same states, checked against the GnoVM) |

## The problem

An on-chain leaderboard that accepts "I scored 140" needs to know the score is real. Re-running the replay on-chain costs gas for every tick, and a long replay does not fit in a block. Trusting the client means trusting the cheater.

## The game

"Orchard": a runner on a 32×32 torus collects fruit.

- Each tick takes one move: `U`, `D`, `L`, `R` or `.` (stand still).
- Reaching the fruit scores 1 point, or 3 if it comes within 12 ticks of the previous one.
- The next fruit appears where a seeded xorshift64 generator says.
- State is 18 bytes: runner, fruit, score, ticks since the last fruit, rng. All integer arithmetic, so every machine computes the same states.

## The commitment

Same tree as Life (node and padding hashes, paths, `trace.Root`, `trace.Proof`, `trace.VerifyLeaf`), with its own leaf domain so a game state can never be passed off as a Life board:

```
leaf(i) = SHA256(0x00 ‖ "falsis/replay/v1" ‖ u64be(i) ‖ state_i)     state = 18 bytes
```

The input log is public: it is the replay itself, one byte per tick, and a realm stores it with the claim. Storage is cheap; running it is what is expensive, and that is what moves off-chain.

## The proof

```go
replay.VerifyFraud(root, ticks, tick, prevState, prevPath, move, claimedLeaf, claimedPath)
```

1. `prevState` must be the committed state at `tick − 1` (checked under `root`).
2. `claimedLeaf` must be the committed leaf at `tick`.
3. The verifier plays **one** tick, `Step(prevState, move)` with the move taken from the stored input log, and compares hashes.
4. It returns the real state when the tick was forged, and an error when it was played correctly. An honest replay can never be slashed.

## What the tests show

| Test | Shows |
|---|---|
| `TestRunIsDeterministic` | same seed + inputs → same final state; the bot collects 90 points in 1,024 ticks |
| `TestStateRoundTrip` | canonical 18-byte encoding; off-board positions refused |
| `TestForgedHighScoreIsCaught` | a player adds 50 points at tick 700 and keeps playing from the lie (claimed 140, real 90). The watcher finds the first different leaf at **tick 700**, and `VerifyFraud` proves it by re-running that tick only. |
| `TestHonestTickCannotBeChallenged` | a correct tick is never "fraud" |
| `TestProofMustMatchTheCommitment` | a state from another tick or an invalid move is refused; replay leaves never collide with padding |

## Plugging it into a realm

`arena` and arena v2 hold claims, bonds, windows, payouts and the data-availability game; only the verifier differs. A replay leaderboard realm keeps the same lifecycle and calls `replay.VerifyFraud` where the arena calls `trace.VerifyFraud`, with the move read from the claim's stored input log. The generic version of this is roadmap item 1: one realm that takes the step function as a parameter.

Other computations that fit the same shape:
- deterministic finance: interest, vesting or fee schedules computed over many periods
- AI agent pipelines that commit to each step of a deterministic tool run
- DAO allocation and voting tallies over many rounds
