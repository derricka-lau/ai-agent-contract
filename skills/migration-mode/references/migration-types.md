# Migration Types

Identify every type that applies at G0, then add its inventory rows (G1) and its extra proofs (G9). Most migrations combine several types.

## Framework Or SDK Swap

Examples: a web framework, ORM, HTTP or RPC client, job runner, authentication library, agent or AI framework.

- **Inventory:**
  - every default the old framework applied implicitly: timeouts, retries, serialisation, validation, error mapping, middleware order, status codes, headers, streaming, concurrency limits;
  - lifecycle hooks and their order.
- **Extra proofs:**
  - `request_diff.py` on outbound calls;
  - inbound contract tests (status codes, headers, error bodies);
  - an error-taxonomy mapping table built by sending every error class through the real client with a mock transport;
  - offline probes of each framework primitive before adoption (G4).

## Language Or Runtime Upgrade

- **Inventory:**
  - deprecations and removals;
  - numeric semantics (integer division, rounding, float formatting);
  - string, encoding and locale handling;
  - date, time and time zones;
  - regular-expression engine differences;
  - iteration order of maps and sets;
  - default TLS and crypto settings;
  - memory and garbage-collection behaviour.
- **Extra proofs:**
  - run the full suite on both runtimes;
  - treat deprecation warnings as errors in CI;
  - golden-output snapshots for anything formatted (reports, exports, messages).

## Database, ORM Or Data Store

- **Inventory:**
  - type and precision mapping;
  - collation and case sensitivity;
  - NULL semantics;
  - time zones;
  - transaction isolation and locking;
  - ordering without an explicit sort;
  - pagination;
  - query plans and performance;
  - reversible migrations.
- **Extra proofs:**
  - data equivalence (row counts and checksums per table or partition);
  - query-result equivalence on a sampled query log;
  - shadow reads or dual writes compared;
  - migration up and down rehearsed on a production-sized copy.

## UI Framework Or Design System

- **Inventory:**
  - rendered output;
  - accessibility tree;
  - keyboard and focus order;
  - internationalisation and right-to-left layout;
  - responsive breakpoints;
  - event semantics;
  - server rendering and hydration.
- **Extra proofs:**
  - visual regression screenshots at fixed viewports, with an approved diff threshold;
  - accessibility snapshot diff;
  - end-to-end user journeys;
  - bundle size and performance budgets.

## API Or Protocol Version

Examples: REST, GraphQL, gRPC, events, webhooks.

- **Inventory:**
  - fields;
  - defaults;
  - error formats;
  - pagination;
  - idempotency;
  - versioning headers;
  - deprecation windows for consumers.
- **Extra proofs:**
  - a breaking-change check on the schema diff (OpenAPI, protobuf, GraphQL);
  - consumer-driven contract tests;
  - replay of recorded traffic, comparing responses.

## Platform Or Infrastructure Move

Examples: a new cloud or region, containers, serverless.

- **Inventory:**
  - configuration and secrets;
  - identity and permissions;
  - network ingress and egress;
  - file-system persistence;
  - time synchronisation;
  - platform limits and timeouts;
  - scaling and cold starts;
  - the observability pipeline;
  - DNS and cut-over.
- **Extra proofs:**
  - a config surface diff;
  - `shape_diff.py` on telemetry;
  - a load test against the baseline;
  - a rollback rehearsal;
  - a cut-over runbook rehearsed in a non-production environment.

## Architecture Change

Examples: monolith to services, synchronous to asynchronous, batch to streaming.

- **Inventory:**
  - ordering guarantees;
  - idempotency;
  - retries and duplicates;
  - consistency model;
  - partial failure;
  - back-pressure;
  - timeouts across hops.
- **Extra proofs:**
  - replay identical inputs through both and compare outputs;
  - failure injection for each partial-failure case;
  - duplicate-delivery tests.

## Build Tooling Or Bulk Dependency Upgrade

- **Inventory:**
  - transitive versions;
  - generated code;
  - bundling and tree-shaking;
  - build-time environment variables.
- **Extra proofs:**
  - lockfile diff reviewed against release notes;
  - artefact diff (file list, sizes, exported symbols);
  - a reproducible build check.
