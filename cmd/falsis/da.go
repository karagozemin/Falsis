package main

// Data availability (realm .../falsis/arena/v2). A proposer that withholds its trace can
// still be caught: a watcher asks for one leaf at a time with RequestLeaf,
// the proposer must answer with RevealLeaf (leaf + Merkle path) before the
// request is due, or anyone can slash it with SlashSilent. Every answer is
// checked against the committed root, so a binary search over revealed
// leaves ends at the first wrong generation with both Merkle paths already
// on-chain, and the ordinary one-step Challenge finishes the job.
//
//	falsis reveal -trace trace.json -claim 3 -pkg .../arena/v2   (proposer)
//	falsis bisect -claim 3 -pkg .../arena/v2                     (watcher, no trace needed)

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"falsis/internal/life"
	"falsis/internal/trace"
)

// requestBond must match RequestBond in arena/v2.
const requestBond = "100000ugnot"

var qevalStr = regexp.MustCompile(`\("((?:[^"\\]|\\.)*)" string\)`)

// qeval evaluates a read-only realm function and returns its string result.
func qeval(n *netFlags, expr string) (string, error) {
	out, err := exec.Command("gnokey", "query", "vm/qeval", "-remote", n.remote, "-data", n.pkg+"."+expr).CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("%s: %v: %s", expr, err, strings.TrimSpace(string(out)))
	}
	m := qevalStr.FindStringSubmatch(string(out))
	if m == nil {
		return "", fmt.Errorf("%s: unexpected answer: %s", expr, strings.TrimSpace(string(out)))
	}
	s, err := strconv.Unquote(`"` + m[1] + `"`)
	if err != nil {
		return m[1], nil
	}
	return s, nil
}

type pending struct {
	gen int
	due int64
}

var pendingRe = regexp.MustCompile(`^gen:(\d+);requester:(g1[0-9a-z]+);due:(\d+)$`)

func readPending(n *netFlags, id int) (*pending, error) {
	s, err := qeval(n, fmt.Sprintf("PendingRequest(%d)", id))
	if err != nil || s == "" {
		return nil, err
	}
	m := pendingRe.FindStringSubmatch(s)
	if m == nil {
		return nil, fmt.Errorf("unexpected PendingRequest answer %q", s)
	}
	g, _ := strconv.Atoi(m[1])
	d, _ := strconv.ParseInt(m[3], 10, 64)
	return &pending{gen: g, due: d}, nil
}

type claimHead struct {
	gens             int
	root, seed, stat string
	deadline, height int64
}

func readClaim(n *netFlags, id int) claimHead {
	s, err := qeval(n, fmt.Sprintf("ClaimInfo(%d)", id))
	check(err)
	m := claimInfoRe.FindStringSubmatch(s)
	if m == nil {
		check(fmt.Errorf("unexpected ClaimInfo answer for claim #%d: %s", id, s))
	}
	var c claimHead
	c.gens, _ = strconv.Atoi(m[1])
	c.root, c.seed, c.stat = m[2], m[3], m[4]
	c.deadline, _ = strconv.ParseInt(m[5], 10, 64)
	c.height, _ = strconv.ParseInt(m[6], 10, 64)
	return c
}

// reveal prints the RevealLeaf command that answers a data request.
func reveal(args []string) {
	fs := flag.NewFlagSet("reveal", flag.ExitOnError)
	path := fs.String("trace", "trace.json", "your trace file")
	claim := fs.Int("claim", 1, "claim id on-chain")
	gen := fs.Int("gen", -1, "generation to reveal (default: read the pending request on-chain)")
	n := addNet(fs)
	check(fs.Parse(args))
	n.resolve()

	data, err := os.ReadFile(*path)
	check(err)
	var tf TraceFile
	check(json.Unmarshal(data, &tf))
	leaves := make([]trace.Hash, len(tf.Leaves))
	for i, s := range tf.Leaves {
		leaves[i], err = trace.ParseHash(s)
		check(err)
	}
	if len(leaves) != tf.Gens+1 || trace.Root(leaves).Hex() != tf.Root {
		check(fmt.Errorf("trace file is inconsistent: leaves do not hash to its root"))
	}

	g := *gen
	if g < 0 {
		c := readClaim(n, *claim)
		if c.root != tf.Root {
			check(fmt.Errorf("claim #%d root %s is not this trace's root %s", *claim, c.root, tf.Root))
		}
		p, err := readPending(n, *claim)
		check(err)
		if p == nil {
			fmt.Printf("# claim #%d has no pending data request. Nothing to answer.\n", *claim)
			return
		}
		if c.height > p.due {
			check(fmt.Errorf("the request for generation %d was due at block %d (chain is at %d); it can no longer be answered", p.gen, p.due, c.height))
		}
		fmt.Printf("# generation %d was requested; answer before block %d (%d blocks left)\n", p.gen, p.due, p.due-c.height)
		g = p.gen
	}
	if g < 0 || g > tf.Gens {
		check(fmt.Errorf("generation %d is out of range", g))
	}
	fmt.Print(n.call("RevealLeaf", "", strconv.Itoa(*claim), strconv.Itoa(g),
		leaves[g].Hex(), trace.EncodePath(trace.Proof(leaves, g))))
}

// bisect is the watcher's side when the trace is withheld. It recomputes the
// honest leaves from the on-chain seed, compares them with every leaf the
// proposer has revealed, and prints the single next action: RequestLeaf for
// the midpoint, SlashSilent for an unanswered request, or the final
// Challenge once two adjacent generations are revealed. Run it again after
// each step.
func bisect(args []string) {
	fs := flag.NewFlagSet("bisect", flag.ExitOnError)
	claim := fs.Int("claim", 1, "claim id on-chain")
	n := addNet(fs)
	check(fs.Parse(args))
	n.resolve()
	if !strings.HasSuffix(n.pkg, "/arena/v2") && !strings.HasSuffix(n.pkg, "arena2") && !strings.HasSuffix(n.pkg, "arena3") {
		fmt.Fprintln(os.Stderr, "# warning: bisect needs a realm with the data-availability calls (.../falsis/arena/v2)")
	}

	c := readClaim(n, *claim)
	fmt.Printf("# claim #%d: %s, %d generations, block %d, window until %d\n", *claim, c.stat, c.gens, c.height, c.deadline)
	if c.stat != "open" {
		check(fmt.Errorf("claim #%d is %s; nothing to do", *claim, c.stat))
	}
	seed, err := life.FromHex(c.seed)
	check(err)

	// Honest boards and leaves, from the seed the realm stored.
	boards := make([]life.Board, c.gens+1)
	honest := make([]trace.Hash, c.gens+1)
	boards[0] = seed
	for i := 0; i <= c.gens; i++ {
		if i > 0 {
			boards[i] = life.Step(boards[i-1])
		}
		honest[i] = trace.LeafHash(i, boards[i])
	}

	list, err := qeval(n, fmt.Sprintf("RevealedGens(%d)", *claim))
	check(err)
	type rev struct{ leaf, path string }
	revealed := map[int]rev{}
	var gens []int
	for _, f := range strings.Split(list, ",") {
		if f == "" {
			continue
		}
		g, err := strconv.Atoi(f)
		check(err)
		s, err := qeval(n, fmt.Sprintf("RevealedLeaf(%d, %d)", *claim, g))
		check(err)
		parts := strings.SplitN(s, ";", 2)
		if len(parts) != 2 {
			check(fmt.Errorf("unexpected RevealedLeaf answer %q", s))
		}
		revealed[g] = rev{strings.TrimPrefix(parts[0], "leaf:"), strings.TrimPrefix(parts[1], "path:")}
		gens = append(gens, g)
	}
	sort.Ints(gens)

	// lo: last revealed generation that matches; hi: first revealed one after
	// it that does not. Generation 0 always matches (the realm checks the
	// seed); the final generation was revealed at opening.
	lo, hi := -1, -1
	for _, g := range gens {
		ok := revealed[g].leaf == honest[g].Hex()
		if ok && hi < 0 {
			lo = g
		}
		if !ok && hi < 0 && g > lo {
			hi = g
		}
	}
	if hi < 0 {
		fmt.Printf("# every revealed leaf (%d) matches the honest computation, including the final board. Nothing to challenge.\n", len(gens))
		return
	}
	fmt.Printf("# revealed %v; generation %d matches, generation %d does not\n", gens, lo, hi)

	if hi == lo+1 {
		fmt.Printf("# FRAUD at generation %d (transition %d -> %d is wrong). Both paths are on-chain. Submit:\n\n", hi, lo, hi)
		fmt.Print(n.call("Challenge", "", strconv.Itoa(*claim), strconv.Itoa(hi),
			boards[lo].Hex(), revealed[lo].path, revealed[hi].leaf, revealed[hi].path))
		os.Exit(3)
	}

	p, err := readPending(n, *claim)
	check(err)
	if p != nil {
		if c.height > p.due {
			fmt.Printf("# generation %d was due at block %d and was not revealed. The proposer withheld data. Submit:\n\n", p.gen, p.due)
			fmt.Print(n.call("SlashSilent", "", strconv.Itoa(*claim)))
			os.Exit(3)
		}
		fmt.Printf("# waiting: generation %d is requested, due at block %d (%d blocks left). Run bisect again after it is answered or due.\n", p.gen, p.due, p.due-c.height)
		return
	}
	if c.height > c.deadline {
		check(fmt.Errorf("the challenge window closed at block %d", c.deadline))
	}
	mid := (lo + hi) / 2
	steps := 0
	for w := hi - lo; w > 1; w = (w + 1) / 2 {
		steps++
	}
	fmt.Printf("# ask for generation %d (about %d more request(s) to pin the wrong step). Submit:\n\n", mid, steps)
	fmt.Print(n.call("RequestLeaf", requestBond, strconv.Itoa(*claim), strconv.Itoa(mid)))
}
