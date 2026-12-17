// Package runtime is a Go stub of the Gno "chain/runtime" stdlib (gno v1.0.0 API).
package runtime

import "chain"

var Height int64 = 100

func ChainHeight() int64 { return Height }

// Realm mirrors chain/runtime.Realm: an empty PkgPath means a user (EOA) call.
type Realm struct {
	Addr chain.Address
	Pkg  string
}

func (r Realm) Address() chain.Address { return r.Addr }
func (r Realm) PkgPath() string        { return r.Pkg }
func (r Realm) IsUserCall() bool       { return r.Pkg == "" }

// Prev and Cur are what PreviousRealm and CurrentRealm return; tests set them.
var Prev, Cur Realm

func PreviousRealm() Realm { return Prev }
func CurrentRealm() Realm  { return Cur }
