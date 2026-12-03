---
name: golang
description: Opinionated Go conventions — strict concrete types, explicit error handling, and go test-first workflows. Use when working with Go files, modules, or tests.
---

# Go Conventions

## Preferences
- Use explicit concrete types, domain structs, and constrained generics; forbid `any` / `interface{}` unless forced by reflection, formatting/logging, or an external untyped boundary, and narrow promptly there.
- Keep concrete return types rather than widening to `any`; always check type assertions (`v, ok := x.(T)`).
- Handle every error explicitly (`fmt.Errorf("...: %w", err)`, `errors.Is`/`errors.As`); never discard errors with `_` without a clear reason, and take `context.Context` first for I/O or cancellable work.

## Testing
- For behaviour changes, add or update the smallest failing table-driven test first (`go test ./path/to/pkg -run TestName`), then implement until it passes.
- Keep tests deterministic without timing sleeps; use `t.Helper()`, `t.TempDir()`, and `t.Cleanup()`.

## Validation
- Run `gofmt -l .`, `go vet ./...`, and `go test -race ./...` (plus `golangci-lint run` if configured).
