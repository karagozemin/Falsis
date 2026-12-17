package trace

import (
	"testing"

	"gno.land/p/YOURADDR/proofstep/life"
)

var rpentomino = life.Parse(30, 30, []string{".##", "##.", ".#."})

// build returns the boards and leaves of a trace. If cheatAt >= 0 the board
// at that generation gets one cell flipped and evolution continues from the
// lie, exactly what a dishonest proposer would publish.
func build(seed life.Board, gens, cheatAt int) ([]life.Board, []Hash) {
	boards := make([]life.Board, gens+1)
	leaves := make([]Hash, gens+1)
	b := seed
	for i := 0; i <= gens; i++ {
		if i > 0 {
			b = life.Step(b)
		}
		if i == cheatAt {
			b = b.Set(31, 31, !b.Get(31, 31))
		}
		boards[i] = b
		leaves[i] = LeafHash(i, b)
	}
	return boards, leaves
}

func TestDepth(t *testing.T) {
	cases := [][2]int{{1, 1}, {2, 2}, {3, 2}, {4, 3}, {1023, 10}, {1024, 11}, {4096, 13}}
	for _, c := range cases {
		if got := Depth(c[0]); got != c[1] {
			t.Fatalf("Depth(%d) = %d, want %d", c[0], got, c[1])
		}
	}
}

func TestEveryLeafVerifies(t *testing.T) {
	for _, gens := range []int{1, 2, 7, 100} {
		_, leaves := build(rpentomino, gens, -1)
		root := Root(leaves)
		for i := 0; i <= gens; i++ {
			if !VerifyLeaf(root, leaves[i], i, gens, Proof(leaves, i)) {
				t.Fatalf("gens %d: leaf %d does not verify", gens, i)
			}
		}
	}
}

func TestLeafBindsGeneration(t *testing.T) {
	boards, leaves := build(rpentomino, 20, -1)
	root := Root(leaves)
	// The board of generation 5, re-labelled as generation 6, must fail.
	if VerifyLeaf(root, LeafHash(6, boards[5]), 6, 20, Proof(leaves, 6)) {
		t.Fatal("a board must not verify under another generation index")
	}
	// The correct leaf of generation 5 at index 6 must fail.
	if VerifyLeaf(root, leaves[5], 6, 20, Proof(leaves, 6)) {
		t.Fatal("a leaf must not verify at another position")
	}
}

func TestPaddingIsNotAGeneration(t *testing.T) {
	_, leaves := build(rpentomino, 5, -1) // 6 leaves, padded to 8
	root := Root(leaves)
	if VerifyLeaf(root, PadLeaf(), 6, 5, Proof(append(leaves, PadLeaf()), 6)) {
		t.Fatal("index beyond the last generation must be rejected")
	}
}

func TestWrongPathLengthRejected(t *testing.T) {
	_, leaves := build(rpentomino, 10, -1)
	root := Root(leaves)
	p := Proof(leaves, 3)
	if VerifyLeaf(root, leaves[3], 3, 10, p[:len(p)-1]) {
		t.Fatal("short path must fail")
	}
	if VerifyLeaf(root, leaves[3], 3, 10, append(p, p[0])) {
		t.Fatal("long path must fail")
	}
}

func TestEndpoints(t *testing.T) {
	gens := 64
	boards, leaves := build(rpentomino, gens, -1)
	root := Root(leaves)
	seedP, finalP := Proof(leaves, 0), Proof(leaves, gens)
	if err := VerifyEndpoints(root, gens, boards[0], boards[gens], seedP, finalP); err != nil {
		t.Fatalf("honest endpoints: %v", err)
	}
	other := life.Parse(0, 0, []string{"###"})
	if VerifyEndpoints(root, gens, other, boards[gens], seedP, finalP) == nil {
		t.Fatal("a different seed must be rejected")
	}
	if VerifyEndpoints(root, gens, boards[0], other, seedP, finalP) == nil {
		t.Fatal("a different final board must be rejected")
	}
	if VerifyEndpoints(root, gens+1, boards[0], boards[gens], seedP, finalP) == nil {
		t.Fatal("a different generation count must be rejected")
	}
}

func TestHonestTraceCannotBeSlashed(t *testing.T) {
	gens := 40
	boards, leaves := build(rpentomino, gens, -1)
	root := Root(leaves)
	for g := 1; g <= gens; g++ {
		_, err := VerifyFraud(root, gens, g, boards[g-1], Proof(leaves, g-1), leaves[g], Proof(leaves, g))
		if err == nil {
			t.Fatalf("honest transition %d was reported as fraud", g)
		}
	}
}

func TestCheatIsCaughtAtTheExactGeneration(t *testing.T) {
	gens, cheat := 300, 217
	_, honest := build(rpentomino, gens, -1)
	boards, leaves := build(rpentomino, gens, cheat)
	root := Root(leaves)

	// A challenger recomputes the honest trace and finds the first leaf that
	// differs. It holds the honest board before it, which equals the
	// proposer's board there (same leaf hash).
	first := -1
	for i := range leaves {
		if leaves[i] != honest[i] {
			first = i
			break
		}
	}
	if first != cheat {
		t.Fatalf("first divergence %d, want %d", first, cheat)
	}
	computed, err := VerifyFraud(root, gens, first, boards[first-1], Proof(leaves, first-1), leaves[first], Proof(leaves, first))
	if err != nil {
		t.Fatalf("fraud not proven: %v", err)
	}
	if !computed.Equal(life.Step(boards[first-1])) {
		t.Fatal("verifier must return the board it computed")
	}
	if computed.Diff(boards[first]).Population() != 1 {
		t.Fatal("computed and claimed boards must differ by the one flipped cell")
	}
	// Every later transition is internally consistent with the lie, so
	// only the first bad generation is provable.
	for g := first + 1; g <= gens; g++ {
		if _, err := VerifyFraud(root, gens, g, boards[g-1], Proof(leaves, g-1), leaves[g], Proof(leaves, g)); err == nil {
			t.Fatalf("transition %d after the lie should be consistent", g)
		}
	}
}

func TestGarbageLeafIsProvableFraud(t *testing.T) {
	gens := 16
	boards, leaves := build(rpentomino, gens, -1)
	leaves[9] = Hash(sha256Bytes("not a board"))
	root := Root(leaves)
	if _, err := VerifyFraud(root, gens, 9, boards[8], Proof(leaves, 8), leaves[9], Proof(leaves, 9)); err != nil {
		t.Fatalf("a leaf that is not any board must be provable: %v", err)
	}
}

func TestForgedPreviousBoardRejected(t *testing.T) {
	gens := 16
	boards, leaves := build(rpentomino, gens, -1)
	root := Root(leaves)
	forged := boards[4].Set(0, 0, true)
	if _, err := VerifyFraud(root, gens, 5, forged, Proof(leaves, 4), leaves[5], Proof(leaves, 5)); err == nil {
		t.Fatal("a previous board that is not in the trace must be rejected")
	}
}

func TestPathEncodingRoundTrip(t *testing.T) {
	_, leaves := build(rpentomino, 100, -1)
	p := Proof(leaves, 37)
	s := EncodePath(p)
	q, err := ParsePath(s, Depth(100))
	if err != nil {
		t.Fatal(err)
	}
	for i := range p {
		if p[i] != q[i] {
			t.Fatal("path round trip mismatch")
		}
	}
	if _, err := ParsePath(s[:len(s)-64], Depth(100)); err == nil {
		t.Fatal("wrong path length must fail to parse")
	}
}

func TestMaxGenerations(t *testing.T) {
	if !ValidGens(MaxGenerations) || ValidGens(MaxGenerations+1) || ValidGens(0) {
		t.Fatal("generation bounds")
	}
}

func sha256Bytes(s string) [32]byte {
	return LeafHash(999999, life.Parse(0, 0, []string{s}))
}
