package life

import "testing"

// naiveStep is an independent, cell-by-cell reference implementation.
func naiveStep(b Board) Board {
	var n Board
	for r := 0; r < Size; r++ {
		for c := 0; c < Size; c++ {
			cnt := 0
			for dr := -1; dr <= 1; dr++ {
				for dc := -1; dc <= 1; dc++ {
					if (dr != 0 || dc != 0) && b.Get(r+dr, c+dc) {
						cnt++
					}
				}
			}
			alive := b.Get(r, c)
			if cnt == 3 || (alive && cnt == 2) {
				n = n.Set(r, c, true)
			}
		}
	}
	return n
}

type xorshift struct{ s uint64 }

func (x *xorshift) next() uint64 {
	x.s ^= x.s << 13
	x.s ^= x.s >> 7
	x.s ^= x.s << 17
	return x.s
}

func randomBoard(seed uint64) Board {
	x := &xorshift{seed*2654435761 + 1}
	var b Board
	for r := 0; r < Size; r++ {
		// ~37% density: AND of two random words would be 25%, OR-ing a third 25%.
		b[r] = (x.next() & x.next()) | (x.next() & x.next() & x.next())
	}
	return b
}

func TestStepMatchesNaiveReference(t *testing.T) {
	for seed := uint64(1); seed <= 6; seed++ {
		b := randomBoard(seed)
		for g := 0; g < 60; g++ {
			want := naiveStep(b)
			got := Step(b)
			if !got.Equal(want) {
				t.Fatalf("seed %d gen %d: bitboard step disagrees with reference", seed, g)
			}
			b = got
		}
	}
}

func TestBlockIsStill(t *testing.T) {
	b := Parse(10, 10, []string{"##", "##"})
	if !Step(b).Equal(b) {
		t.Fatal("block must be a still life")
	}
}

func TestBlinkerHasPeriodTwo(t *testing.T) {
	b := Parse(20, 20, []string{"###"})
	s1 := Step(b)
	if s1.Equal(b) {
		t.Fatal("blinker must change after one step")
	}
	want := Parse(19, 21, []string{"#", "#", "#"})
	if !s1.Equal(want) {
		t.Fatal("blinker must turn vertical")
	}
	if !Step(s1).Equal(b) {
		t.Fatal("blinker must return after two steps")
	}
}

func TestGliderTravelsAndWraps(t *testing.T) {
	g := Parse(5, 5, []string{".#.", "..#", "###"})
	// After 4 generations a glider moves one cell down and one right.
	if !StepN(g, 4).Equal(Parse(6, 6, []string{".#.", "..#", "###"})) {
		t.Fatal("glider must move (+1,+1) every 4 generations")
	}
	// On a 64x64 torus it comes home after 64*4 = 256 generations.
	if !StepN(g, 256).Equal(g) {
		t.Fatal("glider must wrap around the torus back to its start")
	}
	if StepN(g, 256).Population() != 5 {
		t.Fatal("glider must keep 5 cells")
	}
}

func TestBlinkerAcrossTheEdge(t *testing.T) {
	// Horizontal blinker centred on column 0: columns 63, 0, 1.
	b := FromCells(30, 0, [][2]int{{0, -1}, {0, 0}, {0, 1}})
	want := FromCells(30, 0, [][2]int{{-1, 0}, {0, 0}, {1, 0}})
	if !Step(b).Equal(want) {
		t.Fatal("blinker across the left/right edge must oscillate")
	}
	// Vertical blinker centred on row 0: rows 63, 0, 1.
	v := FromCells(0, 40, [][2]int{{-1, 0}, {0, 0}, {1, 0}})
	if !StepN(v, 2).Equal(v) {
		t.Fatal("blinker across the top/bottom edge must oscillate")
	}
}

func TestExtinction(t *testing.T) {
	var empty Board
	if !Step(empty).Equal(empty) {
		t.Fatal("empty board must stay empty")
	}
	lonely := Parse(1, 1, []string{"#"})
	if !Step(lonely).Equal(empty) {
		t.Fatal("a lone cell must die")
	}
	pair := Parse(1, 1, []string{"##"})
	if !Step(pair).Equal(empty) {
		t.Fatal("a pair must die")
	}
}

func TestOvercrowding(t *testing.T) {
	// The centre of a filled 3x3 square has 8 neighbours and must die.
	b := Parse(10, 10, []string{"###", "###", "###"})
	if Step(b).Get(11, 11) {
		t.Fatal("a cell with 8 neighbours must die")
	}
	// Full board: every cell has 8 neighbours, so everything dies.
	var full Board
	for r := 0; r < Size; r++ {
		full[r] = ^uint64(0)
	}
	var empty Board
	if !Step(full).Equal(empty) {
		t.Fatal("full board must die of overcrowding")
	}
}

func TestSerializationRoundTrip(t *testing.T) {
	b := randomBoard(42)
	p := b.Bytes()
	if len(p) != ByteLen {
		t.Fatalf("bytes length %d", len(p))
	}
	b2, err := FromBytes(p)
	if err != nil || !b2.Equal(b) {
		t.Fatal("bytes round trip failed")
	}
	h := b.Hex()
	if len(h) != HexLen {
		t.Fatalf("hex length %d", len(h))
	}
	b3, err := FromHex(h)
	if err != nil || !b3.Equal(b) {
		t.Fatal("hex round trip failed")
	}
}

func TestCanonicalLayout(t *testing.T) {
	// Cell (0, 0) is the lowest bit of row 0, the last byte of row 0.
	b := FromCells(0, 0, [][2]int{{0, 0}})
	p := b.Bytes()
	if p[7] != 1 || p[0] != 0 {
		t.Fatal("cell (0,0) must be the least significant bit of row 0")
	}
	// Cell (1, 63) is the highest bit of row 1, the first byte of row 1.
	b = FromCells(0, 0, [][2]int{{1, 63}})
	p = b.Bytes()
	if p[8] != 0x80 {
		t.Fatal("cell (1,63) must be the most significant bit of row 1")
	}
}

func TestBadInputs(t *testing.T) {
	if _, err := FromHex("abcd"); err == nil {
		t.Fatal("short hex must fail")
	}
	bad := make([]byte, HexLen)
	for i := range bad {
		bad[i] = '0'
	}
	bad[17] = 'x'
	if _, err := FromHex(string(bad)); err == nil {
		t.Fatal("non-hex character must fail")
	}
	if _, err := FromBytes(make([]byte, 10)); err == nil {
		t.Fatal("short bytes must fail")
	}
}

func TestPopulation(t *testing.T) {
	b := Parse(0, 60, []string{"#######"}) // wraps past column 63
	if b.Population() != 7 {
		t.Fatalf("population %d, want 7", b.Population())
	}
	var full Board
	for r := 0; r < Size; r++ {
		full[r] = ^uint64(0)
	}
	if full.Population() != Size*Size {
		t.Fatal("full board population")
	}
}

func TestBase64(t *testing.T) {
	cases := [][2]string{{"", ""}, {"f", "Zg=="}, {"fo", "Zm8="}, {"foo", "Zm9v"}, {"foobar", "Zm9vYmFy"}}
	for _, c := range cases {
		if got := EncodeBase64([]byte(c[0])); got != c[1] {
			t.Fatalf("base64(%q) = %q, want %q", c[0], got, c[1])
		}
	}
}

func TestDiffSVGMarksDisagreement(t *testing.T) {
	a := Parse(0, 0, []string{"#"})
	b := Parse(0, 1, []string{"#"})
	s := DiffSVG(a, b, 256)
	if len(s) == 0 {
		t.Fatal("empty svg")
	}
	if !contains(s, ColorBad) || !contains(s, ColorGood) {
		t.Fatal("diff must use both mismatch colours")
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
