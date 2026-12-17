# Demo video script (90–120 s, English)

Record on **Onyx** and keep the network label visible; mainnet is awaiting package approval. Use only your own demo wallets. The lie is deliberate demo data.

Tabs to open beforehand:

1. Web app, Onyx: https://karagozemin.github.io/Falsis/#net=testnet
2. Claim #2 in the app: https://karagozemin.github.io/Falsis/#net=testnet&claim=2
3. Watch claim #2: https://karagozemin.github.io/Falsis/#net=testnet&tab=watch&watch=2
4. gnoweb: https://onyx.testnets.gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena:claim/2
5. Tx table: https://github.com/karagozemin/Falsis/blob/main/docs/deployments/onyx.md

| Time | Screen | Narration |
|---|---|---|
| 0–12 s | App, Arena tab, "Onyx testnet" label, counters | "Long computations are expensive to run on-chain. Off-chain results need verification. This is Falsis." |
| 12–28 s | Create claim → "Try the demo lie (gen 617)": seed, root, OpenClaim command | "A proposer runs 1,024 generations off-chain and commits to every one of them, first and last board included, with a Merkle root and a GNOT bond." |
| 28–45 s | Watch tab for claim 2: checklist turns green, then "Fraud at generation 617" | "A watcher recomputes independently, checks the trace against the claim on-chain, and finds the first invalid transition." |
| 45–65 s | Terminal: `falsis watch … -claim 2` output and the Challenge tx in `onyx.md` | "Gno verifies two Merkle paths and recomputes just one generation: about 46 million gas. All 1,024 generations do not even fit in a block." |
| 65–85 s | Claim #2 page: "Fraud proven at generation 617", circled cell, bond paid to the challenger | "The wrong claim is rejected and the bond is paid to the challenger. An honest claim simply finalizes and the bond comes back." |
| 85–105 s | README: gas table, assumptions; mainnet status banner | "Security assumes available trace data and an honest watcher. Everything is open source and measured; mainnet packages are published and awaiting approval." |

To show a brand-new live challenge instead of claim #2:

```bash
cd cmd/falsis && go build -o falsis . && cd ../..
P=gno.land/r/g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz/falsis/arena
./cmd/falsis/falsis propose -seed rpentomino -gens 1024 -cheat 617 -window 300 \
  -uri https://raw.githubusercontent.com/karagozemin/falsis/main/demo/lie.json -pkg $P -key falsis -out demo/lie.json
# run the printed OpenClaim command, then:
./cmd/falsis/falsis watch -trace demo/lie.json -claim <ID> -pkg $P -key bob
# run the printed Challenge command
```

The same lie with the same seed always produces the same root, so `demo/lie.json` already published in the repository matches it.
