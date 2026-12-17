package arena

import (
	"strings"
	"testing"
)

func TestRenderHomeEmpty(t *testing.T) {
	out := Render("")
	if !strings.Contains(out, "ProofStep") || !strings.Contains(out, "No claims yet") {
		t.Fatal("home page must render the title and the empty state")
	}
}

func TestRenderUnknownClaim(t *testing.T) {
	if !strings.Contains(Render("claim/7"), "not found") {
		t.Fatal("unknown claim must render not found")
	}
	if !strings.Contains(Render("claim/abc"), "not found") {
		t.Fatal("bad id must render not found")
	}
}

func TestValidURI(t *testing.T) {
	good := []string{"https://example.com/trace.json", "ipfs://bafyabc123", "http://a.b/c?d=e&f=g#h"}
	bad := []string{"", "ftp://x", "javascript:alert(1)", "https://x.com/a b", "https://x.com/)[x](y", "https://x.com/<b>",
		"https://" + strings.Repeat("a", 200)}
	for _, s := range good {
		if !validURI(s) {
			t.Fatalf("%q should be accepted", s)
		}
	}
	for _, s := range bad {
		if validURI(s) {
			t.Fatalf("%q should be rejected", s)
		}
	}
}

func TestGNOTFormat(t *testing.T) {
	cases := map[int64]string{0: "0 GNOT", 100000: "0.1 GNOT", 1000000: "1 GNOT", 2500001: "2.500001 GNOT"}
	for in, want := range cases {
		if got := gnot(in); got != want {
			t.Fatalf("gnot(%d) = %q, want %q", in, got, want)
		}
	}
}

func TestStatusNames(t *testing.T) {
	if StatusOpen.String() != "open" || StatusSlashed.String() != "slashed" || StatusFinalized.String() != "final" {
		t.Fatal("status names")
	}
}
