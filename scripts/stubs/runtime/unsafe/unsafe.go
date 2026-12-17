package unsafe

import "chain"

var Send chain.Coins

func OriginSend() chain.Coins { return Send }
