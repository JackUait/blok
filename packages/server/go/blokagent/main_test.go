package blokagent

import (
	"os"
	"runtime/debug"
	"testing"
)

// These tests run goja engines that allocate hard. The CI test command on 4
// Linux CPUs used about a third less CPU at GOGC 400 than at the default,
// and CI's 4 vCPUs are shared by every package. Live heap
// peaked near 130 MB, so the heap goal stays under 1 GB; the 2 GiB limit
// is only a backstop.
func TestMain(m *testing.M) {
	debug.SetGCPercent(400)
	debug.SetMemoryLimit(2 << 30)
	os.Exit(m.Run())
}
