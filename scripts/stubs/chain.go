// Package chain is a Go stub of the Gno "chain" stdlib, for type-checking only.
package chain

type Address string

func (a Address) String() string { return string(a) }

type Coin struct {
	Denom  string
	Amount int64
}
type Coins []Coin

func NewCoin(d string, a int64) Coin  { return Coin{d, a} }
func NewCoins(c ...Coin) Coins        { return Coins(c) }

var Events [][]string

func Emit(typ string, attrs ...string) { Events = append(Events, append([]string{typ}, attrs...)) }

// Realm models the Gno `realm` builtin.
type Realm interface {
	Address() Address
	PkgPath() string
	Previous() Realm
	IsUserCall() bool
}
