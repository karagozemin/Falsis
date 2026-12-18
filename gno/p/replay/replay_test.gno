package replay

import (
	"testing"

	"gno.land/p/YOURADDR/falsis/trace"
)

// bot walks straight to the fruit, x first: a deterministic input log.
func bot(seed uint64, ticks int) string {
	s := New(seed)
	moves := make([]byte, 0, ticks)
	for i := 0; i < ticks; i++ {
		m := byte('.')
		dx := (int(s.FX) - int(s.X) + Size) % Size
		dy := (int(s.FY) - int(s.Y) + Size) % Size
		switch {
		case dx != 0 && dx <= Size/2:
			m = 'R'
		case dx != 0:
			m = 'L'
		case dy != 0 && dy <= Size/2:
			m = 'D'
		case dy != 0:
			m = 'U'
		}
		moves = append(moves, m)
		s = Step(s, m)
	}
	return string(moves)
}

const (
	seed  = 0x5eed2470
	ticks = 1024
)

func TestRunIsDeterministic(t *testing.T) {
	moves := bot(seed, ticks)
	a, b := Run(seed, moves), Run(seed, moves)
	if a[ticks] != b[ticks] {
		t.Fatal("same seed and inputs must give the same final state")
	}
	if a[ticks].Score < 50 {
		t.Fatalf("the bot should collect plenty of fruit, got %d", a[ticks].Score)
	}
}

func TestStateRoundTrip(t *testing.T) {
	s := Run(seed, bot(seed, 300))[300]
	back, err := FromHex(s.Hex())
	if err != nil || back != s {
		t.Fatalf("round trip failed: %v", err)
	}
	if len(s.Bytes()) != StateLen {
		t.Fatalf("encoding is %d bytes, want %d", len(s.Bytes()), StateLen)
	}
	if _, err := FromHex("2000000000000000000000000000000000ff"); err == nil {
		t.Fatal("an off-board position must be refused")
	}
}

// A player forges a higher score at tick 700 and keeps playing from the lie,
// so the final score is inflated. A watcher replays the public input log,
// finds the first leaf that differs and proves the forgery with one tick.
func TestForgedHighScoreIsCaught(t *testing.T) {
	moves := bot(seed, ticks)
	honest := Run(seed, moves)

	forged := make([]State, len(honest))
	copy(forged, honest)
	const cheat = 700
	forged[cheat].Score += 50
	for i := cheat + 1; i <= ticks; i++ {
		forged[i] = Step(forged[i-1], moves[i-1])
	}
	if forged[ticks].Score != honest[ticks].Score+50 {
		t.Fatal("the forgery must carry to the final score")
	}
	leaves := Leaves(forged)
	root := trace.Root(leaves)

	// Watcher: first differing leaf.
	first := -1
	for i, s := range honest {
		if LeafHash(i, s) != leaves[i] {
			first = i
			break
		}
	}
	if first != cheat {
		t.Fatalf("watcher must find tick %d, found %d", cheat, first)
	}

	got, err := VerifyFraud(root, ticks, first, honest[first-1], trace.Proof(leaves, first-1),
		moves[first-1], leaves[first], trace.Proof(leaves, first))
	if err != nil {
		t.Fatalf("fraud proof must succeed: %v", err)
	}
	if got.Score != honest[cheat].Score {
		t.Fatalf("verifier must recompute the real score %d, got %d", honest[cheat].Score, got.Score)
	}
}

func TestHonestTickCannotBeChallenged(t *testing.T) {
	moves := bot(seed, ticks)
	states := Run(seed, moves)
	leaves := Leaves(states)
	root := trace.Root(leaves)
	_, err := VerifyFraud(root, ticks, 700, states[699], trace.Proof(leaves, 699), moves[699], leaves[700], trace.Proof(leaves, 700))
	if err == nil {
		t.Fatal("a correctly played tick must not count as fraud")
	}
}

func TestProofMustMatchTheCommitment(t *testing.T) {
	moves := bot(seed, ticks)
	states := Run(seed, moves)
	leaves := Leaves(states)
	root := trace.Root(leaves)

	// Wrong previous state.
	if _, err := VerifyFraud(root, ticks, 700, states[698], trace.Proof(leaves, 699), moves[699], leaves[700], trace.Proof(leaves, 700)); err == nil {
		t.Fatal("a previous state from another tick must be refused")
	}
	// A different move cannot turn an honest tick into "fraud": the realm
	// takes the move from the stored input log, and an invalid move is refused.
	if _, err := VerifyFraud(root, ticks, 700, states[699], trace.Proof(leaves, 699), 'X', leaves[700], trace.Proof(leaves, 700)); err == nil {
		t.Fatal("an invalid move must be refused")
	}
	// Life leaves and replay leaves never collide (different domains).
	if LeafHash(0, states[0]) == trace.PadLeaf() {
		t.Fatal("a replay leaf must differ from padding")
	}
}
