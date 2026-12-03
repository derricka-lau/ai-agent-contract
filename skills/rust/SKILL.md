---
name: rust
description: Opinionated Rust conventions — strong domain types, explicit Result error propagation, and cargo test-first workflows. Use when working with Rust crates, modules, or tests.
---

# Rust Conventions

## Preferences
- Encode invariants in concrete types (`enum`, newtype structs, `Option`, `Result<T, E>`); forbid `Box<dyn Any>` or letting `serde_json::Value` leak across internal domain boundaries when typed `Deserialize`/`Serialize` structs or enums apply.
- Preserve narrow concrete return types (`impl Trait` or named types) instead of widening to boxed dynamic trait objects unless runtime polymorphism is required.
- Avoid `.unwrap()` and `.expect()` in production paths — propagate errors with `?` and typed error enums; avoid `unsafe` unless strictly required and documented with a `// SAFETY:` invariant.

## Testing
- For behaviour changes, add or update the smallest failing unit or integration test first (`cargo test test_name`), then implement until it passes.

## Validation
- Run `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` (plus `cargo audit` / `cargo deny` if configured).
