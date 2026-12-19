//go:build !e2e

package server

import "time"

func currentTime() time.Time {
	return time.Now()
}
