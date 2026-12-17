package arena

// End-to-end tests that need the GnoVM (run with `gno test`): real crossing
// calls, real banker transfers, real block heights. The Go harness in
// scripts/typecheck_realm.sh skips this file and covers the same flows,
// plus the failure paths, against stubs.

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"

	"gno.land/p/YOURADDR/falsis/life"
	"gno.land/p/YOURADDR/falsis/trace"
)

const arenaPath = "gno.land/r/YOURADDR/falsis/arena"

type gtrace struct {
	boards []life.Board
	leaves []trace.Hash
	root   trace.Hash
}

func gbuild(seed life.Board, gens, cheat int) gtrace {
	var t gtrace
	b := seed
	for i := 0; i <= gens; i++ {
		if i > 0 {
			b = life.Step(b)
		}
		if cheat > 0 && i == cheat {
			b = b.Set(32, 32, !b.Get(32, 32))
		}
		t.boards = append(t.boards, b)
		t.leaves = append(t.leaves, trace.LeafHash(i, b))
	}
	t.root = trace.Root(t.leaves)
	return t
}

func (t gtrace) path(i int) string { return trace.EncodePath(trace.Proof(t.leaves, i)) }

func ugnotOf(addr address) int64 {
	coins := banker.NewReadonlyBanker().GetCoins(addr)
	for _, c := range coins {
		if c.Denom == "ugnot" {
			return c.Amount
		}
	}
	return 0
}

func gopen(cur realm, t gtrace, gens int, who address, bond int64, window int64) int {
	coins := chain.NewCoins(chain.NewCoin("ugnot", bond))
	// The VM credits a MsgCall's -send to the realm; in tests we do it by hand.
	testing.IssueCoins(chain.PackageAddress(arenaPath), coins)
	testing.SetOriginSend(coins)
	testing.SetRealm(testing.NewUserRealm(who))
	return OpenClaim(cross(cur), t.boards[0].Hex(), t.boards[gens].Hex(), gens, t.root.Hex(),
		t.path(0), t.path(gens), window, "https://example.org/trace.json")
}

var gseed = life.Parse(28, 28, []string{".##", "##.", ".#."})

func TestGnoVMCheaterIsSlashed(cur realm, t *testing.T) {
	mallory := chain.PackageAddress("test/mallory")
	bob := chain.PackageAddress("test/bob")
	gens, cheat := 64, 37
	lie := gbuild(gseed, gens, cheat)

	id := gopen(cur, lie, gens, mallory, 1000000, 50)
	if ClaimStatus(id) != "open" {
		t.Fatal("claim must be open")
	}

	before := ugnotOf(bob)
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(bob))
	Challenge(cross(cur), id, cheat, lie.boards[cheat-1].Hex(), lie.path(cheat-1), lie.boards[cheat].Hex(), lie.path(cheat))

	if ClaimStatus(id) != "slashed" {
		t.Fatal("claim must be slashed")
	}
	if got := ugnotOf(bob) - before; got != 1000000 {
		t.Fatalf("challenger must receive the bond, got %d", got)
	}
	if !strings.Contains(Render("claim/"+itoaT(id)), "Fraud proven at generation 37") {
		t.Fatal("claim page must show the fraud")
	}
}

func TestGnoVMHonestClaimFinalizes(cur realm, t *testing.T) {
	alice := chain.PackageAddress("test/alice")
	carol := chain.PackageAddress("test/carol")
	gens := 64
	x := gbuild(gseed, gens, 0)

	id := gopen(cur, x, gens, alice, 1500000, 30)
	testing.SkipHeights(31)

	before := ugnotOf(alice)
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(carol))
	Finalize(cross(cur), id) // anyone may finalize; the bond goes to the proposer

	if ClaimStatus(id) != "final" {
		t.Fatal("claim must be final")
	}
	if got := ugnotOf(alice) - before; got != 1500000 {
		t.Fatalf("proposer must get the bond back, got %d", got)
	}
}

func itoaT(v int) string {
	if v == 0 {
		return "0"
	}
	s := ""
	for v > 0 {
		s = string(rune('0'+v%10)) + s
		v /= 10
	}
	return s
}

// A lie that changes many cells: the claim page keeps at most MaxDiffStored
// of them and says the drawing is partial.
func TestGnoVMLargeDiffIsTruncated(cur realm, t *testing.T) {
	mallory := chain.PackageAddress("test/mallory2")
	bob := chain.PackageAddress("test/bob2")
	gens, cheat := 16, 9
	var x gtrace
	b := gseed
	for i := 0; i <= gens; i++ {
		if i > 0 {
			b = life.Step(b)
		}
		if i == cheat {
			for c := 0; c < life.Size; c++ { // flip two whole rows: 128 cells
				b = b.Set(5, c, !b.Get(5, c))
				b = b.Set(50, c, !b.Get(50, c))
			}
		}
		x.boards = append(x.boards, b)
		x.leaves = append(x.leaves, trace.LeafHash(i, b))
	}
	x.root = trace.Root(x.leaves)

	id := gopen(cur, x, gens, mallory, 1000000, 50)
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(bob))
	Challenge(cross(cur), id, cheat, x.boards[cheat-1].Hex(), x.path(cheat-1), x.boards[cheat].Hex(), x.path(cheat))

	c := claims[id-1]
	if c.DiffCount <= MaxDiffStored || len(c.DiffCells) != MaxDiffStored {
		t.Fatalf("want more than %d differing cells with %d stored, got %d / %d", MaxDiffStored, MaxDiffStored, c.DiffCount, len(c.DiffCells))
	}
	if !strings.Contains(Render("claim/"+itoaT(id)), "(first 64 shown)") {
		t.Fatal("claim page must say the diff is partial")
	}
}
