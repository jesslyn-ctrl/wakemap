# ADR-0002: Bundled tree-sitter WASM

Status: accepted, 2026-12-23

**Context.** Regular expressions misread nested code. Tree-sitter parses properly, but its npm grammar packages run a native build step on install. The same packages also contain ready-made WASM files.

**Decision.** Copy the WASM runtime and the grammars for TypeScript, TSX, JavaScript, Go, Python and Java into `vendor/`, with their MIT license texts and a file listing versions and checksums.

**Consequences.** No runtime npm dependencies, so the tool works straight from a clone. The repository grows by about 4.6 MB, and grammar updates are manual.
