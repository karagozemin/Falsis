# Demo video script (about 105 s, English, captions + light music)

Recorded from the live site and the live chains. The two wallets are the Falsis team's own demo wallets and every lie is deliberate demo data; captions say so.

| Time | Screen | Caption |
|---|---|---|
| 0–8 s | https://falsis.vercel.app hero | "Compute 1,024 steps off-chain. Prove a lie in one." · "Falsis makes expensive computations independently verifiable on Gno.land." |
| 8–26 s | *Prove it in 30 seconds* tour on mainnet claim #3 | reads the claim from mainnet → downloads the public trace, root matches → recomputes 1,024 generations, first broken step 617 → the wrong cell circled → the 1,248-byte proof → "Your browser's verdict matches the real mainnet transaction: generation 617" |
| 26–41 s | gno.land, `arena:claim/3` | Two wallets on mainnet: Alice opened a lying claim with a 1 GNOT bond; Bob found it from the public trace and took the bond; the realm draws the verdict with `Render()` |
| 41–58 s | Hunt | scan a claim, tap the wrong cell, hold to build the proof, submit: +0.856 GNOT |
| 58–64 s | How it works, gas bars | 1,024 generations on-chain run out of gas; one proof costs 1.5% of a block |
| 64–82 s | How it works, bisection demo, then Onyx `arena2:claim/2` | trace withheld: any leaf can be demanded, 10 requests pin 617, then the one-step `Challenge`; a silent proposer is slashed ("data withheld") |
| 82–96 s | How it works, game replay | a forged high score (+50 at tick 700) proven by re-running 1 tick of 1,024 |
| 96–106 s | numbers, hero | 15 claims, 10 lies slashed, 5 honest claims finalized, 0 bonds stuck · falsis.vercel.app · github.com/karagozemin/Falsis |

Tabs used:

- https://falsis.vercel.app/#tour
- https://gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena:claim/3
- https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena2:claim/2

To reproduce a fresh two-wallet challenge from the terminal:

```bash
cd cmd/falsis && go build -o falsis . && cd ../..
P=gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena
./cmd/falsis/falsis propose -seed rpentomino -gens 1024 -cheat 617 -window 300 \
  -uri https://raw.githubusercontent.com/karagozemin/falsis/main/demo/lie.json -pkg $P -key alice -out demo/lie.json
# Alice runs the printed OpenClaim command; then Bob, with his own copy of the trace:
./cmd/falsis/falsis watch -trace lie.json -claim <ID> -pkg $P -key bob
# Bob runs the printed Challenge command
```

With the trace withheld (arena v2), Bob runs `falsis bisect -claim <ID> -pkg …/arena/v2` repeatedly instead, and Alice answers with `falsis reveal`.
