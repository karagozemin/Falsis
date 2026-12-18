package arena

// End-to-end tests on the GnoVM (run with `gno test`): real crossing calls,
// real banker transfers, real block heights. They cover the one-step fraud
// proof inherited from arena and the data-availability calls added in v2.

import (
	"chain"
	"chain/banker"
	"fmt"
	"strings"
	"testing"

	"gno.land/p/YOURADDR/falsis/life"
	"gno.land/p/YOURADDR/falsis/trace"
)

const arenaPath = "gno.land/r/YOURADDR/falsis/arena/v2"

type gtrace struct {
	boards []life.Board
	leaves []trace.Hash
	root   trace.Hash
}

func gbuild(seed life.Board, gens, cheat int) gtrace { return gbuild2(seed, gens, cheat, 0) }

func gbuild2(seed life.Board, gens, cheat, block int) gtrace {
	var t gtrace
	b := seed
	for i := 0; i <= gens; i++ {
		if i > 0 {
			b = life.Step(b)
		}
		if cheat > 0 && i == cheat {
			b = b.Set(32, 32, !b.Get(32, 32))
		}
		if block > 0 && i == block {
			// A 2x2 block is a still life: the lie survives to the final board.
			for _, rc := range [][2]int{{50, 50}, {50, 51}, {51, 50}, {51, 51}} {
				b = b.Set(rc[0], rc[1], true)
			}
		}
		t.boards = append(t.boards, b)
		t.leaves = append(t.leaves, trace.LeafHash(i, b))
	}
	t.root = trace.Root(t.leaves)
	return t
}

func (t gtrace) path(i int) string { return trace.EncodePath(trace.Proof(t.leaves, i)) }

func ugnotOf(addr address) int64 {
	for _, c := range banker.NewReadonlyBanker().GetCoins(addr) {
		if c.Denom == "ugnot" {
			return c.Amount
		}
	}
	return 0
}

// send credits coins to the realm the way the VM does for a MsgCall -send.
func send(amount int64) {
	coins := chain.NewCoins(chain.NewCoin("ugnot", amount))
	testing.IssueCoins(chain.PackageAddress(arenaPath), coins)
	testing.SetOriginSend(coins)
}

func gopen(cur realm, t gtrace, gens int, who address, bond int64, window int64) int {
	send(bond)
	testing.SetRealm(testing.NewUserRealm(who))
	return OpenClaim(cross(cur), t.boards[0].Hex(), t.boards[gens].Hex(), gens, t.root.Hex(),
		t.path(0), t.path(gens), window, "https://example.org/withheld.json")
}

func greq(cur realm, who address, id, gen int) {
	send(RequestBond)
	testing.SetRealm(testing.NewUserRealm(who))
	RequestLeaf(cross(cur), id, gen)
}

func greveal(cur realm, who address, id int, t gtrace, gen int) {
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(who))
	RevealLeaf(cross(cur), id, gen, t.leaves[gen].Hex(), t.path(gen))
}

// revealed returns the leaf and path the realm stored for gen.
func revealed(id, gen int) (string, string) {
	s := RevealedLeaf(id, gen) // "leaf:<hex>;path:<hex>"
	parts := strings.Split(s, ";")
	return strings.TrimPrefix(parts[0], "leaf:"), strings.TrimPrefix(parts[1], "path:")
}

// checkSolvency: the realm holds exactly the bonds of open claims plus the
// request bonds of pending and escrowed requests.
func checkSolvency(t *testing.T) {
	t.Helper()
	if have, owe := ugnotOf(chain.PackageAddress(arenaPath)), TotalLocked()+RequestsLocked(); have != owe {
		t.Fatalf("realm holds %d ugnot but owes %d", have, owe)
	}
}

func mustAbort(t *testing.T, want string, f func()) {
	t.Helper()
	r := revive(f)
	if r == nil {
		t.Fatalf("expected an abort containing %q, got none", want)
	}
	if got := fmt.Sprintf("%v", r); !strings.Contains(got, want) {
		t.Fatalf("expected an abort containing %q, got %q", want, got)
	}
}

var gseed = life.Parse(28, 28, []string{".##", "##.", ".#."})

// v1 behaviour is unchanged: a published lie is slashed by one Challenge.
func TestGnoVMCheaterIsSlashed(cur realm, t *testing.T) {
	mallory := chain.PackageAddress("test/mallory")
	bob := chain.PackageAddress("test/bob")
	gens, cheat := 64, 37
	lie := gbuild(gseed, gens, cheat)

	id := gopen(cur, lie, gens, mallory, 1000000, 50)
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
}

// A proposer who withholds the trace and ignores a data request loses the
// bond by timeout. The watcher gets the bond and its request bond back.
func TestGnoVMSilentProposerIsSlashed(cur realm, t *testing.T) {
	mallory := chain.PackageAddress("test/silent")
	bob := chain.PackageAddress("test/bob-da")
	carol := chain.PackageAddress("test/carol-da")
	gens := 64
	lie := gbuild(gseed, gens, 37)

	id := gopen(cur, lie, gens, mallory, 1000000, 50)
	greq(cur, bob, id, 32)
	if PendingRequest(id) == "" {
		t.Fatal("request must be pending")
	}

	// Too early: the proposer still has time.
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(carol))
	mustAbort(t, "reveal window open", func() { SlashSilent(cross(cur), id) })

	testing.SkipHeights(RevealWindow + 1)
	before := ugnotOf(bob)
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(carol)) // anyone may trigger it; the coins go to the requester
	SlashSilent(cross(cur), id)

	if ClaimStatus(id) != "slashed" {
		t.Fatal("silent claim must be slashed")
	}
	if got := ugnotOf(bob) - before; got != 1000000+RequestBond {
		t.Fatalf("requester must receive bond + request bond, got %d", got)
	}
	checkSolvency(t)
	if !strings.Contains(Render("claim/"+itoaT(id)), "Slashed: data withheld") {
		t.Fatal("claim page must say the data was withheld")
	}
	// The proposer cannot answer late.
	testing.SetRealm(testing.NewUserRealm(mallory))
	mustAbort(t, "claim is slashed", func() { RevealLeaf(cross(cur), id, 32, lie.leaves[32].Hex(), lie.path(32)) })
}

// A proposer answers two requests from two watchers, then goes silent.
// The silent request's watcher gets the bond; every watcher gets its own
// request bonds back, and the liar keeps nothing.
func TestGnoVMSilentAfterAnswersRefundsEveryWatcher(cur realm, t *testing.T) {
	mallory := chain.PackageAddress("test/quitter")
	bob := chain.PackageAddress("test/bob-multi")
	carol := chain.PackageAddress("test/carol-multi")
	gens := 64
	lie := gbuild2(gseed, gens, 0, 37)
	id := gopen(cur, lie, gens, mallory, 1000000, 50)
	m0, b0, c0 := ugnotOf(mallory), ugnotOf(bob), ugnotOf(carol)

	greq(cur, carol, id, 32)
	greveal(cur, mallory, id, lie, 32)
	greq(cur, bob, id, 48)
	greveal(cur, mallory, id, lie, 48)
	greq(cur, bob, id, 40) // never answered
	testing.SkipHeights(RevealWindow + 1)
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(carol))
	SlashSilent(cross(cur), id)

	if got := ugnotOf(bob) - b0; got != 1000000+2*RequestBond {
		t.Fatalf("bob must get the bond and his two request bonds, got %d", got)
	}
	if got := ugnotOf(carol) - c0; got != RequestBond {
		t.Fatalf("carol must get her request bond back, got %d", got)
	}
	if got := ugnotOf(mallory) - m0; got != 0 {
		t.Fatalf("the liar must keep nothing, got %d", got)
	}
	checkSolvency(t)
}

// The trace is withheld, but the proposer answers every request. The watcher
// binary-searches the revealed leaves against its own honest leaves, finds
// the first wrong generation and challenges with the revealed paths.
func TestGnoVMBisectionFindsTheLie(cur realm, t *testing.T) {
	mallory := chain.PackageAddress("test/talker")
	bob := chain.PackageAddress("test/bob-bisect")
	gens, cheat := 64, 37
	lie := gbuild2(gseed, gens, 0, cheat)
	honest := gbuild(gseed, gens, 0) // the watcher computes this itself

	id := gopen(cur, lie, gens, mallory, 1000000, 50)
	earned := ugnotOf(mallory)

	lo, hi, requests := 0, gens, 0
	if leaf, _ := revealed(id, gens); leaf == honest.leaves[gens].Hex() {
		t.Fatal("the final board is wrong, so the final leaf must differ")
	}
	for hi-lo > 1 {
		mid := (lo + hi) / 2
		greq(cur, bob, id, mid)
		greveal(cur, mallory, id, lie, mid)
		requests++
		if leaf, _ := revealed(id, mid); leaf == honest.leaves[mid].Hex() {
			lo = mid
		} else {
			hi = mid
		}
	}
	if hi != cheat {
		t.Fatalf("bisection must stop at %d, got %d", cheat, hi)
	}
	if requests > 6 {
		t.Fatalf("64 generations need at most 6 requests, used %d", requests)
	}
	if got := ugnotOf(mallory) - earned; got != 0 {
		t.Fatalf("answers must not pay the proposer before the claim closes, got %d", got)
	}
	if got := RequestsLocked(); got < int64(requests)*RequestBond {
		t.Fatalf("the request bonds must stay in escrow, %d held", got)
	}

	_, prevPath := revealed(id, lo)
	claimedLeaf, claimedPath := revealed(id, hi)
	before := ugnotOf(bob)
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(bob))
	Challenge(cross(cur), id, hi, honest.boards[lo].Hex(), prevPath, claimedLeaf, claimedPath)

	if ClaimStatus(id) != "slashed" {
		t.Fatal("claim must be slashed")
	}
	if got := ugnotOf(bob) - before; got != 1000000+int64(requests)*RequestBond {
		t.Fatalf("challenger must receive the bond and every request bond back, got %d", got)
	}
	if got := ugnotOf(mallory) - earned; got != 0 {
		t.Fatalf("a liar must not keep any request bond, got %d", got)
	}
	checkSolvency(t)
	if !strings.Contains(Render("claim/"+itoaT(id)), "Fraud proven at generation 37") {
		t.Fatal("claim page must show the fraud")
	}
}

// An honest proposer answers a request and gets the bond back plus the
// escrowed request bond at Finalize. A pending request blocks Finalize.
func TestGnoVMHonestProposerAnswersAndFinalizes(cur realm, t *testing.T) {
	alice := chain.PackageAddress("test/alice-da")
	bob := chain.PackageAddress("test/bob-honest")
	gens := 64
	x := gbuild(gseed, gens, 0)

	id := gopen(cur, x, gens, alice, 1500000, 30)
	testing.SkipHeights(20)
	greq(cur, bob, id, 21)
	testing.SkipHeights(11) // past the claim deadline, request still pending

	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(bob))
	mustAbort(t, "is unanswered", func() { Finalize(cross(cur), id) })

	before := ugnotOf(alice)
	greveal(cur, alice, id, x, 21)
	if got := ugnotOf(alice) - before; got != 0 {
		t.Fatalf("the request bond must stay in escrow until Finalize, got %d", got)
	}
	// The answer reopened the window for RevealWindow blocks.
	testing.SetRealm(testing.NewUserRealm(bob))
	mustAbort(t, "challenge window open", func() { Finalize(cross(cur), id) })

	testing.SkipHeights(RevealWindow + 1)
	before = ugnotOf(alice)
	testing.SetRealm(testing.NewUserRealm(bob))
	Finalize(cross(cur), id)
	if ClaimStatus(id) != "final" {
		t.Fatal("claim must be final")
	}
	if got := ugnotOf(alice) - before; got != 1500000+RequestBond {
		t.Fatalf("proposer must get the bond and the escrowed request bond, got %d", got)
	}
	checkSolvency(t)
}

// Data requests follow strict rules.
func TestGnoVMDataRequestRules(cur realm, t *testing.T) {
	mallory := chain.PackageAddress("test/rules")
	bob := chain.PackageAddress("test/bob-rules")
	gens := 64
	lie := gbuild(gseed, gens, 37)
	id := gopen(cur, lie, gens, mallory, 1000000, 50)

	// Endpoints are revealed at opening and cannot be requested again.
	if RevealedGens(id) != "0,64" {
		t.Fatalf("endpoints must be revealed at opening, got %q", RevealedGens(id))
	}
	send(RequestBond)
	testing.SetRealm(testing.NewUserRealm(bob))
	mustAbort(t, "already revealed", func() { RequestLeaf(cross(cur), id, 0) })

	greq(cur, bob, id, 16)
	send(RequestBond)
	testing.SetRealm(testing.NewUserRealm(bob))
	mustAbort(t, "is pending", func() { RequestLeaf(cross(cur), id, 40) })

	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(mallory))
	mustAbort(t, "no pending request for generation 17", func() { RevealLeaf(cross(cur), id, 17, lie.leaves[17].Hex(), lie.path(17)) })
	mustAbort(t, "is not generation 16", func() { RevealLeaf(cross(cur), id, 16, lie.leaves[15].Hex(), lie.path(15)) })
	mustAbort(t, "is not generation 16", func() { RevealLeaf(cross(cur), id, 16, lie.leaves[16].Hex(), lie.path(17)) })

	send(5)
	testing.SetRealm(testing.NewUserRealm(mallory))
	mustAbort(t, "takes no coins", func() { RevealLeaf(cross(cur), id, 16, lie.leaves[16].Hex(), lie.path(16)) })

	greveal(cur, mallory, id, lie, 16)
	if PendingRequest(id) != "" {
		t.Fatal("an answered request must not stay pending")
	}
	testing.SetOriginSend(nil)
	testing.SetRealm(testing.NewUserRealm(bob))
	mustAbort(t, "no pending leaf request", func() { SlashSilent(cross(cur), id) })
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
