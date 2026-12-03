---
name: java
description: Opinionated Java conventions — strict generic/domain types, immutability, and JUnit-first testing. Use when working with Java files, Maven/Gradle builds, or tests.
---

# Java Conventions

## Preferences
- Use explicit concrete types, parameterised generics, `record`s, `enum`s, and `Optional` (for return values, not fields or parameters).
- Forbid raw types (bare `List`/`Map`), `Object` in place of domain/generic types, and `@SuppressWarnings("unchecked")` unless forced by an external or reflection contract; narrow at the boundary and preserve narrow covariant return types.
- Prefer immutable collections (`List.copyOf`, `Map.copyOf`), constructor injection, and specific checked/domain exceptions over catching `Exception` or `Throwable`.

## Testing
- For behaviour changes, add or update the smallest failing JUnit test first (`mvn -Dtest=ClassName#method test` or `./gradlew test --tests ...`), then implement until it passes.
- Prefer clear assertions (`assertEquals`, `assertThrows`, or AssertJ if configured) over loose boolean checks.

## Validation
- Prefer the repository's build and quality checks (`mvn test` / `mvn verify` or `./gradlew check`), including configured formatting/static analysers (Checkstyle, SpotBugs, Error Prone, Spotless).
