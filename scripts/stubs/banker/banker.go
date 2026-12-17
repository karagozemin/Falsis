package banker

import "chain"

type BankerType int

const (
	BankerTypeReadonly BankerType = iota
	BankerTypeOriginSend
	BankerTypeRealmSend
	BankerTypeRealmIssue
)

type Transfer struct {
	From, To chain.Address
	Amt      chain.Coins
}

var Sent []Transfer

type Banker struct{}

func NewBanker(bt BankerType) Banker { return Banker{} }

// Send is what OriginSend returns (the -send of the current MsgCall).
var Send chain.Coins

func OriginSend() chain.Coins { return Send }
func (Banker) SendCoins(from, to chain.Address, amt chain.Coins) {
	Sent = append(Sent, Transfer{from, to, amt})
}
