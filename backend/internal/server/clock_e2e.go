//go:build e2e

package server

import "time"

func currentTime() time.Time {
	// В браузерных сценариях сейчас 16 декабря 2026 года, 10:00 МСК.
	return time.Date(2026, 12, 16, 7, 0, 0, 0, time.UTC)
}
