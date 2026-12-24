---
paths:
  - 'packages/server/**'
  - 'test/unit/server-conformance/**'
---

## Backend: Go, C# and Rust

Every backend feature in `packages/server` is written three times: in Go (`packages/server/go`), in C# (`packages/server/dotnet`) and in Rust (`packages/server/rust`).

- Parity is proven by the shared conformance suite. Run it against all three: `node scripts/test-server-conformance.mjs --target csharp`, `--target go` and `--target rust`.
- All three test suites read the same fixtures under `test/unit/server-conformance/fixtures`.
- A backend change is not done until all three servers have it, with tests.
- `test/unit/architecture/server-go-parity-law.test.ts` fails if CI stops running any target.
- The Rust server ships on crates.io as `blok-server`, the Rust MCP server as `blok-mcp`. `packages/server/rust/README.md` has its layout, rules and publishing steps.
