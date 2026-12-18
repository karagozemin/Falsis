// Command falsis is the off-chain half of Falsis — Life Arena.
//
// It uses byte-identical copies of the on-chain packages (internal/life and
// internal/trace are generated from gno/p/* by scripts/sync_cli.sh), so the
// trace it computes is exactly what the realm would compute.
//
//	falsis propose -seed rpentomino -gens 1024 [-cheat 617] -out trace.json
//	falsis watch   -trace trace.json -claim 1
//	falsis seed    acorn
//	falsis bench   -seed rpentomino -gens 64
//	falsis reveal  -trace trace.json -claim 1 -pkg .../arena/v2
//	falsis bisect  -claim 1 -pkg .../arena/v2
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"

	"falsis/internal/life"
	"falsis/internal/trace"
)

// TraceFile is what a proposer publishes. Watchers only need Seed, Gens and
// Leaves; Boards are optional and only used to draw a visual diff.
type TraceFile struct {
	Protocol string   `json:"protocol"`
	Gens     int      `json:"gens"`
	Seed     string   `json:"seed"`
	Root     string   `json:"root"`
	Leaves   []string `json:"leaves"`
	Boards   []string `json:"boards,omitempty"`
}

type netFlags struct {
	net, pkg, key, chain, remote, fee, maxDeposit string
	gas                                           int64
}

func addNet(fs *flag.FlagSet) *netFlags {
	n := &netFlags{}
	fs.StringVar(&n.net, "net", "testnet", "network: testnet (onyx-1) or mainnet (gnoland-1)")
	fs.StringVar(&n.pkg, "pkg", "gno.land/r/YOURADDR/falsis/arena", "realm path")
	fs.StringVar(&n.key, "key", "KEYNAME", "gnokey key name")
	fs.StringVar(&n.chain, "chainid", "", "override the chain id chosen by -net")
	fs.StringVar(&n.remote, "remote", "", "override the RPC chosen by -net")
	fs.Int64Var(&n.gas, "gas", 50000000, "gas wanted")
	fs.StringVar(&n.fee, "fee", "100000ugnot", "gas fee (>= 1ugnot per 1000 gas)")
	fs.StringVar(&n.maxDeposit, "max-deposit", "", "cap on the storage deposit, e.g. 2000000ugnot (added to the command when set)")
	return n
}

// resolve fills chain id and RPC from -net and validates the inputs that end
// up in a command the user will sign.
func (n *netFlags) resolve() {
	switch n.net {
	case "testnet":
		if n.chain == "" {
			n.chain = "onyx-1"
		}
		if n.remote == "" {
			n.remote = "https://rpc.onyx.testnets.gno.land:443"
		}
	case "mainnet":
		if n.chain == "" {
			n.chain = "gnoland-1"
		}
		if n.remote == "" {
			n.remote = "https://rpc.gno.land:443"
		}
	default:
		check(fmt.Errorf("-net must be testnet or mainnet"))
	}
	if !safeArg.MatchString(n.pkg) || !strings.HasPrefix(n.pkg, "gno.land/r/") {
		check(fmt.Errorf("-pkg %q is not a realm path", n.pkg))
	}
	if strings.Contains(n.pkg, "YOURADDR") {
		fmt.Fprintln(os.Stderr, "# warning: -pkg still contains YOURADDR; pass your deployed realm path")
	}
	for name, v := range map[string]string{"key": n.key, "chainid": n.chain, "remote": n.remote, "fee": n.fee, "max-deposit": n.maxDeposit} {
		if v != "" && !safeArg.MatchString(v) {
			check(fmt.Errorf("-%s %q contains characters that are unsafe in a shell command", name, v))
		}
	}
}

// safeArg is the character set allowed in values pasted into a shell command.
var safeArg = regexp.MustCompile(`^[A-Za-z0-9._:/@+-]+$`)

func (n *netFlags) call(fn string, send string, args ...string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "# network: %s (%s)\n", n.net, n.chain)
	fmt.Fprintf(&b, "gnokey maketx call \\\n  -pkgpath %s -func %s \\\n", n.pkg, fn)
	for _, a := range args {
		// Every argument is hex, a number or a validated URI: no quotes inside.
		fmt.Fprintf(&b, "  -args '%s' \\\n", a)
	}
	if send != "" {
		fmt.Fprintf(&b, "  -send %s \\\n", send)
	}
	if n.maxDeposit != "" {
		fmt.Fprintf(&b, "  -max-deposit %s \\\n", n.maxDeposit)
	}
	fmt.Fprintf(&b, "  -gas-fee %s -gas-wanted %d -broadcast \\\n  -chainid %s -remote %s \\\n  %s\n", n.fee, n.gas, n.chain, n.remote, n.key)
	return b.String()
}

func main() {
	if len(os.Args) < 2 {
		usage()
	}
	switch os.Args[1] {
	case "propose":
		propose(os.Args[2:])
	case "watch":
		watch(os.Args[2:])
	case "seed":
		if len(os.Args) < 3 {
			usage()
		}
		b, err := parseSeed(os.Args[2])
		check(err)
		fmt.Println(b.Hex())
	case "bench":
		bench(os.Args[2:])
	case "reveal":
		reveal(os.Args[2:])
	case "bisect":
		bisect(os.Args[2:])
	default:
		usage()
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, `usage:
  falsis propose -seed <pattern|hex> -gens N -uri <public URL> [-cheat G] [-window W] [-bond ugnot] -out trace.json
  falsis watch   -trace trace.json [-claim ID] [-offline]
  falsis seed    <pattern>          (rpentomino, acorn, diehard, glider, gosper, random:<n>)
  falsis bench   -seed <pattern> -gens N
  falsis reveal  -trace trace.json -claim ID [-gen G]   (arena/v2: answer a data request)
  falsis bisect  -claim ID                               (arena/v2: find the lie without the trace)
network flags (propose/watch/bench/reveal/bisect): -net testnet|mainnet (default testnet) -pkg -key -gas -fee -max-deposit
exit codes: 0 ok / nothing to challenge, 1 error (refused, mismatch, RPC failure), 2 usage, 3 fraud found (Challenge printed)`)
	os.Exit(2)
}

func check(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

// build computes a trace; cheatAt >= 1 flips one cell at that generation and
// keeps evolving from the lie (what a dishonest proposer would publish).
func build(seed life.Board, gens, cheatAt int) ([]life.Board, []trace.Hash) {
	boards := make([]life.Board, gens+1)
	leaves := make([]trace.Hash, gens+1)
	b := seed
	for i := 0; i <= gens; i++ {
		if i > 0 {
			b = life.Step(b)
		}
		if cheatAt > 0 && i == cheatAt {
			// Flip the live cell closest to the centre's neighbourhood, or the
			// centre itself if the board is empty: a minimal, plausible lie.
			r, c := pickCell(b)
			b = b.Set(r, c, !b.Get(r, c))
		}
		boards[i] = b
		leaves[i] = trace.LeafHash(i, b)
	}
	return boards, leaves
}

func pickCell(b life.Board) (int, int) {
	for d := 0; d < life.Size/2; d++ {
		for r := 32 - d; r <= 32+d; r++ {
			for c := 32 - d; c <= 32+d; c++ {
				if b.Get(r, c) {
					return r, c
				}
			}
		}
	}
	return 32, 32
}

func propose(args []string) {
	fs := flag.NewFlagSet("propose", flag.ExitOnError)
	seedArg := fs.String("seed", "rpentomino", "seed pattern or 1024-char hex board")
	gens := fs.Int("gens", 1024, "generations")
	cheat := fs.Int("cheat", 0, "if > 0, lie at this generation (demo)")
	window := fs.Int64("window", 100, "challenge window in blocks")
	bond := fs.Int64("bond", 1_000_000, "bond in ugnot")
	uri := fs.String("uri", "", "REQUIRED: public URL where the trace file will be published (https/http/ipfs)")
	out := fs.String("out", "trace.json", "output trace file")
	noBoards := fs.Bool("no-boards", false, "publish leaf hashes only")
	n := addNet(fs)
	check(fs.Parse(args))
	n.resolve()

	if !trace.ValidGens(*gens) {
		check(fmt.Errorf("gens must be 1..%d", trace.MaxGenerations))
	}
	if !validURI(*uri) {
		check(fmt.Errorf("-uri is required: the public https/http/ipfs URL where you will publish %s "+
			"(watchers need it; without it nobody can challenge, which is the protocol's data-availability assumption)", *out))
	}
	if *cheat < 0 || *cheat > *gens {
		check(fmt.Errorf("cheat must be 1..gens"))
	}
	seed, err := parseSeed(*seedArg)
	check(err)
	boards, leaves := build(seed, *gens, *cheat)
	root := trace.Root(leaves)

	tf := TraceFile{Protocol: trace.Domain, Gens: *gens, Seed: seed.Hex(), Root: root.Hex()}
	for i := range leaves {
		tf.Leaves = append(tf.Leaves, leaves[i].Hex())
		if !*noBoards {
			tf.Boards = append(tf.Boards, boards[i].Hex())
		}
	}
	data, err := json.MarshalIndent(tf, "", " ")
	check(err)
	check(os.WriteFile(*out, data, 0o644))

	final := boards[*gens]
	fmt.Printf("# trace: %d generations, seed %d cells -> final %d cells\n", *gens, seed.Population(), final.Population())
	fmt.Printf("# root:  %s\n", root.Hex())
	if *cheat > 0 {
		fmt.Printf("# WARNING: this trace LIES at generation %d (demo mode)\n", *cheat)
	}
	fmt.Printf("# wrote %s — publish it at %s, then run:\n\n", *out, *uri)
	fmt.Print(n.call("OpenClaim", strconv.FormatInt(*bond, 10)+"ugnot",
		seed.Hex(), final.Hex(), strconv.Itoa(*gens), root.Hex(),
		trace.EncodePath(trace.Proof(leaves, 0)), trace.EncodePath(trace.Proof(leaves, *gens)),
		strconv.FormatInt(*window, 10), *uri))
}

func watch(args []string) {
	fs := flag.NewFlagSet("watch", flag.ExitOnError)
	path := fs.String("trace", "trace.json", "published trace file")
	claim := fs.Int("claim", 1, "claim id on-chain")
	offline := fs.Bool("offline", false, "skip checking the trace against the on-chain claim")
	n := addNet(fs)
	check(fs.Parse(args))
	n.resolve()

	data, err := os.ReadFile(*path)
	check(err)
	var tf TraceFile
	check(json.Unmarshal(data, &tf))
	if tf.Protocol != trace.Domain {
		check(fmt.Errorf("unknown protocol %q", tf.Protocol))
	}
	if !trace.ValidGens(tf.Gens) || len(tf.Leaves) != tf.Gens+1 {
		check(fmt.Errorf("trace must have gens+1 leaves"))
	}
	leaves := make([]trace.Hash, len(tf.Leaves))
	for i, s := range tf.Leaves {
		leaves[i], err = trace.ParseHash(s)
		check(err)
	}
	if r := trace.Root(leaves); r.Hex() != tf.Root {
		check(fmt.Errorf("published leaves do not hash to the published root"))
	}
	seed, err := life.FromHex(tf.Seed)
	check(err)

	if !*offline {
		verifyOnChain(n, *claim, tf)
	}

	// Recompute honestly and find the first leaf that differs.
	b := seed
	for i := 0; i <= tf.Gens; i++ {
		var prev life.Board
		if i > 0 {
			prev = b
			b = life.Step(b)
		}
		if trace.LeafHash(i, b) == leaves[i] {
			continue
		}
		if i == 0 {
			fmt.Println("# generation 0 differs from the seed: the realm would have refused this claim")
			return
		}
		claimedArg := leaves[i].Hex()
		if len(tf.Boards) == len(leaves) {
			if cb, err := life.FromHex(tf.Boards[i]); err == nil && trace.LeafHash(i, cb) == leaves[i] {
				claimedArg = cb.Hex() // full board: the realm will draw the diff
				fmt.Printf("# %d cell(s) differ from the honest generation %d\n", cb.Diff(b).Population(), i)
			}
		}
		fmt.Printf("# FRAUD at generation %d (transition %d -> %d is wrong). Submit:\n\n", i, i-1, i)
		fmt.Print(n.call("Challenge", "",
			strconv.Itoa(*claim), strconv.Itoa(i),
			prev.Hex(), trace.EncodePath(trace.Proof(leaves, i-1)),
			claimedArg, trace.EncodePath(trace.Proof(leaves, i))))
		os.Exit(3)
	}
	fmt.Printf("# all %d generations check out. Nothing to challenge.\n", tf.Gens)
}

// verifyOnChain checks that the trace file belongs to the claim (same
// generations, root and seed) and that the claim can still be challenged.
// It fails closed: if the chain cannot be read, nothing is printed to sign.
// Only an explicit -offline skips it.
func verifyOnChain(n *netFlags, id int, tf TraceFile) {
	expr := fmt.Sprintf("%s.ClaimInfo(%d)", n.pkg, id)
	out, err := exec.Command("gnokey", "query", "vm/qeval", "-remote", n.remote, "-data", expr).CombinedOutput()
	if err != nil {
		check(fmt.Errorf("could not read claim #%d on-chain (%v): %s\n"+
			"refusing to build a challenge for an unverified claim; pass -offline to skip this check on purpose",
			id, err, strings.TrimSpace(string(out))))
	}
	m := claimInfoRe.FindStringSubmatch(string(out))
	if m == nil {
		check(fmt.Errorf("unexpected ClaimInfo answer for claim #%d: %s", id, strings.TrimSpace(string(out))))
	}
	gens, _ := strconv.Atoi(m[1])
	deadline, _ := strconv.ParseInt(m[5], 10, 64)
	height, _ := strconv.ParseInt(m[6], 10, 64)
	switch {
	case gens != tf.Gens:
		check(fmt.Errorf("claim #%d has %d generations, trace file has %d", id, gens, tf.Gens))
	case m[2] != tf.Root:
		check(fmt.Errorf("claim #%d root %s does not match the trace file root %s", id, m[2], tf.Root))
	case m[3] != tf.Seed:
		check(fmt.Errorf("claim #%d seed does not match the trace file seed", id))
	}
	fmt.Printf("# trace matches claim #%d on-chain (status %s, block %d, deadline %d)\n", id, m[4], height, deadline)
	if m[4] != "open" {
		check(fmt.Errorf("claim #%d is %s; it can no longer be challenged", id, m[4]))
	}
	if height > deadline {
		check(fmt.Errorf("claim #%d challenge window closed at block %d (chain is at %d)", id, deadline, height))
	}
	if deadline-height < 5 {
		fmt.Printf("# hurry: only %d block(s) left in the window\n", deadline-height)
	}
}

var claimInfoRe = regexp.MustCompile(`gens:(\d+);root:([0-9a-f]{64});seed:([0-9a-f]+);status:(\w+);deadline:(\d+);height:(\d+)`)

func validURI(s string) bool {
	if len(s) == 0 || len(s) > 200 {
		return false
	}
	if !(strings.HasPrefix(s, "https://") || strings.HasPrefix(s, "http://") || strings.HasPrefix(s, "ipfs://")) {
		return false
	}
	if strings.Contains(s, "example.com") || strings.Contains(s, "example.org") {
		return false
	}
	for _, ch := range s {
		ok := (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || strings.ContainsRune(":/._~-%?&=#+", ch)
		if !ok {
			return false
		}
	}
	return true
}

func bench(args []string) {
	fs := flag.NewFlagSet("bench", flag.ExitOnError)
	seedArg := fs.String("seed", "rpentomino", "seed")
	gens := fs.Int("gens", 64, "generations to run on-chain")
	n := addNet(fs)
	check(fs.Parse(args))
	n.resolve()
	seed, err := parseSeed(*seedArg)
	check(err)
	fmt.Printf("# expected return value: %d\n\n", life.StepN(seed, *gens).Population())
	fmt.Print(n.call("Bench", "", seed.Hex(), strconv.Itoa(*gens)))
}

// parseSeed accepts a named pattern, random:<n>, or a 1024-char hex board.
func parseSeed(s string) (life.Board, error) {
	if len(s) == life.HexLen {
		return life.FromHex(s)
	}
	if strings.HasPrefix(s, "random:") {
		n, err := strconv.ParseUint(s[len("random:"):], 10, 64)
		if err != nil {
			return life.Board{}, err
		}
		x := n*2654435761 + 88172645463325252
		next := func() uint64 { x ^= x << 13; x ^= x >> 7; x ^= x << 17; return x }
		var b life.Board
		for r := 16; r < 48; r++ { // a 32x32 random soup in the middle
			b[r] = (next() & next()) & 0x0000ffffffff0000
		}
		return b, nil
	}
	switch s {
	case "rpentomino":
		return life.Parse(31, 31, []string{".##", "##.", ".#."}), nil
	case "acorn":
		return life.Parse(31, 28, []string{".#.....", "...#...", "##..###"}), nil
	case "diehard":
		return life.Parse(31, 28, []string{"......#.", "##......", ".#...###"}), nil
	case "glider":
		return life.Parse(1, 1, []string{".#.", "..#", "###"}), nil
	case "gosper":
		return life.Parse(10, 12, []string{
			"........................#...........",
			"......................#.#...........",
			"............##......##............##",
			"...........#...#....##............##",
			"##........#.....#...##..............",
			"##........#...#.##....#.#...........",
			"..........#.....#.......#...........",
			"...........#...#....................",
			"............##......................",
		}), nil
	}
	return life.Board{}, fmt.Errorf("unknown seed %q", s)
}
