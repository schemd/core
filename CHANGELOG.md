# Changelog

All notable changes to `@schemd/core` are recorded here. Dates mark the release entries and may precede npm publication.

## [Unreleased]

### Added

- **Transistors and amplifiers can be mirrored.** Set `mirror=true` to reflect
  the part across its own axis before `orientation` turns it. A PNP can now
  have its emitter above the collector with its base still on the left, and an
  amplifier its inverting input above the other one. No `orientation` could
  do that, so the wire of a supply had to go around the part (#55).
  - The symbol, the terminals, the side from which their wires leave and the
    interactive hotspots move together. Names, aliases and nets stay the same
    and the texts stay upright.
  - The supplies of an amplifier move too. Facing right, `v+` is at the bottom
    of a mirrored one.
  - `mirror=false` is the default and the same as no option, so existing
    drawings keep every byte. Other parts refuse the option.
  - A parsed part has `mirror: true` only when it is mirrored. In `full` mode
    its group has `data-mirror="true"`, `parseSchematicSvg` reads it back and
    `snapshotSchematic` states it. The list of values is exported as
    `SCHEMATIC_MIRRORS`.
  - The portable contract lists the option and has a mirrored circuit.

## [1.12.0] - 2026-12-31

### Added

- **Transistors can be drawn without their circle.** Set `enclosure=none` on
  any of the eight types. `enclosure=circle` is the default, so existing
  drawings keep the circle. Pins, aliases, wire routes and netlists are the
  same with both values, and one sheet can use both.
  - `TRANSISTOR_ENCLOSURES` and the `TransistorEnclosure` type are exported.
    A parsed transistor has `enclosure: 'none'` only when the circle is off.
  - The portable contract lists the new option.

### Fixed

- `snapshotSchematic` now follows the rendered wire when labels are hidden
  or the label mode changes. If you commit snapshots with fixed bounds and
  `labels=none`, `value` or `id`, regenerate them and review the wire vertices.
  This corrects the snapshot without moving the wires in the SVG.
- Port and rectangle helpers again accept a hand-built `buffer` without a
  `variant`. It has the same terminals as a plain buffer.
- **UML deployment boxes now have three connected faces.** A `node`,
  `device` or `execution` stays inside its original bounds. A `package` has
  its tab at the top left. Component and artifact icons sit above the title
  and the partition line leaves room for the name.
- **Quantum wires stop at hollow symbols.** The wire starts at the tip of
  `prepare` and leaves negative controls, delay boxes and controlled targets
  clear. A `cphase` target shows `P`. Each `controlled` target shows its
  operator in a wider box. Long names turn with vertical wires.
  Standalone classical controls use the same square as a controlled gate.
  CNOT and Toffoli targets share one size, so the circle of a CNOT target
  is smaller than before. Control dots also have one size on every gate.
- **Digital gate markings stay legible.** IEC gate text stays upright when
  the gate turns. Both tri-state buffers have a connected enable lead and
  both Schmitt buffers show the two switching thresholds.
- **Text inside gates, blocks and meters is no longer outlined.** With the
  embedded styles, labels such as `MUX` were drawn with the stroke of the
  symbol around each letter. They now look the same in every output mode.
- A `delay` or `barrier` on one wire keeps its height with `fit=wires`. It
  used to shrink by half.
- **Transistor arrows now show the polarity of all eight types.** The NPN
  arrow stays inside the circle and the PNP arrow points towards the base.
  IGBTs have an insulated gate and an emitter arrow. JFETs carry the arrow
  on the gate. MOSFETs show a segmented channel and a body tied to the source.
- **Electrical symbols are easier to distinguish.** Thermistors have a bent
  bar and potentiometers have a wiper arrow. Light arrows point away from
  LEDs and towards photodiodes and light-dependent resistors. AC current
  sources show both the reference direction and the wave. The open switch
  and relay leads now meet their output pins. The relay has a dashed
  mechanical link and the SPDT blade rests on the normally closed contact.
  The SCR gate joins the cathode bar, the varactor plates stay separate
  and the curved plate of a polarized capacitor bends towards the other plate.
  - These corrections also cover variable capacitors and resistors,
    rheostats and the gate mark on TRIACs. The SVG paths
    change. Pin names and positions, wire routes and netlists stay the same.
- **A label with a subscript no longer touches the arrow of its reference.** The
  label of a `voltage` or `current` above its arrow moves up when it has a
  subscript, and one below its arrow moves down when it has a superscript.
  Before, the `1` of `I_1` lay on the arrowhead of a current above a wire.
  - Labels without such a script keep their position, and so do all labels beside
    a vertical arrow. The netlist and the wires of every document are the same.
  - A stored drawing with such a label can look different. With `bounds="auto"`
    the sheet can grow by a few units. On a sheet with fixed `bounds` that was
    already full, the label can now cross the edge, which is an error. Choose
    another `side` or a larger sheet.
  - On a crowded sheet a reference with `side=auto` can take another place.

## [1.11.1] - 2026-12-29

### Performance

- **Faster parsing, routing, and repeated SVG rendering with identical output.**
  - Add a strict-mode fast path for cached absolute component declarations in
    the parser, move line-metadata creation out of loop closures, and collapse
    strict duplicate-ID checks to a single `Map.set` lookup.
  - Cache connection paint order on parsed geometry, skip `NON_ASCII` scans on
    ASCII wire paths, bypass marker/dot helpers for plain markerless wires, and
    share cached math-label rendering across components and annotations.
  - Deduplicate router axis coordinates in place, skip far-marker bend
    penalties when none are present, fuse A* edge/avoid checks, and reuse
    scratch buffers in multi-wire copper graph traversal while preserving the
    exact `v1.11.0` spatial bucket grid (`CELL = 128_000`) and conflict order.
  - Benchmark improvements over `1.11.0` (interleaved in-process A/B, Node
    v26.13.1 on darwin-arm64): repeated annotated rendering `1.761 → 1.021 ms`
    (`1.72×`; `scripts/benchmark.mjs` `first512`: `1.318 → 0.611 ms`, `2.16×`),
    `maximum-512-components` `0.755 → 0.582 ms` (`1.30×`), `vertical-stack-8000`
    `7.761 → 6.008 ms` (`1.29×`), `serpentine-long-route` `2.519 → 2.030 ms`
    (`1.24×`), `contended-12-wire-bus` `0.621 → 0.522 ms` (`1.19×`),
    `dense-16x16-routing` `2.078 → 1.859 ms` (`1.12×`), and `simple-rc`
    `0.180 → 0.174 ms` (`1.03×`).
- **Smaller bundles and unpacked npm package across every tracked target.**
  - Consolidate symbol parsing/drawing/resolution helpers, schema option tables,
    limit enum validators (retaining explicit `'both'` and `'ieee'` defaults),
    netlist terminal deduplication, layout overlap/endpoint maps, and grammar
    declaration types (`-518 B` in `grammar.d.ts`).
  - Reduce the unpacked npm package from `247,041 B` to `245,250 B` (`-1,791 B`,
    `2,558 B` under budget).

### Verified

- Source bundles: compiler `133,786 B` minified / `45,643 B` brotli-11 /
  `52,115 B` gzip; package `143,399 B` minified / `48,879 B` brotli-11 /
  `55,894 B` gzip; schema `10,068 B` minified / `3,836 B` brotli-11 / `4,350 B`
  gzip. Built bundles: compiler `132,626 B` minified / `45,774 B` brotli-11 /
  `52,046 B` gzip; package `142,005 B` minified / `48,907 B` brotli-11 /
  `55,736 B` gzip; schema `9,468 B` minified / `3,915 B` brotli-11 / `4,420 B`
  gzip. All 19 size metrics are strictly below `1.11.0`.
- All 1,456 tests pass across 44 suites with 100% statement, branch, function
  and line coverage; 257/257 mutants are killed; 10/10 Playwright visual tests
  pass; 20,000/20,000 contract fuzz cases hold; all 278 benchmark and corpus
  SHA-256 digests and 5,175 differential routing, symbol/quantum, and
  annotation-diagnostic cases (including 256 cell-straddling horizontal offsets
  on both `parseSchematic` and `diagnoseSchematic`) match `1.11.0`
  byte-for-byte; and the contract is verified for `1.11.1` (`115 kinds, 21
  vectors`,
  `1560fcda382d5d48efb4e983cd02f96d67f889ce4b68d5f79f0369ae0804710f`).

## [1.11.0] - 2026-12-28

### Fixed

- **Wires written to a test point meet at its centre, from any side**
  ([#49](https://github.com/schemd/core/issues/49)). Its node was treated as a
  pin with a lead pointing left, so a wire to a part on its right, above it or
  below it left by the left and turned back, a short chain through a test point
  had no route, and of three wires only one reached it. It now has no lead, as a
  junction has none since 1.0. Its own net enters its circle along the two lines
  through the centre alone, and other nets still go around it.
- **An arrowhead no longer leaves a junction with many wires without a route.** A
  wire with an arrowhead at a junction cannot join its net beside it, so it needs
  one of the four sides, but plain wires could take all of them first. A net
  that has no route is now drawn again with those wires first, at a junction or a
  test point.
- **The order of the lines no longer changes how wires between the same two pins
  are drawn.** When a connection was written twice with another marker, color or
  label, the first line got the whole path and the next one only the branch to
  it. Connectors between the same sides of two UML boxes exchanged their lanes in
  the same way. Their appearance now decides, so every order gives one drawing.
  In a net where connections close a loop, the color also decides which wire is on
  top. All other nets keep the order of their lines.
- **The position in a message is one that fits.** For a part outside the bounds or
  on top of another one, it was rounded to the nearest unit, so the part could
  still be refused there, with "extends 0 past". It is now rounded to the side
  where the part fits.

### Changed

- **The name and the value of a test point stand at its upper right**, where a
  junction has them. They were above and below the circle, so a wire from there
  had to go around them. `label-pos=top` puts them above again, on two rows. A
  part placed beside a test point keeps its gap from this text, so it can stand
  further away than before.
- **Drawings with a wired test point can change.** Some documents that failed now
  compile, and a few crowded ones have no route any more. Four wires can meet
  there, and a fifth joins its net beside the test point. Five with an arrowhead
  there are refused, as at a junction. Other drawings can change only where a net
  with an arrowhead had no route at the first try, or where connections close a
  loop. A dot where more than two wires of a net cross can also change its color,
  because it now has the color of the wire on top.
- A document whose test point has a long name near the right edge of the sheet can
  be refused now, because the text is on that side. The message gives the position
  that fits.
- Raise the compiler budget from 50.75 to 51 KiB gzip (44.5 to 44.75 KiB
  brotli-11) and the package budget from 54.5 to 54.75 KiB gzip (47.75 to 48 KiB
  brotli-11) for the wires of a test point and deterministic paint and junction
  ordering.

## [1.10.1] - 2026-12-27

### Performance

- Reduce the unpacked npm package from 254.18 KiB to 240.95 KiB (and the
  tarball from 92,780 B to 89,312 B) while keeping all 16 public entry points
  and readable TypeScript declarations. Mark internal-only helpers `@internal`
  so they are omitted from shipped declarations, forward the root barrel
  directly, pool repeated literals in tool chunks, and enforce both a 242 KiB
  unpacked limit and built-distribution bundle checks (`bun run size --built`).
- Share schema definitions and grammar productions, and allocate a pin set only
  when validating IC pins.

### Documented

- Keep the logo, runnable example, syntax summary, subpath overview and key
  limitations in the README, and move extended examples and migration history
  to the [authoring guide](https://github.com/schemd/core/blob/main/docs/guide.md).

## [1.10.0] - 2026-12-27

### Added

- Draw voltage polarity and current direction independently of wiring, including
  inside subcircuits ([#38](https://github.com/schemd/core/issues/38)). The first
  terminal is positive for voltage. Current points toward the second terminal.
  Omit the label to draw just the arrow or signs.
- Grammar revision 2 describes both references, and the portable contract adds
  directed-annotation conformance vectors (115 kinds, 21 vectors). Formatting,
  SVG recovery, source maps and accessible descriptions preserve reference
  direction. JSON authors can use `@schemd/json` 0.2.0 or later.
- References keep clear of parts, text and wires where there is room, and stay
  beside the part or wire they measure. `checkLabelOverlaps` and
  `auditSchematic` report any collision left over with the role `annotation`.

### Changed

- Resolve each current branch during parsing and reuse its measured path for
  placement, including reversed and Bézier routes. Validation reports ambiguous
  branches, coincident or zero-length wire terminals, invalid side choices,
  placement conflicts and fixed-sheet overflow even when rendering is disabled.
- Removing a wire with `patchSchematicSource` also removes the currents drawn
  along it, including those written with a port alias or an exposed terminal.
- Raise the compiler budget from 48.5 to 50.75 KiB gzip (42.5 to 44.5 KiB
  brotli-11) and the package budget from 52 to 54.5 KiB gzip (45.5 to 47.75 KiB
  brotli-11) to cover directed references and their placement search. The schema
  budget stays at 4.5 KiB gzip and 4 KiB brotli-11.

### Verified

- The compiler bundle measures 134,875 B minified, 45,296 B brotli-11 and
  51,782 B gzip (186 B under the 51,968 B budget). The package bundle measures
  144,487 B minified, 48,660 B brotli-11 and 55,569 B gzip (239 B under the
  55,808 B budget), while the schema entry is 10,674 B minified, 3,867 B
  brotli-11 and 4,398 B gzip (210 B under the 4,608 B budget). The unpacked npm
  package is 260,277 B (46,923 B below limit) across 16 verified public entries.
- All 1,330 tests pass across 43 suites with 100% statement, branch, function
  and line coverage; 215/215 mutants are killed; 10/10 Playwright visual tests
  pass; and the contract is verified for `1.10.0` (`115 kinds, 21 vectors`,
  `905c6b5a98427e49e93fc66b94949509bdb7813a6f7a3134186ea06c8c0ee774`).

## [1.9.0] - 2026-12-20

This minor release adds IEC 60617-04-03-01 fixed inductors ([#36](https://github.com/schemd/core/issues/36))
and an isolated four-terminal `transformer` component ([#37](https://github.com/schemd/core/issues/37)).

### Added

- Fixed `inductor` components now accept `standard=ieee|iec` (`inductor-iec` symbol id). Under
  `standard="iec"`, fixed inductors draw the IEC 60617-04-03-01 solid filled rectangle
  (`52 x 16` inside the existing `[42_000, 18_000]` extents) with unchanged `in`/`out` leads at
  `±42` across all four orientations.
- Sheet-level `standard="iec"` now propagates to fixed inductors only; explicit `standard=iec` on
  `inductor [type=coupled]` or `inductor [type=transformer]` is rejected with an `option` error
  (`Option standard=iec is not supported for inductor type <type>; allowed values: ieee.`), while
  `standard=ieee` remains accepted.
- `SchematicEnumOption` in `@schemd/core/schema` adds optional `valuesByType`, matching
  `defaultsByType` on numeric options, and `describeComponentPorts` enforces per-variant allowed
  values generically.
- New `transformer` component kind (115 total kinds) with `TRANSFORMER_CORES` (`'iron'`, `'air'`,
  default `'iron'`), `TRANSFORMER_DOTS` (`'none'`, `'same'`, `'opposite'`, default `'none'`),
  `TransformerComponent`, and four canonical terminals: `primary-in`, `primary-out`,
  `secondary-in`, and `secondary-out`. Primary and secondary windings have no internal conductive
  path in `buildNetlist`, and legacy `in`/`out`/`tap` aliases are rejected.
- Formatter support preserves explicit `standard=ieee` overrides on fixed inductors under an IEC
  fence, omits spurious `standard=ieee` on `coupled`/`transformer` inductors, and omits default
  `core=iron`/`dots=none` on `transformer`.
- Portable contract (`schemd-contract.json`) and [docs/contract.md](./docs/contract.md) updated to
  115 kinds and 19 vectors, documenting `valuesByType` and transformer `core`/`dots` node fields and
  adding `mixed-standard-inductors`, `inductor-coupled-iec-rejected`,
  `transformer-isolated-windings`, `transformer-open-secondary`, and
  `transformer-legacy-port-rejected`.

### Changed

- **SVG output under `standard="iec"`:** existing documents that declare `standard="iec"` on the
  fence and contain fixed `inductor` components now render the solid rectangular IEC symbol instead
  of IEEE coils (no change to `standard="ieee"` sheets, non-fixed inductors, or `corpus` baseline
  documents).
- Legacy two-terminal `inductor [type=coupled]` and `inductor [type=transformer]` remain unchanged
  for backwards compatibility. The new `transformer` kind covers two-winding transformers only (no
  center taps or tertiary windings in this release).
- Bundle-size ceilings raised by 0.5 KiB gzip and 0.5 KiB brotli-11 on the compiler bundle
  (`48.5 KiB` gz / `42.5 KiB` br-11) and package bundle (`52 KiB` gz / `45.5 KiB` br-11); schema
  entry ceilings stay unchanged (`4.5 KiB` gz / `4 KiB` br-11).

### Verified

- Compiler bundle: 128,052 B minified, 43,265 B brotli-11 (+261 B vs `1.8.2`), 49,487 B gzip
  (+399 B vs `1.8.2`, 177 B under the 49,664 B budget). Package bundle: 136,944 B minified,
  46,273 B brotli-11 (+379 B vs `1.8.2`), 52,923 B gzip (+435 B vs `1.8.2`, 325 B under the
  53,248 B budget). Schema entry: 10,262 B minified, 3,732 B brotli-11, 4,216 B gzip (392 B under
  the 4,608 B budget). Unpacked npm package: 242,484 B (+2,657 B vs `1.8.2`'s 239,827 B,
  64,716 B below limit) across 16 verified public entries.
- All 1,300 tests pass across 41 suites with 100% statement, branch, function and line coverage;
  205/205 mutants killed; 9/9 Playwright visual tests passed; 271/271 corpus documents match
  baseline; 20,000 contract-fuzz cases held (3,073 compiled, 16,927 rejected); contract verified
  for `1.9.0` (`115 kinds, 19 vectors`,
  `2c20018d01192b694062212484c373e71bc63ae4ba680ff66a39339dc63d0b9b`).

## [1.8.2] - 2026-12-18

This patch reduces parsing, spatial-query and layout overhead and shrinks the unpacked npm
package below `1.8.1` without changing compiled SVG output, diagnostics, public exports, types or
bundle-size ceilings.

### Performance

- `src/parser.ts` scans lines with `indexOf('\n', pos)` instead of splitting the entire input when
  `subcircuit` does not appear, and allocates `SourceLine` objects only on paths that report spans
  or track connection and relative-placement metadata.
- `src/route.ts` adds a single-cell fast path to `Buckets.query` that skips epoch stamping,
  deduplication and sorting, and inlines the `16_384` cell offset.
- `src/layout.ts` adds a fast path to `insideBox` for `junction` parts with effective `labels` set
  to `'none'` and builds unwired pin obstacle bounds directly instead of calling `inflate(spanOf(...))`.
- `src/compiler.ts` introduces `buildSourceMap` so `compileSchematic` skips the redundant
  `assertParsedSchematicDocument` check on the document it just parsed.
- `src/symbols/quantum.ts` shares `detailsOf` between `gateDimensions` and `inner`.
- `scripts/build.mjs` collapses all-type `import{type ...}` clauses, drops redundant parentheses in
  `(typeof ...)[number]`, and writes `QUANTUM_GATE_KINDS` and `COMPONENT_KINDS` in `model.d.ts` as
  verified variadic spreads of the already-exported tuples (1,150 B smaller declarations, verified
  against the built `types.js` at build time).

### Verified

- Byte-identical SVG output verified against `1.8.1` across all six benchmark circuits. On
  `darwin-arm64` (Node `v26.13.1`, interleaved A/B medians): `vertical-stack-8000` 9.943 ms →
  8.260 ms (16.9% faster), `maximum-512` 0.700 ms → 0.636 ms (9.1% faster), `dense-16x16`
  1.783 ms → 1.694 ms (5.0% faster) and `serpentine` 2.116 ms → 2.094 ms (1.1% faster);
  `simple-rc` (0.149 ms → 0.155 ms) and `bus-12` (0.453 ms → 0.457 ms) stayed flat.
- Compiler bundle: 126,924 B minified, 43,004 B brotli-11 (4 B under budget), 49,088 B gzip
  (64 B under budget). Package bundle: 135,756 B minified, 45,894 B brotli-11, 52,488 B gzip.
  Schema entry: 9,759 B minified, 3,562 B brotli-11, 4,039 B gzip. Unpacked npm package:
  239,827 B (697 B smaller than `1.8.1`'s 240,524 B) across 16 verified public entries.
- All 1,288 tests pass across 40 suites with 100% statement, branch, function and line coverage;
  194/194 mutants killed; 8/8 Playwright visual tests passed; 20,000 contract-fuzz cases held;
  contract verified for `1.8.2` (`114 kinds, 14 vectors`, unchanged content fingerprint).

## [1.8.1] - 2026-12-16

### Added

- Each [GitHub release](https://github.com/schemd/core/releases/tag/v1.8.1) now includes
  `schemd-contract.json` and its SHA-256 checksum. Offline tools can inspect 114 component kinds,
  resolve the aliases covered by 277 terminal examples, and run 14 conformance cases covering
  connectivity and all eight diagnostic categories. The [contract guide](https://github.com/schemd/core/blob/v1.8.1/docs/contract.md)
  explains the coverage gaps and how to verify the files. Both assets stay outside the npm package.

### Fixed

- The Markdown grammar now reports the 512-character title limit the parser already enforces.
  The separate JSON IR title limit remains 256 characters.

### Performance

- The compiler reuses connection data when assigning nets and avoids unnecessary work when
  escaping Unicode labels. Shared exports and more compact TypeScript declarations reduce
  the unpacked package by about 8 KiB while preserving all 16 public entry points.

## [1.8.0] - 2026-12-15

### Added

- `compileSchematic(source, { ...fence, render: false })` skips SVG serialization for callers that
  need a validated document, netlist input, placements, routing report, sheet or source map.
  The result has an empty `svg` and zero `metrics.svgBytes`. Rendering remains enabled by default.
- Both paths validate the same source and output options. A non-boolean `render` raises a
  `SchematicSyntaxError` with code `option`. The SVG byte budget applies to bytes actually written.
- `RenderSchematicOptions` describes the direct renderer's options. The `render` flag belongs to
  `CompileSchematicOptions` alone. Pass the returned document to `renderSchematic` to draw it later.

## [1.7.1] - 2026-12-13

This patch reduces the compiler bundle size and the work required to route orthogonal wires. Existing diagrams and integrations need no changes.

### Performance

- The A* router makes fewer priority queue comparisons, skips queue operations when a successor is already the next choice, and avoids repeating an identical search.
- Applications that import only `compileSchematic` can omit unused component registries and limits metadata. Compared with `1.7.0`, the compiler bundle shrinks by 534 bytes minified, 147 bytes with gzip, and 79 bytes with Brotli. The size budgets are unchanged.
- The renderer skips marker collection on diagrams without wires. The parser avoids a second lookup when reading component options.

### Verified

- All 30,000 seeded routing layouts produced byte-identical SVGs compared with `1.7.0`. The public TypeScript declarations are unchanged.
- New regression tests cover exact routes under a three-crossing limit, overlap diagnostics across spatial buckets, and vertical stacks of up to 16,000 components.

## [1.7.0] - 2026-12-13

Adds sheet-level and per-resistor IEC 60617 symbol selection (`standard="iec"`), distinct switch and push-button glyphs (`spst-closed`, `pushbutton`, `pushbutton-nc`), bare `<svg>` output (`standalone`), custom `<desc>` accessibility text (`description`), and CSP-safe self-contained rendering (`palette` with presentation `color` attributes and native `text-anchor` attributes everywhere). Also fixes `@schemd/core/diagnostics` so both parser and layout out-of-bounds errors classify as `component-out-of-bounds`.

### Added

- **Sheet-level and per-resistor drafting standard (`standard=ieee|iec`).**
  - `SchematicFence`, `parseSchematicFence` (accepting `bounds`, `title`, `labels`, and `standard` in any order while rejecting duplicate attributes), `normalizeSchematicFence`, `SchematicDocument` (serializable `standard?: 'iec'` surviving `structuredClone` / Web Worker boundaries), and `PassiveComponent` (on `resistor`) accept `standard` (`'ieee' | 'iec'`, defaulting to `'ieee'`). `SCHEMATIC_STANDARDS` and `SchematicStandard` are exported from `@schemd/core` and `@schemd/core/types`.
  - Setting `standard="iec"` on the fence propagates `standard=iec` to every `resistor` and classical logic gate (`and`, `or`, `not`, `nand`, `nor`, `xor`, `xnor`) unless overridden on the component line, while preserving explicit `standard=ieee` overrides through `@schemd/core/format` (`FormatSchematicOptions`, with unary overloads preserving `.map(formatComponentDeclaration)` and `.map(formatSchematicDocument)` callbacks) and isolating the strict parser's component cache across standards.
  - IEC resistors render a 52×20 rectangular body across `fixed`, `variable`, `rheostat`, `potentiometer`, `thermistor`, and `ldr` variants while preserving identical terminal coordinates (`in`/`out`). `@schemd/core/schema`, `@schemd/core/format`, and `@schemd/core/grammar` (descriptor, EBNF, GBNF, and JSON Schema) all expose `standard`.
- **Distinct switch and push-button glyphs (`SWITCH_TYPES`).** `switch` adds `spst-closed` (closed lever against a contact stop) and `pushbutton-nc` (normally-closed horizontal plunger below the contact line), and upgrades `pushbutton` to a distinct normally-open T-plunger above the contacts. Terminal coordinates (`in`, `out`, `common`, `normally-open`, `normally-closed`, `coil1`, `coil2`) remain unchanged.
- **Standalone bare `<svg>` output, custom `<desc>`, and CSP-safe `palette` rendering.**
  - `standalone?: boolean` on `compileSchematic` / `renderSchematic` omits the outer `<figure class="schematic-frame">` and `<figcaption>` wrapper so the returned string starts with `<svg>` and ends with `</svg>`, with exact single-occurrence UTF-8 title byte accounting.
  - `description?: string` (up to 2,048 UTF-16 code units before XML escaping) overrides the default `"N components and M connections."` text inside `<desc>`. Default `idPrefix` signatures now hash a JSON tuple of bounds, title, labels, description, and document instead of a colon-delimited string, fixing delimiter ambiguity across fields containing colons, empty descriptions, and omitted options (distinct diagrams still hash to 32 bits and identical diagrams intentionally reuse IDs; pass a distinct `idPrefix` for each repeated inline instance).
  - `palette?: 'light' | 'dark' | Readonly<Record<string, string>>` (plus exported `SCHEMATIC_PALETTES` and `SchematicPalettePreset`) uses null-prototype dictionaries threaded explicitly through rendering (zero module-global state) to resolve the six semantic tokens (`amber`, `blue`, `cyan`, `emerald`, `purple`, `slate`), the preset-backed `rose` alias, and optional `ink` and `surface` entries into presentation `color="#..."` attributes and an optional background `<rect fill="...">` so `default`-mode SVGs render self-contained with zero inline `style=` attributes and zero `<style>` tags under strict `style-src 'none'` CSP policies. Internal text markings (`gateLabel`) now emit explicit `fill="currentColor" stroke="none"` so meters, muxes, digital blocks, motors, and controlled gates remain visible without a host stylesheet. Full-mode `@schemd/core/decompile` uses forward-cursor, group- and element-scoped tag scanning over compiler-generated SVG markup (zero polynomial regexes) to recover validated presentation colors without neighbor-group or literal-label bleed.

### Changed

- **CSP-clean native `text-anchor` attributes.** Side-anchored component labels (`label-pos=left|right` and junction side labels) now emit native `text-anchor="start"` / `text-anchor="end"` SVG attributes instead of inline `style="text-anchor:..."`. In `embedded-css` and `full` modes, `STATIC_SVG_STYLES` scopes centered alignment to `.schematic-designator:not([text-anchor]),.schematic-label:not([text-anchor]){text-anchor:middle}` so native presentation attributes take precedence cleanly without repeating `text-anchor="middle"` on centered labels. Corpus digests are updated for the new `sigHash` tuple, `gateLabel` fills, native `text-anchor`, and `variant/switch/pushbutton` / `variant/resistor/potentiometer`; all 6 Playwright visual goldens remain pixel-identical.
- **Browser untrusted-input recipe.** `README.md` documents running `compileSchematic` inside a dedicated Web Worker with a caller timeout alongside `limits` for untrusted or AI-generated browser inputs.

### Fixed

- **Self-crossing orthogonal routes when pin stubs or routed paths intersect (#30).** `src/route.ts` adds `AVOID` to `canShot` and checks assembled wire polylines with `assembleSimple` (using spatial `Buckets` past 32 vertices so long, highly bent serpentine wires validate in linear time) before committing — rejecting stub-interior crossings such as `x=127`/`x=128` in both directions and 180° collinear fold-backs while preserving coinciding-pin loops — and `src/layout.ts` guards the same-net junction pass against self-joining a wire (`run.index === i`).
- **Passive and diode vertical extent validation.** `passive.extents` and `diode.extents` in `src/symbols/electrical.ts` now reflect exact drawn vertical reaches across all variants (`thermistor` ±19, `variable`/`rheostat`/`capacitor[type=variable]` ±20, `diode[type=scr]` ±22, `inductor[type=coupled|transformer]` ±24, `diode[type=triac]` ±25, `resistor[type=ldr]` ±27, `resistor[type=potentiometer]` ±28, `diode[type=led|photodiode]` ±30) so arrows, stems, coupled windings, and gate leads never clip fixed-sheet bounds or overlap labels.
- **JavaScriptCore (`bun`) crossing-grid parse/routing regression since `1.5.1` (#31).** `src/layout.ts` replaces per-crossing string keys (`${wire},${seg}` and `${net},${x}`) and O(K) `.includes()` scans in `allCrossings` and `ends` with nested integer `Map`s, O(1) monotonic `run.y === lastY` deduplication, pre-sorted bridge traversal without array `.sort()`, and per-vertical-segment hoisted `roomFor(net, x)` bounds. On a 720-line 120×120 crossing grid (`darwin-arm64`, Bun `1.4.5`), median `parseSchematic` drops from 10.61 ms (`1.5.1`) and 10.14 ms (`1.5.0`) to 7.51 ms (`dist/`).
- **`component-out-of-bounds` classification in `@schemd/core/diagnostics`.** `classifyDiagnostic` now matches both parser (`<id> is outside the declared WxH bounds: ...`) and layout (`<id> geometry exceeds the declared WxH bounds: ...`) out-of-bounds messages with structured `{ componentId, width, height }` payloads instead of falling through to `unknown`.
- **Single-pass `&#39;` XML entity decoding in `@schemd/core/decompile`.** `unescapeXml` now decodes `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#39;`, and `&amp;` in one pass so apostrophes emitted by `escapeXml` (e.g., `V'`) recover verbatim without double-unescaping literal entities such as `&amp;lt;`.

### Size

- **Compiler budget rises by 1 KiB gzip / 1 KiB brotli-11 and package budget by 1.5 KiB gzip / 1.5 KiB brotli-11 for IEC/switch symbols, `palette` tables, `standalone`/`description` options, order-independent fence parsing, group- and element-scoped full-mode palette recovery, and spatial self-intersection guards (schema budget unchanged):**
  - Compiler bundle (`compileSchematic`): 127,229 B minified (+3,454 B vs `1.6.1`), 42,967 B brotli-11 (+1,198 B; 41 B under the 43,008 B budget), 49,110 B gzip (+1,357 B; 42 B under the 49,152 B budget).
  - Package bundle (all public exports): 135,860 B minified (+3,918 B vs `1.6.1`), 45,842 B brotli-11 (+1,416 B; 238 B under the 46,080 B budget), 52,391 B gzip (+1,525 B; 345 B under the 52,736 B budget).
  - Schema entry (`@schemd/core/schema`): 9,759 B minified (+66 B vs `1.6.1`), 3,562 B brotli-11 (+44 B; 534 B under the 4,096 B budget), 4,039 B gzip (+23 B; 569 B under the 4,608 B budget).

### Verified

- **All 1,269 tests pass across 40 suites with 100% statement, branch, function and line coverage** (new suite: `tests/v17-features.test.ts`; expanded `tests/diagnostics-subpath.test.ts`). All 187 targeted mutants are killed (23 added for `1.7.0` invariants, 3 existing targets updated), all 8 Playwright browser tests pass (6 pixel-identical visual goldens, Chromium ARIA accessible-name checks for colons/omitted fields, and stylesheet-free standalone text visibility verification), and 20,000 contract-fuzz cases hold.
- **Zero compile latency regression on `darwin-arm64` (Node `v26.13.1`, official `benchmark.mjs` medians):** `simple-rc` 0.200 ms, `maximum-512-components` 1.004 ms, `dense-16x16-routing` 1.932 ms, `contended-12-wire-bus` 0.603 ms, `serpentine-long-route` (83 segments) 2.808 ms. All 270 corpus documents match the updated `1.7.0` baseline with 0 diagnostic drift.

## [1.6.1] - 2026-12-08

Every document compiles to the same SVG bytes, routing report, source map and schema as under `1.6.0`, while quadratic bottlenecks in non-orthogonal chord checks, label-overlap auditing, draft placement and `fit=wires` are replaced with spatial/indexed lookups (up to 37.5× faster on stress cases), every bundle and opt-in subpath shrinks across minified, gzip-9 and brotli-11, and tiered chunk consolidation trims `dist/` and the published npm tarball.

### Changed

- **Spatial indexing clears quadratic passes in layout, drafting, fitting and auditing.**
  - `src/layout.ts` replaces `O(F²)` `fixedChords` intersection checks and `sweep()` (body-overlap and stub-contact checks) with 2D `Buckets`, queries non-orthogonal pin-through-wire collisions through `occupied.query(reach, true)` (every port across all 114 component kinds, variants and orientations sits inside `bodyRect(c, 0)`), lazily defers adding uninflated labels to `occupied` until a non-orthogonal route or shifted escape requires them, and reuses `placedPort`, `fromKeys`/`toKeys`, `EMPTY_ROUTING_REPORT` and `includesValue`.
  - `src/draft.ts` replaces linear `down[]` scans and `spanDown()` with `Buckets`, running `allBox`/`rowBox` bounds and a monotonic `behindAt` cursor for backward wire placement.
  - `src/fit.ts` pre-indexes connections by endpoint in `fitComponents`.
  - `src/diagnostics.ts` indexes labels, bodies and wire segments in `Buckets` inside `checkLabelOverlaps` (resolving `suggestedLabelPos` in a post-pass so `suggestSide` never clobbers the outer query buffer), makes `auditSchematic` try `parseSchematic` once before falling back to `diagnoseSchematicStructured`, skips `scanComponentKinds` when `diagnoseSchematic` returns zero diagnostics, compacts `matchDiagnostic` rules and reuses `CONTAINERS` from `src/layout.ts`.
- **Router and parser hot paths do less work per wire and line.** `src/route.ts` unifies an exact 1-bend L-shot (`end === 3 - dir`, preserving `g`-tiebreak optimality) with the straight-shot fast path via `shoot()`, steps grid indices incrementally (`cell += step`) inside `mark()`, hoists `manDist`/`aimsAt`, skips stub key formatting when `point` equals `escape`, clears `seen` per unit and compacts `fLt` and `ptAt`. `src/parser.ts` skips redundant `contracts.set` calls on matching net contracts in `assignNets`, fast-paths zero-indent lines and aliases `Object.freeze` inside `freezeDocument`. On `darwin-arm64` (Node `v26.13.1`, official `benchmark.mjs` medians vs `1.6.0`), `dense-16x16-routing` drops from 2.908 ms to 2.200 ms (1.32×), `simple-rc` from 0.268 ms to 0.220 ms (1.22×), `maximum-512-components` from 1.160 ms to 1.010 ms (1.15×) and `contended-12-wire-bus` from 0.783 ms to 0.748 ms (1.05×). On warm extended fixtures, `bezier200` drops from 224.958 ms to 5.998 ms (37.5×), `labelOverlaps1000` from 120.939 ms to 3.623 ms (33.4×), `line1000` from 185.116 ms to 10.773 ms (17.2×), `fit100` from 16.184 ms to 3.988 ms (4.06×), `draft300` from 15.044 ms to 5.047 ms (2.98×), `audit-dense16` from 5.578 ms to 2.490 ms (2.24×), `bus12` from 0.734 ms to 0.467 ms (1.57×), `bus32` from 4.480 ms to 3.391 ms (1.32×), `grid10k` from 91.906 ms to 73.611 ms (1.25×) and `mesh16` from 6.287 ms to 5.245 ms (1.20×).
- **Registry deduplication and tiered chunk consolidation cut `dist/` and subpath sizes.**
  - `src/types.ts` packs word lists with `/* @__PURE__ */ w(...)` while keeping exact resolved tuple literals in `dist/types.d.ts`.
  - `src/math-label.ts` shares its frozen `MATH_SYMBOLS` map directly with `src/grammar.ts` (removing the duplicate 96-symbol table), and `src/grammar.ts` factors JSON Schema builders.
  - `src/format.ts` reuses `types.ts` kind arrays, `DASHED_REL` from `src/syntax.ts` and cached `SCHEMATIC_COMPONENT_SCHEMAS` defaults.
  - `src/symbols/` and `src/schema.ts` switch internal `only()` to space-separated strings (removing 18 per-parse array allocations), default `enumOption()` and `variant()` to `values[0]` and `'type'`, derive passive and electrical variant tables from `types.ts`, and replace small fixed `Set`s (`OR_FAMILY`, `INVERTING`, `DEPENDENT`, `MULTI_QUANTUM`) with direct checks.
  - `src/netlist.ts` reuses `unions()`, merges `kindById`/`nodeIdx`, and calls `definition(c).ports(c)` directly so `@schemd/core/netlist` no longer pulls in the layout chunk. `src/route-cache.ts` hosts the shared `EMPTY_ROUTING_REPORT` (re-exported with an explicit annotation in `src/layout.ts` so `route-cache.d.ts` stays pruned), and `src/limits.ts`, `src/placement.ts` and `src/renderer.ts` drop redundant `typeof` / `=== true` guards.
  - `scripts/build.mjs` adds Windows-safe tiered Rolldown `codeSplitting.groups` merging `route`, `layout`, `draft`, `fit`, `parser`, `route-cache` and `placement` into `_core.js` while keeping standalone subpaths (`types`, `schema`, `decompile`, `math-label`, `grammar`, `format`, `netlist`, `describe`) decoupled.

### Size

- **Every root, schema and opt-in subpath metric beats `1.6.0` across minified, gzip-9 and brotli-11 (all ceilings unchanged):**
  - Compiler bundle (`compileSchematic`): 123,775 B minified (−1,234 B), 41,769 B brotli-11 (−78 B; 215 B under the 41,984 B budget), 47,753 B gzip (−44 B; 375 B under the 48,128 B budget).
  - Package bundle (all public exports): 131,942 B minified (−1,578 B), 44,426 B brotli-11 (−101 B; 118 B under the 44,544 B budget), 50,866 B gzip (−40 B; 334 B under the 51,200 B budget).
  - Schema entry (`@schemd/core/schema`): 9,693 B minified (−571 B / −5.6%), 3,518 B brotli-11 (−127 B / −3.5%; 578 B under the 4,096 B budget), 4,016 B gzip (−48 B; 592 B under the 4,608 B budget).
- **Opt-in subpath sizes (`dist/`):**
  - `@schemd/core/grammar`: 8,461 B minified (−21.3%), 3,243 B gzip (−12.9%), 2,857 B brotli-11 (−11.7%).
  - `@schemd/core/diagnostics`: 10,627 B minified (−9.1%), 4,128 B gzip (−17 B), 3,650 B brotli-11 (−6 B).
  - `@schemd/core/format`: 6,850 B minified (−14.9%), 2,729 B gzip (−7.0%), 2,441 B brotli-11 (−7.5%).
  - `@schemd/core/schema`: 8,021 B minified (−5.2%), 3,278 B gzip (−3.5%), 2,886 B brotli-11 (−3.5%).
- **`dist/` drops from 41 files / 232,291 B to 39 files / 225,231 B (−7,060 B / −3.0%; JS: 21 files / 179,904 B, `.d.ts`: 18 files / 45,327 B)**, and the packed npm tarball (`schemd-core-1.6.1.tgz`) drops from 86,310 B packed / 246,297 B unpacked / 44 files to **84,726 B packed / 239,237 B unpacked / 42 files**.

### Verified

- **All 1,258 tests pass across 39 suites with 100% statement, branch, function and line coverage** (one assertion added in `tests/diagnostics-subpath.test.ts` covering `diagnoseSchematicStructured` on valid input). All 164 targeted mutants are killed (7 refactored target expressions updated in `scripts/mutation.mjs` without altering invariants), and 20,000 contract-fuzz cases hold.
- **All 270 corpus documents and 380 extended parity hashes remain byte-identical to `1.6.0`.** All 16 public entry points pass isolated consumer checks from `schemd-core-1.6.1.tgz` in Node, Bun and strict TypeScript.

## [1.6.0] - 2026-12-07

Three opt-in subpath entries expose the compiler's complete machine grammar, structured diagnostics with pure-geometry label-collision auditing, and deterministic DSL serialization and patching. None of the three is re-exported from `@schemd/core`, so the minified root compiler, package and schema bundles grow by **0 B**, warm compile latency is untouched and every document compiles to the exact same SVG bytes as under `1.5.1`. Also tightens the `subcircuit` header regex in `src/parser.ts` to eliminate polynomial whitespace backtracking flagged by CodeQL.

### Added

- **`@schemd/core/grammar` (`src/grammar.ts`) — parser-derived language specification and constrained-decoding grammars.** Exports `SCHEMATIC_GRAMMAR_VERSION`, `SCHEMATIC_MATH_COMMANDS` (all 96 built-in TeX-style math symbols, proven against `parseMathLabel`), `SCHEMATIC_MATH_WRAPPERS`, `SCHEMATIC_MATH_ESCAPES`, `SCHEMATIC_CURVE_KINDS`, `SCHEMATIC_FENCE_SCHEMA`, `SCHEMATIC_PLACEMENT_SCHEMA`, `SCHEMATIC_CONNECTION_SCHEMA`, the frozen `SCHEMATIC_LANGUAGE_DESCRIPTOR`, `buildSchemdEbnf()`, `buildSchemdGbnf()` (llama.cpp / constrained-decoding compatible), and `buildSchemdJsonSchema()` (Draft 2020-12 JSON IR schema).
- **`@schemd/core/diagnostics` (`src/diagnostics.ts`) — structured diagnostics, pure-geometry label-collision checks and single-call auditing.** Exports `SCHEMATIC_DIAGNOSTIC_SUBCODES` (36 fine-grained identifiers such as `overlap`, `wire-no-route`, `wire-against-body`, `invalid-port`, `sheet-too-large` and `placement-cycle`), `classifyDiagnostic(input, components?)` (strips `Line N: ` from `SchematicSyntaxError` and extracts typed `data` and an actionable `hint`), `diagnoseSchematicStructured(source, options?)` (never throws; scans declared kinds and IC pin options so `invalid-port` includes live `validPorts`), `checkLabelOverlaps(document, fence?)` (detects `label-label`, `label-component` and `label-wire` collisions using Arial glyph advances and routed traces, skips enclosing UML containers and computes a clear `suggestedLabelPos` side when one exists), and `auditSchematic(source, options?)` returning diagnostics, `sheet`, `netlist`, `rules`, `labelOverlaps`, `routing` and `placements` in one call.
- **`@schemd/core/format` (`src/format.ts`) — canonical AST formatting, placement freezing and surgical source edits.** Exports `formatSchematicNumber`, `formatSchematicColor`, `formatComponentDeclaration`, `formatConnectionDeclaration`, `formatSchematicDocument`, `materializePlacements(source, placements, options?)` (rewrites drafted declarations — and optionally relative relations with `includeRelative: true` — to explicit `at (x, y)` while leaving comments, indentation and `subcircuit` definitions intact), and `patchSchematicSource(source, edits)` supporting seven deterministic edit operations (`add-component`, `remove-component`, `move-component`, `set-label`, `set-option`, `add-connection`, `remove-connection`).

### Fixed

- **Linear-time `subcircuit` header matching (`src/parser.ts`):** Moved the optional leading `\s*` inside the optional parameter group (`(?:\s*\[(.*)\])?\s*\{$`) so inputs with repeated trailing spaces after `subcircuit <name>` fail in linear time instead of quadratic backtracking (resolving CodeQL's polynomial-regex alerts; +0 B minified, identical accepted language).

### Size

- **Existing root and schema bundles keep +0 B minified delta (all ceilings unchanged):**
  - Compiler bundle (`compileSchematic`): 125,009 B minified, 41,847 B brotli-11 (137 B under the 41,984 B budget), 47,797 B gzip (331 B under the 48,128 B budget).
  - Package bundle (all public exports): 133,520 B minified, 44,527 B brotli-11 (17 B under the 44,544 B budget), 50,906 B gzip (294 B under the 51,200 B budget).
  - Schema entry (`@schemd/core/schema`): 10,264 B minified, 3,645 B brotli-11, 4,064 B gzip (544 B under the 4,608 B budget).
- **Opt-in subpath sizes (`dist/`):**
  - `@schemd/core/grammar`: 10,756 B minified, 3,725 B gzip, 3,235 B brotli-11.
  - `@schemd/core/diagnostics`: 11,691 B minified, 4,145 B gzip, 3,656 B brotli-11.
  - `@schemd/core/format`: 8,050 B minified, 2,934 B gzip, 2,640 B brotli-11.
- **`dist/` moves from 32 files / 192,448 B to 41 files / 232,291 B** (`.d.ts`: 45,184 B), and the packed npm tarball (`schemd-core-1.6.0.tgz`) is **86,310 B packed / 246,297 B unpacked / 44 files** (vs 73,691 B / 205,303 B / 35 files in `1.5.1`; still 20.5% smaller unpacked than `1.5.0`).

### Verified

- **All 1,258 tests pass across 39 suites with 100% statement, branch, function and line coverage** (new suites: `tests/grammar.test.ts`, `tests/diagnostics-subpath.test.ts`, `tests/format.test.ts`). All 164 targeted mutants are killed (8 added across the three new modules), and 20,000 contract-fuzz cases hold.
- **All 270 corpus documents remain byte-identical to `1.5.1`.** All 16 public entry points pass isolated consumer checks from `schemd-core-1.6.0.tgz` in Node, Bun and strict TypeScript.

## [1.5.1] - 2026-12-07

Every document compiles to the same SVG bytes, routing report, source map and schema as under `1.5.0`, while warm compilation is 1.15× to 1.57× faster and the published npm tarball drops by a third.

### Changed

- **Router and spatial-index overhead is lower.** `src/route.ts` lowers the `Buckets` cell size to 128 units (`128_000` milli-units), reuses `ids` and `out` buffers across queries and skips sorting unless a caller requests deterministic ordering and results arrived out of order. Five per-cell `Uint8Array` grids pack into one `Uint16Array` (`sGrid`) and the `paid` flag packs into the low bit of `sCross`. Single-wire signal nets bypass tree-graph construction in `routeUnit` while preserving endpoint ordering and coinciding-pin semantics. Axis collection (`ensureAxes`) and per-unit obstacle metadata (`own`, `escapes`, `pins`) now initialize lazily, `estimate` is hoisted out of `searchWindow`, `searchWindow` is nested inside `search`, and `mark` locates segment ends via `lowerBound`. On `darwin-arm64` (Node `v26.13.1`, warm medians vs `1.5.0`), `grid10k` dropped from 115.121 ms to 73.382 ms (1.57×), `simple-rc` from 0.141 ms to 0.102 ms (1.38×), `comb512` from 13.451 ms to 9.791 ms (1.37×), `dense-16x16` from 2.233 ms to 1.644 ms (1.36×), `max512` from 0.757 ms to 0.597 ms (1.27×), `mesh16` from 5.250 ms to 4.133 ms (1.27×) and `bus-12` from 0.664 ms to 0.579 ms (1.15×).
- **Layout, parsing and rendering skip redundant passes and allocations.** `src/layout.ts` merges `solid` and `freePins` into `occupied` (keeping body-before-free-pin error precedence), filters vertical overlap directly inside `sweep`, reuses `preBodies`, `preList` and `byId` from `validateSchematicGeometry` (with fallbacks for partial caller maps), reuses `contactIdentities`'s terminal map and `unions().tie()`, defers horizontal/vertical sorting and flat `ends`/`allCrossings` maps until crossings exist, and hoists `room`. `src/syntax.ts` checks connection syntax first when `.` precedes `:` and merges direction and alignment loops. `src/parser.ts` skips nested-field freezing and trunk resolution when no declaration needs them. `src/renderer.ts` drops the redundant `BoundedSvgWriter` inside `renderSchematicSized`, encodes `MARKERS` as numeric tuples, adds single-slot `color` and `label` render caches, and removes the redundant `typeof` guard before `indexOf`. `src/draft.ts` replaces per-candidate crowding arrays with an early-exit integer `crowd()` helper, and `src/decompile.ts` caches per-attribute `RegExp` instances.
- **Registry derivation and explicit return annotations shrink `dist/`.** `src/schema.ts` derives zero-option UML pseudostate schemas from `UML_COMPONENT_KINDS`, `src/netlist.ts` derives `SCHEMATIC_RULE_CODES` from `SCHEMATIC_RULES`, `src/limits.ts` shares `normalizeSchematicFence`, and `scripts/build.mjs` tightens `.d.ts` whitespace compaction. Explicit public signatures on `classicalGateHeight`, `quantumGateDimensions`, `parseSchematicColor`, `bodyRect`, `labelRects` and `componentExtent` let the build prune 5 more internal `.d.ts` files (`dist/` goes from 37 files / 202,278 B to 32 files / 192,448 B, −9,830 B / −4.9%; `.d.ts` alone drops from 43,846 B to 36,500 B, −16.8%).
- **`CHANGELOG.md` is no longer packed into the npm tarball.** It remains at the repository root as the source of record for GitHub Releases and the website, and both links in `README.md` now point to its GitHub URL so offline readers inside `node_modules` still have a working reference. Removing the 94,795 B file stops install size from growing on every release and accounts for most of the unpacked footprint drop below.

### Size

- **All bundle budgets remain unchanged and green.** Minified bundles shrink while the router fast paths add a few dozen bytes of Brotli-11 entropy inside the existing ceilings:
  - Compiler bundle (`compileSchematic`): 125,009 B minified (−1,823 B vs `1.5.0`), 41,822 B brotli-11 (+49 B; 162 B under the 41,984 B budget), 47,795 B gzip (unchanged; 333 B under the 48,128 B budget).
  - Package bundle (all public exports): 133,520 B minified (−2,084 B vs `1.5.0`), 44,504 B brotli-11 (+21 B; 40 B under the 44,544 B budget), 50,903 B gzip (−89 B; 297 B under the 51,200 B budget).
  - Schema entry (`@schemd/core/schema`): 10,264 B minified (−650 B vs `1.5.0`), 3,645 B brotli-11 (−46 B), 4,064 B gzip (−63 B; 544 B under the 4,608 B budget).
- **Published npm tarball drops from 309,870 B to 205,303 B unpacked (−104,567 B, −33.7%; 41 to 35 files)** and from 109.9 kB to 73,691 B packed (−33.0%): −94,795 B from omitting `CHANGELOG.md` and −9,830 B from `dist/` compaction (+58 B net in `README.md` / `package.json`).

### Verified

- **All 1,245 tests pass across 36 suites with 100% statement, branch, function and line coverage** (one test added in `tests/route.test.ts` for coinciding pins on a single-wire signal net). All 156 targeted mutants are killed (20 refactored target expressions updated in `scripts/mutation.mjs` without altering invariants), and 20,000 contract-fuzz cases hold.
- **All 270 corpus documents, 7 benchmark fixtures and 300 seeded random circuits remain byte-identical to `1.5.0`.** All 13 public entry points pass isolated consumer checks from `schemd-core-1.5.1.tgz` in Node, Bun and strict TypeScript.

## [1.5.0] - 2026-12-06

Authors can now choose which component labels are drawn and which side they sit on, and math labels accept the full Greek alphabet, 35 more engineering and physics symbols, upright text wrappers and math spacing escapes. The compiler also clears quadratic and cubic bottlenecks in single-net tree routing, loop-wire search and T-junction detection while shipping a smaller `dist/` tree. Every document that leaves the new label options out compiles to the same bytes as under `1.4.0`.

### Added

- **Component label visibility and placement are now configurable.** `SchematicFence` and fenced `schemd` headers accept `labels` (`'both' | 'value' | 'id' | 'none'`), validated centrally by `normalizeSchematicLabels` and keyed into the route cache and signature hash. Every non-UML component also accepts per-part `labels` and `label-pos` (`'auto' | 'top' | 'bottom' | 'left' | 'right'`); UML kinds reject both options, and `@schemd/core/schema` lists them on all non-UML schemas. `SCHEMATIC_LABEL_MODES`, `SCHEMATIC_LABEL_POSITIONS`, `SchematicLabelMode` and `SchematicLabelPosition` are exported from `@schemd/core` and `@schemd/core/types`. Hidden labels skip text measurement, reserve no router obstacle space, shrink `bounds: 'auto'` sheets and emit no `<text>` elements.
- **Math labels cover the full Greek alphabet and 35 additional symbols.** The built-in symbol table grows from 23 to 96 commands: all 49 Greek commands (25 lowercase including `\varsigma` and 24 uppercase, skipping unassigned `U+03A2`, generated from Unicode code-point offsets rather than UTF-8 literals) plus `\varepsilon`, `\varphi`, `\ohm`, `\div`, `\mp`, `\circ`, `\degree`, `\leq`, `\geq`, `\ne`, `\approx`, `\propto`, `\equiv`, `\sim`, `\otimes`, `\dagger`, `\angle`, `\parallel`, `\perp`, `\partial`, `\nabla`, `\sum`, `\int`, `\prod`, `\neg`, `\land`, `\lor`, `\hbar`, `\ell`, `\to`, `\leftarrow`, `\leftrightarrow`, `\Rightarrow`, `\dots` and `\ldots`.
- **Math labels support upright text wrappers and spacing escapes.** `\text{...}`, `\mathrm{...}` and `\rm{...}` work inline and directly after `_` or `^` (such as `V_\text{in}` and `R_{\mathrm{th}}`), and `\,`, `\;`, `\:`, and `\ ` expand to spaces. The packed Arial advance table expands from 19 to 38 wide and narrow symbols stored as one-byte ASCII offsets (`charCode - 24`).

### Changed

- **Tree routing, loop-wire search and T-junction joins now run in O(E log E).** Single-net tree routing in `src/route.ts` uses dense integer vertex IDs, adjacency lists, a binary-searched descending frontier, an incremental connected-copper bounding box and axis-indexed meeting-terminal lookup. Loop-wire routing (`copperPaths`) replaces its O(E³) filter-and-set Dijkstra pass with O(E log E) graph construction, reused local typed arrays and binary min-heap Dijkstra preserving lexicographic tie-breaking. `facing()` now handles omnidirectional `junction` endpoints with shrunk interior segment checks, removing A* window searches on straight combs. In `src/layout.ts`, same-net T-junction join detection and foreign-net crossing detection share one binary-search sweep over sorted horizontals, and bridge-clearance checks scan sorted verticals in O(C log V). On `darwin-arm64` (Node `v26.13.1`, uncontended warm mean vs pre-pass `865ed19`), a 512-drop comb (`comb512`) dropped from 273.405 ms to 9.015 ms (30.3×), `comb256` from 69.486 ms to 5.068 ms (13.7×) and a 16×16 single-net mesh (`mesh16`) from 64.359 ms to 5.201 ms (12.4×). `simple-rc` fell from 0.123 ms to 0.094 ms and `max512` from 0.901 ms to 0.729 ms, while `bus-12` moved from 0.611 ms to 0.705 ms (+0.094 ms) from per-unit indexing setup.
- **Parsing, geometry and SVG serialization do less redundant work.** Strict parsing caches up to 128 parsed non-IC, non-UML `(kind, tail)` entries (returning shallow copies so downstream layout mutations never leak across documents), checks component kinds in O(1) via `isUmlKind` and `Object.hasOwn`, and uses an integer fast path for coordinates and `toMilli`. `Buckets` spatial hash keys use 31-bit SMIs, A* checks a straight-line finish fast path, `renderer.ts` tracks UTF-8 byte lengths per dynamic string without whole-SVG rescans, skips unused label width measurement (`measure = false`) during emission, and folds reusable-symbol collection into the main component render loop.
- **Shared text layout and compacted build artifacts shrink `dist/`.** `componentTextLayout` is the single source of truth shared by `componentTextAnchors`, `labelRects`, `componentExtent`, router obstacle clearance, `measureSheet` and `renderer.ts`. `scripts/build.mjs` prunes unreachable internal `.d.ts` files (from 27 to 20, 44 to 37 total files in `dist/`) and compacts declaration whitespace without touching string literals, trimming `dist/` from 209,354 B in `1.4.0` to 202,278 B (−7,076 B, −3.4%).

### Size

- **Compiler and package budgets rise by 1 KiB gzip and 1 KiB brotli-11 for label control and expanded math.** Minified bundles shrink slightly against `1.4.0` after internal helper deduplication, while compressed totals grow within the updated ceilings:
  - Compiler bundle (`compileSchematic`): 126,832 B minified (−576 B vs `1.4.0`), 41,773 B brotli-11 (211 B under the 41 KiB budget), 47,795 B gzip (333 B under the 47 KiB budget).
  - Package bundle (all public exports): 135,604 B minified (−395 B vs `1.4.0`), 44,483 B brotli-11 (61 B under the 43.5 KiB budget), 50,992 B gzip (208 B under the 50 KiB budget).
  - Schema entry (`@schemd/core/schema`): 10,914 B minified (+66 B vs `1.4.0`), 3,691 B brotli-11, 4,127 B gzip (481 B under the unchanged 4.5 KiB budget).

### Verified

- **All 1,244 tests pass across 36 suites with 100% statement, branch, function and line coverage.** All 156 targeted mutants are killed (8 added for label control and math commands), and 20,000 contract-fuzz cases hold.
- **All 270 corpus documents remain byte-identical to `1.4.0`.** The 7 warm benchmark fixtures also match byte-for-byte in SVG digest and routing report. All 13 public entry points pass isolated consumer checks from the packed `1.5.0` tarball in Node, Bun and strict TypeScript.

## [1.4.0] - 2026-12-01

A schemd document no longer has to state its canvas or the position of every part. The sheet can be measured from the drawing, and a part declared with no position is drafted from its wires. Both are opt-in by syntax. Every document that states its bounds and every position compiles to the same bytes as under `1.3.1`, although compilation is now 2× to 5× faster and the shipped package is more than 50% smaller.

### Added

- **The sheet can be measured from the drawing.** `parseSchematicFence`, `parseSchematic`, `renderSchematic`, `compileSchematic` and `snapshotSchematic` now accept `bounds: 'auto'` or omitted `bounds`. Wires then route on an open canvas, and the compiler computes the tightest integer `SchematicSheet` (`{ x, y, width, height }`) around all parts, labels, traces and wire labels, with `SCHEMATIC_SHEET_MARGIN` (24 units) on each side. `compileSchematic` now returns `sheet: SchematicSheet`.
- **A declaration may omit its coordinates.** `resistor:R1 "1 k" #amber` is now valid. A deterministic breadth-first lowering pass (`src/draft.ts`) derives each such position from the wires in source order, governed by `DRAFT_PIN_GAP`, `DRAFT_CLEARANCE`, `DRAFT_ORIGIN` and `DRAFT_BAND_WIDTH`. Relative placements that reference drafted parts are held back until drafting ends, and every derived coordinate is reported in `placements`.

### Changed

- **The shipped package is over 50% smaller, and `@schemd/core/schema` is 75% smaller.** `npm run build` now emits minified multi-entry ESM across all 13 `package.json` exports, with comment-stripped `.d.ts` declarations. Hence `dist/` drops by more than 53% against unminified `tsc` output, from about 446 KB to 209 KB. `describeComponentPorts` now validates options and derives the canonical ports on its own, without importing the symbol registry, so `@schemd/core/schema` shrinks from 16,574 B to 4,059 B gzip (−75.5%) and its budget is lowered from 16.5 KiB to 4.5 KiB gzip. The compiler and package gzip ceilings move from 44/47 KiB to 46/49 KiB (40/42.5 KiB brotli-11) to admit the measured sheet and the draft placement pass.
- **Compilation and routing are 2× to 5× faster.** This release reworks the orthogonal router. Its A* states are bit-packed as `(cell << 2) | dir` and held in reusable module-scoped typed arrays. Coordinate generation skips gaps, wide-window spatial queries run in O(1), crossing avoidance is pruned by `maxF`, collinear pins that face away from each other are routed with reverse A*, and the heap gains a single-slot bypass. Strict `parseSchematic` now scans with non-`d` fast regular expressions and rescans spans lazily when an error is found. Text width is measured on an ASCII fast path, `BoundedSvgWriter` writes through `TextEncoder.encodeInto`, and component SVG output is batched in 16 KiB chunks. On `darwin-arm64` (Node v26), `dense-16x16-routing` fell from 16.15 ms to about 3.1 ms (−80%), `maximum-512-components` from 3.11 ms to about 1.13 ms (−64%) and `contended-12-wire-bus` from 1.68 ms to about 0.87 ms (−48% to −53%). `simple-rc` went from 0.34 ms to 0.24 ms cold and 0.11 ms warm (−69%).

### Verified

- **All 1,233 tests pass with 100% statement, branch, function and line coverage.** All 148 targeted mutants are killed, and 20,000 contract-fuzz cases pass. Parity tests confirm the same bytes as `1.3.1` and PR #21 across all 94 kinds, variants, modes, golden fixtures, auto-canvas and draft cases, and 1,000 random circuits. The 13 public entry points pass their checks from the packed tarball, both in Node and in strict TypeScript.

## [1.3.1] - 2026-10-26

### Fixed

- **A battery was drawn the wrong way round.** The long plate marks a battery's positive terminal, but the symbol drew it beside the `negative` port, so every battery showed the opposite polarity to the one its terminals carry, in every orientation. A reader following the drawing would connect it backwards. The two plates have changed places, so the long plate now sits on `positive`. Only the drawing changes: both plates keep their extents, so bounds, ports and routes are untouched. Of the 270 corpus documents, only `variant/source/battery` draws different bytes, and its layout and diagnostics digest is unchanged. Found by the CircuiTikZ converter ([schemd/circuitikz#2](https://github.com/schemd/circuitikz/issues/2)).

- **Source polarity marks pointed at neither terminal.** The `+` and `−` of `voltage-dc`, `vcvs` and `ccvs` were stacked across the terminal axis, and the arrow of `current-dc`, `vccs` and `cccs` pointed across it, so in no orientation did the drawing say which terminal was positive or which way the source drives. The `+` now sits beside `positive` and the `−` beside `negative`, drawn upright in every orientation, outside the shared rotated symbol. The arrow lies along the axis and points at `negative`: following SPICE (ngspice manual, section 4.1), positive current flows from `positive`, through the source, to `negative`. This convention is now written beside the source ports, and `in` and `out` remain aliases of `negative` and `positive`. Ports, control ports, bounds and routes are unchanged. Of the 270 corpus documents, 12 draw different bytes (the source variants and orientations, and the diagrams that use the default `voltage-dc`), and none of their layout and diagnostics digests moves ([#12](https://github.com/schemd/core/issues/12)).

### Verified

- **A test measures the plate against the port.** In each of the four orientations, it checks that the long plate points the same way as the `positive` terminal, reading both from the compiled output. A new mutant puts the plates back, and 130 of 130 mutants are killed.

- **A test measures each polarity mark against its terminal.** For all six source types, in all four orientations and all three output modes, it reads the `+` and `−` and the arrow from the compiled output and checks them against the `positive` and `negative` ports. One document holds every orientation, so the marks are checked through the reused symbol. The same test pins the ports, the `in`/`out` aliases, the control ports, the obstacle bounds, the netlist and the route start. Three new mutants reverse the arrow, move the `+` and drop the signs from `ccvs`.

## [1.3.0] - 2026-10-25

1.3 states what every component kind accepts, as data. Nothing about compiling changes: the 270-document corpus is byte-identical to 1.2.0, and the compile path and the package entry are the same bytes.

### Added

- **`@schemd/core/schema` describes every kind's options.** An editor that wanted to list what `ground` or `mux` accepts had to read the parser or copy a table by hand, and a copied table drifts. `SCHEMATIC_COMPONENT_SCHEMAS` gives each of the compiler's kinds its family and its options, each with a type and what that type allows:
  - `enum`, with its values and default;
  - `integer` or `number`, with its range, its default, and any default that depends on the kind's `type` (a full adder's three inputs, a demultiplexer's two outputs);
  - `text`, with its length bounds;
  - `pins`, with the most pins per side, the pattern a pin name must match and the names it may not take;
  - `rows`, with the most rows and the longest row.

  A kind that needs one of several options says so in `requiresOneOf` (an IC needs a pin on some side), and pairs that cannot appear together are listed in `conflicts` (`fit` and `orientation`).

- **`describeComponentPorts(kind, options)` lists a part's canonical terminals.** Ports depend on options, such as a gate's `inputs` or a switch's `type`, so they are asked of the parser and never listed by hand. A bad option throws the parser's own `SchematicSyntaxError`, without a line, since there is no document.

### Verified

- **The schema is proved against the parser, kind by kind and option by option.** For every kind, `tests/schema.test.ts` checks four things. Each declared value compiles, and each value just past a declared bound fails. An option the kind does not declare fails too. Finally, a declared default draws the same figure as leaving the option out. Drafting the schema, the suite caught one wrong claim before release: an empty `operator`, `parameter`, `phase` or `matrix` is accepted, so their minimum length is 0.
- **100% coverage over 1,186 tests, and 129 of 129 mutants are killed.** Seven new mutants cover the schema: a swap's zero default controls, a buffer's fixed counts, a full adder's default, a stereotype's minimum length, an IC's required pin, ports following their options, and a ports error carrying no line.

### Size

- **The compile path and the package entry are unchanged**, at 44,637 B and 47,717 B gzip. The schema is a separate entry at 16,465 B gzip and 14,565 B brotli-11, budgeted at 16.5 KiB and 14.5 KiB. Nearly all of it is the symbol registry that `describeComponentPorts` asks.

## [1.2.0] - 2026-10-25

1.2 lets a part be declared without a label. Every 1.1 document compiles to the same bytes: the 270-document corpus is byte-identical to 1.1.0.

### Added

- **The quoted label is optional.** `resistor:R1 at (240, 80) #amber` and `junction:J1 right-of R1 by 100 #slate` are now declarations; before, a part needed a label, so authors and tools repeated the ID (`junction:J1 "J1"`) and the designator was drawn twice. A part without a label draws its designator alone:
  - no label row is drawn, and the router no longer keeps wires clear of one;
  - its accessible name in `full` mode is `R1, resistor, fixed`, without an empty field;
  - its AST and netlist `label` is the empty string, and `describeSchematic` names it by its ID;
  - `parseSchematicSvg` reads it back without a label, and the recovered source recompiles to the same parts.

  An empty quoted label, `""`, is still rejected. Requested for the CircuiTikZ converter ([schemd/circuitikz#2](https://github.com/schemd/circuitikz/issues/2)), which has no label to give a part the TeX left unlabelled.

### Size

- **44,637 B gzip and 38,843 B brotli-11 for the compile path, 35 B over 1.1.0**, within the 1.1 budgets.

### Verified

- **100% statement, branch, function and line coverage over 703 tests**, 9 of them on unlabelled parts.
- **122 of 122 mutants are killed.** Seven are new: each declaration form accepting no label, the empty default, the omitted label row, the accessible name, the router obstacle, and the decompiler.
- The scanner's equivalence test now specifies the optional label, and checks the scanner against it over 40,000 generated lines.
- The contract fuzzer held over 20,000 cases.

## [1.1.0] - 2026-10-24

1.1 lets a part take its height from its wires. Every 1.0 document compiles to the same bytes: the 270-document corpus is byte-identical to 1.0.2, and fitting happens only where a document asks for it.

### Added

- **`fit=wires` lines a part's terminals up with the wires that reach them.** A block with several terminals on a side has a fixed pitch, so wires bent to meet it: two qubit rails 120 units apart jogged in to a CNOT whose rails are 18 apart, and out again, and three Hadamard outputs fed an oracle block through two 100-unit detours. On a part declared `fit=wires`, each terminal takes the height of the terminal wired to it, the part is centred between them, and a block's body grows to hold them, so the wires arrive straight. Across the Bell, teleportation, Grover, error-correction and phase-kickback circuits on the schemd site, 20 bends and 13 diagonal wire segments become none.
  - Multi-qubit gates (`cnot`, `cz`, `cphase`, `toffoli`, `controlled`, `swap`, `barrier`, `delay`) fit one rail per qubit, from its input's wire or, when that is unwired, its output's. Rails may come in any order, so a CNOT whose control sits below its target needs no special syntax, and its two vertical terminals face away from each other either way.
  - ICs and digital blocks fit their left and right terminals, each side in its declared order; top and bottom terminals keep their places along the body. The body never shrinks below its usual height.
  - A terminal with no wire is spaced from its wired neighbours at the part's usual pitch; a part with nothing wired to those terminals keeps its usual shape. A terminal wired to several parts follows the nearest, then the higher, then the one first by name.
  - Fitted parts settle left to right, then top to bottom, then by id, and each reads only the parts settled before it — so a chain of CNOTs fits from its first gate, and the drawing never depends on the order the lines were written in.
  - A fit that cannot be made is reported with the height that would allow it: `U1 cannot line up q with its wire: it arrives 10 units below p's, and pins need at least 16. Move the wire on q to y >= 216, or remove fit=wires.` Terminals must be at least 16 units apart, and a block's must arrive in the order its pins are declared.
  - `fit=wires` cannot be combined with `orientation`, and is rejected on parts with one terminal per side.
  - The AST records the result: `rails` on a fitted quantum gate, `rows` on a fitted block, as offsets from the part's centre. `full`-mode markup carries `data-fit`, and `parseSchematicSvg` reads it back as `[fit=wires]`.
- **An alignment can line up a terminal rather than a centre.** `aligned-y with H2.out at in2` places a part so that its own `in2` sits level with `H2.out`; `aligned-x … at PORT` does the same across. The terminal is folded to its canonical name, so `at out` on a gate is recorded as `out1`, and one the part does not have is reported: `R1 has no terminal named nowhere to line up with G1. Name one of R1's terminals, or remove at nowhere to align its centre.` `SchematicPlacementRelation.at` carries it.

### Fixed

- **A repeated connection between junction ends no longer crashes the compiler.** When a net's copper ran straight through a junction part and the same two ends were connected again, the router looked for that junction among the ends of the copper's pieces, found nothing, and threw a `TypeError` — a valid document breaking the promise that only `SchematicSyntaxError` escapes. The junction is now a node of the copper it sits on, and the repeat is drawn along that copper. Found by the property search below, over 3,000 dense seeds; present since 1.0.
- **The vertical terminal on a multi-track gate's lowest rail faces down.** Every control and target terminal of `cz`, `cphase`, `toffoli`, `controlled` and `swap` faced up, so a wire to the one on the lowest rail ran through each terminal above it — `target2` of a swap through `target1`. A CNOT's target already faced down. This changes that terminal's `normal` in `resolvePortGeometry`, the one terminal geometry that differs from the recorded 0.8 fixture besides those listed for 1.0; no corpus document wires one.

### Size

- **44,602 B gzip and 38,793 B brotli-11 for the compile path, 1,837 B over 1.0.2.** About 1,450 B is the code of fitting, terminal alignment and the two fixes above, and 386 B the seven new diagnostics, measured by stubbing them. `fit` is an option every kind's parser reads and fitting runs in `parseSchematic`, so it cannot tree-shake out. The budgets rise to 44 KiB gzip and 38.5 KiB brotli-11 for the compile path and 47 KiB and 41 KiB for the package.

### Verified

- **100% statement, branch, function and line coverage over 694 tests**, 34 of them on fitting and alignment.
- **115 of 115 mutants are killed.** Thirteen are new: a fitted part reading a part still to fit, the nearest-partner and higher-partner tie-breaks, a rail preferring its input's wire, the fill direction before the first wired terminal, both least-gap boundaries, centring, the body's floor, terminal alignment, rail-keyed symbol sharing, and the copper-graph node.
- **The layout property search runs with fitted parts.** Its fixed sample now includes fitted CNOTs, swaps, ICs and muxes. Across 5,000 sparse and 3,000 dense fitted seeds the drawings keep every invariant; the search found the swap and CNOT terminal facings above, which are fixed. It also stopped flagging a net's own wires passing through its own junction part — the meeting point 1.0.2 made legal — which its fixed sample had never reached.
- **The contract fuzzer starts from fitted documents too.** 200,000 cases, including mutations of a fitted CNOT chain and a fitted block with terminal alignment, found no contract violation.
- The corpus is byte-identical to 1.0.2.

### Known limitations

- **Placement measures a fitted part at its unfitted size.** Relative placement runs before fitting, so a part placed beside or against a fitted one is measured from its usual shape. Place neighbours of a fitted part with `at (x, y)`, or leave room for it to grow.
- **Two wires of one net can occasionally overlap on one run.** The wider property search found it at two of 8,000 unfitted seeds — once for two connections joined only by a shared `net=` name, once for three wires reaching one capacitor's pin — and 1.0.2 draws both the same. The drawing still connects what it should.

## [1.0.2] - 2026-10-18

### Fixed

- **A part placed against a declaration that failed is no longer told that declaration does not exist.** When a declaration's own line failed — an unknown option, say — anything placed relative to it was reported as referencing a part "the document never declares", which sent the author to a line that was fine. It is now left unplaced without a second diagnostic, as 1.0 already did for everything that depends on a failed placement. `resolvePlacements` takes the ids that already failed as an optional fifth argument. Found while writing the 1.0 documentation's diagnostics page.
- **A broken placement no longer hides a mistyped terminal elsewhere.** `diagnoseSchematic` stopped as soon as any relative placement failed, so a connection to a terminal that does not exist went unreported until the placement was fixed. Connections are now checked either way — a terminal's name depends on its part's kind, never on where it sits — and geometry and routing still wait for a document whose declarations are sound.
- **A connection to a junction that its net's copper already runs through follows that copper.** When an earlier wire of the net passed straight through a junction's dot, a later connection to that junction was routed toward a point the copper already touched, and could draw a small detour loop beside the dot. The junction now counts as joined, so the connection is drawn along the existing copper and adds no ink. Found by layout fuzzing over 40,000 random documents; the 270-document corpus draws byte-identically.

### Added

- **`scripts/fuzz.mjs`, a mutation fuzzer for the compiler's contract,** run in CI and by `release:check` as `test:fuzz:contract`. It breaks real documents the way an editor does mid-keystroke and checks every result: `compileSchematic` throws nothing but `SchematicSyntaxError`, `diagnoseSchematic` never throws and keeps every column range inside its line, the two agree on whether a document compiles, and a compiled document is deterministic, balanced, finite, and netlists cleanly. 840,000 cases found no contract violation.

## [1.0.1] - 2026-10-17

No changes from 1.0.0. This version was tagged before the fixes meant for it were merged, so its package is 1.0.0's code under a new version number; those fixes shipped as 1.0.2. Upgrading from 1.0.0 to 1.0.1 changes nothing.

## [1.0.0] - 2026-10-17

1.0 is a rebuild of the compiler's core behind the same language and the same API. The language is read exactly as before — the 0.8 declaration patterns are the front end — and of the corpus's 54 rejections under 0.8, 52 are byte-identical in 1.0. Drawings change, because the router is new, and three corpus documents change outcome; each is listed under _Changed_.

### Changed

- **Wires are routed by net, and a multi-terminal net is always a tree.** Connections that share a terminal are grown as one tree: the first runs terminal to terminal, every later one leaves the nearest copper the net already has, and every junction gets a dot. A junction is held two pitches off any pin, and a tree never meets four ways at one point. `trunk` is still parsed, validated and recorded as `connection.trunk`, but the drawing no longer depends on it — a net without it is drawn the same tree. A connection whose joining end carries a marker keeps its full terminal-to-terminal path, so an arrowhead never lands on a junction.
- **Routing is one lattice search per net, with negotiated congestion.** Wires live on a lattice of channel-pitch lines plus the coordinates that matter — obstacle edges, pins and escape points — and each search builds only its own window. Every net is routed once in an order derived from geometry, never declaration order, with contact between nets forbidden; most documents finish there. A net that cannot be placed that way is placed at a price, and the router negotiates: the nets in contact are torn up and rerouted with the price raised and a history cost on every location contested before (PathFinder, McMurchie & Ebeling 1995). Every cost is an integer, so the result is exact and identical on every engine. `routing.attempts` counts negotiation rounds and `routing.rippedUp` the wires torn up in them; `routingAttempts: 1` forbids contact outright. The per-connection router, its reorder and rip-up rescue, and bundle nudging are gone, so `routing.nudged` is always `false`.
- **Wires are drawn the way a draughtsman would.** A wire leaves its pin along the pin's axis and arrives along the target's, turning beside the obstacle rather than at the pin; it keeps clearance from component text and from every component, its own included, wherever there is room; it never passes through a pin nothing is wired to; and it never backs over its own stub. A pin whose exit runs through its own text leaves straight through it and turns only beyond it.
- **Bridges are drawn on vertical runs.** Where an orthogonal wire's vertical run crosses another net, the vertical run carries the arc; horizontal runs stay straight. An arc beside a neighbouring net's parallel wire shrinks to half the gap rather than bulging into it.
- **Geometry is integer milli-units throughout.** Coordinates are stored and compared as integers, rounding is symmetric about zero, orientation tests fall back to exact BigInt products past 2²⁶, and numbers are formatted from their digits. Public geometry is therefore exact to three decimals — a terminal 0.8 reported at `489.3333333333333` is `489.333` — and no corpus trace has a fractional coordinate (five 0.8 documents did).
- **`reset.out1` addresses the reset's output.** 0.8 resolved it to the input terminal. Every other spelling of every terminal on 175 kinds and variants resolves exactly as in 0.8, checked against a fixture recorded from the 0.8.0 build.
- **A line or Bézier wire through another component's terminal is rejected.** It would read as a connection: `Bézier route passes through R16.in, which it does not connect; use an orthogonal route or move R16.` One corpus document 0.8 compiled is now rejected for this, and one 0.8 rejected for a crossing now reports this instead. A third, which 0.8 rejected because an orthogonal wire crossed a drawn one, now compiles: the orthogonal wire is routed around it.
- **Wires written to a junction part meet at it.** A junction's node was treated like any pin, with a lead pointing left and a ring no branch could enter, so only one wire reached it, the rest tapped that one nearby with dots of their own, and an amplifier's feedback divider drawn through two junctions could not be routed at all. A junction now has no lead: its wires leave the node in any direction, straight, and its dot keeps out every other net. Its designator and label sit up and to the right of the dot, start-aligned, clear of all four exits; `componentTextAnchors` reports that position as `textX`. A junction part is the one place four wires may meet, because the author put it there; a fifth joins its net's copper beside it rather than failing. Whatever is placed relative to a junction lands exactly where it did, because placement still measures from its centred text rows.
- **A wire crossing its own net is dotted.** Two traces of one net that cross are one node, so the crossing carries a junction dot rather than reading as two wires passing; `RoutedConnection.joins` lists the points. A connection both of whose ends are already on its net's tree — a loop, or the same connection written twice — is drawn along the copper the net already has, and copper drawn twice on one row is bridged once.
- **Another net's lead is contact.** A wire may not cross a pin's lead anywhere along it, since a crossing beside a pin reads as wired to it; entering the net's own copper away from the joint is charged as a crossing, so a wire never runs through a pin of its own net to reach the tree; and a bridge stops a whole unit short of a junction on its run, so the dot always sits on copper.
- **Leads that cannot be routed are named.** Two nets whose leads touch: `A.out and B.in sit too close to route apart as separate nets: the wires leaving them would touch. Move one of them away, or join them with a shared net.` A lead running into another body: `C1.out1 sits against C2: the wire leaving it would run straight through C2. Move one of them away.` A lead running into a terminal nothing is wired to: `C2.out1 sits against C1.B, which nothing is wired to: the wire leaving C2.out1 would read as joined to it. Move one of them away, or wire C1.B.` Each was reported as a routing failure, or not at all.
- **Two connectors between the same sides are drawn apart**, and the drawing does not depend on which was written first: connections the router cannot tell apart by geometry are ordered by their endpoints, never by source position.
- **Text is measured, not estimated.** Label widths come from Arial's advance widths, which Helvetica, Liberation Sans and Arimo share, and the SVG names that stack as its default font. The worst deviation from the rendered width across the component vocabulary is 1.5%, from up to 44% under the 0.x per-character cell. Text is compressed with `textLength` only when it would overflow its space and is never stretched; designators and labels carry none. `mathLabelTextWidth` measures the same way, its `cellAdvance` read as a font size of `cellAdvance × 12 / 7`.
- **Every terminal of a digital block has a slot of its own.** 0.8 drew distinct terminals at one point: a flip-flop's `j` and `k`, `q` and `nq`, `preset` and `clear`; a mux's `select` and `enable`; a register's or counter's `clock` and `enable`; a comparator's `gt`, `eq` and `lt`. Data inputs sit on the left, outputs on the right, clock, enable and select below, preset and clear above, and every terminal has a lead drawn to it; a tristate buffer's enable lead now reaches its pin. A register enumerates the `in2`, `in3` and `out2` terminals 0.8 drew but did not list. **Breaking:** a flip-flop accepts only its own variant's letters — `j` on a D flip-flop is rejected, where 0.8 drew it on the first input.
- **Placement reports every broken relation.** Each is reported once, at the column of the reference at fault; each independent cycle is reported once, at its first stuck line; nothing placed against a broken declaration is blamed again. `resolvePlacements` takes an optional reporter and still throws the first problem without one. Placement arithmetic is in integer milli-units, so a relation and its mirror image land exactly opposite each other.

### Added

- **`diagnoseSchematic(source, fence)` reports every problem in a document at once**, in source order, each with its line and, where the compiler knows it, the column range of the token at fault. A declaration that fails does not cascade into the lines that use it, and placement, geometry and routing run only on a document whose declarations are sound. It returns `SchematicSourceDiagnostic[]` — `{ code, message, line?, column?, endColumn?, severity }` — and throws only for arguments that are not a document. `SchematicSyntaxError` carries the same `column`, `endColumn` and `code`; `SCHEMATIC_DIAGNOSTIC_CODES` lists the codes.
- A line rewritten by a sub-circuit parameter carries no column, since its columns would point at text the author never wrote.
- `RoutedConnection.joins`: where an orthogonal trace crosses another trace of its own net away from a junction.
- `\langle`, `\rangle` and `\oplus` in labels, so `|0\rangle` renders as the ket it reads as rather than as the command's text. They are measured like every other symbol.
- `ComponentTextAnchors.textX`: where a component's text rows start when they sit beside it rather than centred above and below it.

### Performance

- **A contended twelve-wire reversal bus compiles in 1.48 ms, from 16.6 ms.** It routes in the first pass. The search bound counts the bends a pin's facing makes unavoidable, which is exact in open space.
- **Compilation stays linear in document size.** A uniform-grid index over obstacles, wires and labels means a search reads only its window: 10,000 components compile in 0.27 s.
- Dense 16×16 routing is slower — 15.2 ms from 4.1 — because every one of its 32 targets sits on the far side of a tightly packed column of parts, and wrapping each one with clearance is real work on a finer lattice. Simple documents cost about 0.38 ms, from 0.22. Warm medians on one machine; run `bun run benchmark` on yours.

### Size

- **42,679 B gzip and 37,170 B brotli-11 for the compile path, 4.5 KiB over 0.8.** The rebuild deleted the old router, its rescue paths and the parallel per-kind switches, and replaced the 0.x declaration patterns' hand-maintained consumers with the patterns themselves under the `d` flag, which report token columns for free. It paid for routing by net, negotiation, the spatial index, exact geometry, draughting rules and the diagnostics model (40,666 B); then 669 B for measured text and complete placement diagnostics, and 1,344 B for the layout defects the property search below found and for junction parts. The budgets rise to 42 KiB gzip and 36.5 KiB brotli-11 for the compile path and 45 KiB and 39 KiB for the package. The size gate now measures brotli-11 beside gzip.

### Verified

- **100% statement, branch, function and line coverage over 654 tests**, including a router suite that proves negotiation converges, a differential test that the declaration front end classifies 40,000 generated lines exactly as the 0.8 patterns did, and the 0.8 port-resolution fixture.
- **A property search over random layouts.** Seeded documents — up to eleven parts of every family, wired at random, sparse and dense — are compiled and every drawing is checked for wires that end off their pin, run through a body or a free pin, touch another net, cross their own net without a dot, or are drawn over each other, for junctions on nothing, and for a drawing that changes when the declarations are shuffled. Each defect it found is fixed with a regression test from the minimised layout, and `tests/layout-properties.test.ts` keeps a fixed sample in the suite. Across 5,000 sparse and 3,000 dense seeds, what remains is the two limitations listed below.
- **99 of 99 mutants are killed.** Seventy-five are new, aimed at the 1.0 core. Each that survived its first run became a test: layouts found by search where a tree would meet four ways, where a rerouted tree would branch from its own torn-up copper, where a wire would run through another net's pin, and where a wire would back over its own stub.
- The corpus is re-recorded for 1.0. Of its 54 rejections under 0.8, 52 keep their exact message and line.

### Known limitations

- **Text is placed without regard to its neighbours.** A label sits at its component's fixed anchor, so on a crowded sheet it can overlap another part or a wire, and a wire that must clear text may take a long way round a label sitting in a narrow channel. Space parts by at least a label's width.
- **Several arrowed wires converging on one pin can meet four ways there.** An arrowhead never lands on a junction, so each arrowed connection keeps its own terminal-to-terminal path; when three or more arrive at one pin they share its final run. Join them at a junction part, or move the arrowheads to the far ends.
- Widths are measured for the Arial stack. A page whose CSS sets a wider face on the SVG will see labels overrun the space measured for them.

## [0.8.0] - 2026-10-16

### Added

- **`trunk` draws a multi-terminal net as a tree.** A net reaching four terminals used to be three wires that each ran back to the shared pin — stacked on one another where the router reused a channel, and meeting at T-junctions with no dot, which a reader cannot tell from a crossing. Mark a connection `[ortho trunk]` and it leaves the nearest copper its net already has instead of its own terminal, with a junction dot where it joins. Every point on a net is the same electrical node, so the netlist, `verifyNetlist`, `describeSchematic` and the source map are unchanged; only the drawing is.
- **Which end joins the net is decided by the source text.** A branch needs exactly one terminal already wired by a connection declared above it; that end becomes a tap and the other is the terminal the branch reaches. So `VIN.positive -> R3.in [ortho trunk]` fans out from VIN's copper, and `R2.out -> J.node [ortho trunk]` fans in to J's. The parser records the answer as `connection.trunk` (`'from'` or `'to'`) and refuses, with the line, a branch with neither or both ends wired, one on a `line`, `bezier` or UML connector, and a marker on the end that joins the net — there is no terminal there for it to sit on.
- **The tree is the sequential Steiner approximation, not an optimal one.** Each branch taps the closest point of the copper placed so far to its own escape point, held two channel pitches off any terminal so its dot cannot crowd the terminal's, and prefers a clean L leaving the trunk perpendicular over the router's midpoint dogleg. The junction is drawn where the branch actually leaves the net: one that sets off along a wire before turning has its dot at the turn. Candidates are tried nearest first with ties in route-then-segment order, so the tree is a function of the document. Under rip-up a branch placed before anything else on its net routes from its terminal, which is a legal drawing of the same connectivity.
- `full` mode stamps `data-wire-trunk="from|to"` on a branch's group, and `parseSchematicSvg` reads it back as `trunk: true` and writes `trunk` into recovered source, which recompiles to the same wires.
- A document containing a branch is never laid out as a bundle: a branch's shape is decided by the copper it taps, which a bundle placed as one set does not have.
- **Sub-circuits: a block written once and placed many times.** `subcircuit NAME [parameters] { … }` holds ordinary declarations; `NAME:ID at (x, y) [name=value]` places a copy. Inside a block, `expose TERMINAL = PART.port` names the terminals the outside may use, and `{{name}}` is replaced by a parameter anywhere on a line — labels, colours, options. Parameters may declare a default, and one declared without a default must be set by every instance. Instances nest; a block that contains itself, directly or through others, is refused and the chain is named.
- **It lowers to declarations the compiler already understands**, the way relative placement does, so no later pass changed. Each inner id is prefixed with its instance and an underscore — `U1` places `RT` as `U1_RT` — absolute coordinates are offset by the instance's position, relative placements are re-pointed at the prefixed ids, and `U1.mid` in a connection or a relation outside resolves through every level of nesting to the terminal `expose mid` named. A test parses an instance and the hand-flattened declarations it stands for and requires the same document.
- Copied declarations keep the line of the definition line that wrote them, so a diagnostic about a body declaration points at the declaration, and `sourceMap` maps every copy of `RT` to the one line that declares it. A body can reach only its own parts: an id inside it is always prefixed, so a reference out of the block names a part that does not exist.
- **Expansion is held to the `sourceCharacters` budget.** An instance is shorthand for the declarations it stands for, and without a ceiling three levels of eight instances would turn fourteen lines into 512 parts — nesting is otherwise an unbounded amplifier. A document that defines no sub-circuit skips the pass after one scan of its lines.
- Twenty-one diagnostics cover what can go wrong in a block: a definition inside another, a name that would shadow a built-in kind, a duplicate or unclosed or never-placed definition, an instance written with a label or colour, an unknown, missing, repeated or valueless parameter, an unclosed quote, an unknown `{{placeholder}}`, `expose` outside a block or repeated, a terminal an instance does not expose (with the ones it does), a relation measured from an instance rather than one of its terminals, an id shared by an instance and a part, and an expansion over budget.
- `parseSchematicSvg` recovers the flattened drawing; it has no way to tell which parts came from a block.

### Performance

- **The sparse router prices each grid edge once per route.** A profile of a thirteen-wire bus put 57% of compile time in `indexedSegmentCollision` and `wireSegmentCost`, and most of those calls asked a question already answered: the search reaches an edge from both of its cells, and from each cell once per arrival direction, while the obstacles and placed wires it is priced against stay fixed for the whole search. The arena now keeps one price per undirected edge under the same generation stamp as its score columns, so a fresh route still costs one integer increment. Reversal buses compile 1.42–1.57× faster: twelve wires in 18.3 ms from 27.5, thirty-two in 61.0 ms from 86.4. Dense 16×16 routing never reaches the sparse search and is unchanged.
- An edge is always priced from its west or north end, so its price cannot depend on which side reached it first. Both predicates are symmetric on an axis-aligned span — each reads only the span's extent, and the contact test's collinear branch reduces to one exact product when either delta is zero — and the change is byte-identical across all 261 corpus documents and eight further reversal-bus and dense-grid stress documents. It costs 127 B gzip.

### Verified

- Seven mutants join the kill gate for trunks: a branch taps only its own net, a junction is held off the terminals of the wire it taps, a junction slides to where the branch leaves the net, a branch tries a clean L before the general search, an L that sets off along copper is passed over, a document with a branch is never laid out as a bundle, and a branch joins the net at the end wired above it. The first and sixth survived the suite as first written — a tap on a foreign net is already illegal by the contact rule, and the first bundle fixture failed for reasons of its own — and were killed by fixtures built to separate them: eight foreign wires nearer than the trunk, which would spend every tap attempt, and a thirteen-wire bus whose branch happens to fit the bundle's shape.
- The pre-existing mutant `a mixed-curve bundle is never nudged` targets the guard trunks extended, and was re-pointed at the new line rather than retired.
- Trunks and sub-circuits are opt-in, and all 261 corpus documents are byte-identical. The corpus grows to 270 with nine documents for them — a fan-out in every output mode, a fan-in, a placed pair and a nested pair of blocks, and three that must be rejected — recorded after both features were added, so no earlier digest moved.
- Six mutants join the kill gate for sub-circuits: copied coordinates are offset by the instance position, nested offsets compose, an instance parameter overrides the default, a sub-circuit cannot contain itself, expansion is held to the source character budget, and an exposed terminal resolves through every level of nesting.
- **Sixty-one of sixty-one mutants are killed.**
- Three mutants join the kill gate for the edge cache: a price must not survive into the next route, an edge must be keyed by its axis as well as its cell, and an edge must be keyed by its west or north cell rather than by whichever cell reached it. A test pins the SVG digests of the eight- and twelve-wire buses recorded from the uncached router.

## [0.7.0] - 2026-08-01

### Added

- **A reversal bus routes at thirty-two wires, up from twelve.** When rip-up spends its whole budget the traces are no longer retried again in a different order — the bundle is laid out as a set. Every trace takes the same five-segment dogleg and they differ only in where each turns: rank decides an outbound column stepping inward from the source, an inbound column stepping inward from the target, and a row through the middle band. Assignment is made for the bundle at once, which is the thing reordering structurally cannot do.
- `routing.nudged` reports whether a document needed that path. False for everything that routed greedily, which is every document that compiled before this release.
- **It is a rescue, not a replacement.** It runs only after the retry budget is exhausted, so a document that compiles today reaches the same routes through the same code — all 261 corpus drawings are byte-identical. It requires a bundle that is entirely orthogonal, and it verifies every trace against the same obstacle and contact predicates the greedy router uses; if any check fails the bundle is abandoned and the original diagnostic stands. `routingAttempts: 1` still withholds it entirely, because a budget of one has nothing to exhaust and that setting is documented as restoring pre-0.5 routing exactly.

### Fixed

- **Corrects a documented claim.** 0.5.0 recorded thirteen wires as "a limit of the channel model rather than of declaration order", on the evidence that twenty thousand declaration orders failed to route one. The measurement was sound; the conclusion was not. Reordering decides which trace chooses first, and in a greedy pass somebody always chooses first, so no permutation reaches a layout in which no trace takes the middle channel — the search was evidence about ordering, not about the model. The same fence at the same twelve-unit pitch holds thirty-two wires. The README and the 0.5.0 entry are corrected in place.

### Performance

- **The SVG writer encodes instead of counting.** `BoundedSvgWriter` measured each fragment with a hand-written scan over every code unit and then stored the fragment again as a string; on a 512-component document that scan alone was 1.23 ms of a 6.29 ms render. Fragments now encode straight into one growable buffer, so measuring and storing are the same operation, and `encodeInto` reports the byte count as a side effect of work already being done. A 512-component figure compiles in 3.52 ms, from 5.52 ms.
- The budget stayed exact and stayed atomic, which is why it was worth doing this way rather than estimating. A chunk that does not fit entirely is detected rather than truncated, and the cursor advances only after the check passes — so a rejected append commits nothing, the property 0.3.2 fixed, now structural instead of maintained by ordering.
- **A rejected append can no longer be rejected wrongly.** The retired counter assumed any high surrogate began a valid pair and charged four bytes; an unpaired one encodes to three, so a document that fits could be refused. The writer now charges what it actually writes.
- `compileSchematic` no longer rescans the finished document to report `metrics.svgBytes`. The writer already counted it.
- **The orthogonal router's fallback search allocates nothing.** The bounded sparse A\* kept a heap of object literals and two `Map`s — tens of thousands of short-lived objects and two hash lookups per neighbour, on the hottest loop in the compiler. It is now three parallel typed arrays with the score columns indexed by state, the four-neighbour expansion unrolled, and one pair of scratch points for the whole search. A twelve-wire contended bus compiles in 29.3 ms, from 33.9 ms.
- The arena is reused across routes **and across rip-up passes**, which is where it matters: a twelve-wire bus takes seven passes, and each one used to rebuild its heap and maps. A generation stamp replaces clearing, so starting a route costs one integer increment.
- **The family predicates answer by hash rather than by scan.** `isClassicalGate`, `isDigitalComponent`, `isQuantumSpecial` and `isUmlComponent` each ran `KINDS.includes(component.kind)`, and the _false_ answer is the expensive one: an electrical component walked all forty-seven UML keywords before being told no. A 512-component profile put the four predicates at roughly 5% of compile time, nearly all of it in that failing scan. Each now tests a set **derived from the same frozen registry it classifies**, so membership cannot drift from the keywords the parser accepts — there is no second list to keep in step. A 512-component figure compiles in 2.69 ms, from 3.19 ms.
- **A bucket query no longer allocates when the cell is empty.** `indexedSegmentCollision` and `wireSegmentCost` read their spatial buckets as `get(cell) ?? []`, so every miss — the common answer on a sparse grid — bought a fresh array and an iterator in order to iterate nothing, in the innermost of three nested loops. Both skip the cell instead. A twelve-wire contended bus compiles in 25.2 ms, from 27.2 ms, and dense 16×16 routing in 4.18 ms, from 4.87 ms.
- Both of the above are byte-identical across all 261 corpus documents and cost 22 B gzip together. The predicate change adds **no new string literals** — the sets are built from the arrays already in the bundle — which is why a measurable speedup was available here at a price Part 4's techniques could not reach.

### Verified

- **A byte-identity corpus is now committed rather than improvised.** 0.3.5 validated three router changes against SHA-256 digests of compiled output, but the harness was a one-off, so every refactor since has had to re-argue the point from goldens. `scripts/corpus.mjs` compiles 261 documents — every component kind alone, every family's variant axis, four orientations of six kinds, every routing strategy and marker, forty seeded grids, relative placement, every output mode, and 51 documents that must be **rejected** — and digests the SVG together with the source map, placements and routing report. Both changes above are byte-identical across all 261, including the eleven- and twelve-wire buses that only compile by rip-up.
- Seven mutants join the kill gate for the writer and the arena: an unvisited router state must cost infinity, the heap must break ties on `g` before `state`, a new route must not inherit the previous route's scores, the heap must grow past the state count, the writer must refuse a chunk that overruns the budget, a rejected append must commit nothing, and the writer must report the size it actually wrote. Seven more join it for the bundle path: a budget of one retry must withhold it, the bundle must be ranked by the row each trace leaves from, each trace must turn on its own column and cross on its own row, a middle row outside its trace must be refused, obstacles must be checked, and a mixed-curve bundle must never be nudged. One more joins it for the family predicates: a set must be **derived from the registry it classifies**, which is the drift a hand-written literal would have risked. **Forty-five of forty-five are killed.**
- **A pre-existing mutant survived once the bundle path existed, and the test was strengthened rather than the mutant retired.** `a failed trace is promoted to the front of the next pass` was killed by a twelve-wire bus that would not compile with promotion broken; with the bundle path in place the same document compiles anyway, hiding the defect. It asserts `routing.nudged === false` now — twelve wires is the widest that reordering alone reaches, so it must get there on promotion and not be rescued. This is the hazard 0.5.0 recorded for rip-up, one layer further down, and it will recur for anything added below this one.
- **One proposed mutant was left out rather than chased.** Removing the crossed-column early-out changes no observable behaviour on any document the suite can build: a bundle narrow enough to cross its own columns is congested enough that the obstacle and occupancy checks reject the folded route a moment later. The guard earns its place by refusing an inside-out drawing directly rather than by accident, but a mutant nothing can distinguish is noise in the gate — the same call 0.6.0 made.
- **Wide buses are proved legal, not merely produced.** The retired ceiling test carried a warning worth keeping: a router that admits illegal edges would "solve" thirteen wires, which is how the defect would have looked like a feature. So the width cases read every segment back out of the compiled SVG and require that no two traces overlap collinearly or meet at a T — at 13, 16, 24 and 32 wires.
- The corpus now digests the **drawing and the evidence separately**. Adding `nudged` to the routing report moved all 261 combined digests while every compiled byte stayed identical, which read as "210 documents changed" and is indistinguishable from a routing regression. Split, the same change reports as no drawings and every evidence, and says what actually happened.
- **One mutant describes a defect this work actually shipped and the corpus caught.** `wireSegmentCost` prices a contact the geometry validator would reject at infinity, and the retired `g >= (gScore.get(state) ?? Number.POSITIVE_INFINITY)` is what refused it. Rewriting that as "an unvisited state is always an improvement" admits the illegal edge, and the router returns overlapping copper. Only congested documents notice, because only they price a contact that high — first-pass routes stayed byte-identical throughout.

### Changed

- `parseRgb` and `parseHsl` share their channel splitting. The two functions accept exactly the same shapes — legacy comma syntax with a fourth alpha channel, modern space syntax with a `/ alpha` suffix — and differed only in what the three channels must then be. Twelve identical lines were written out twice, so a fix to one spelling could miss the other; the difference is now passed in rather than duplicated around. Byte-identical, and size-neutral.
- The router arena allocates its columns on first use instead of in a constructor, and sizes its heap on demand rather than guessing from the grid. Behaviour is unchanged; it is 38 B smaller.

### Measured and not adopted

- **A packed glyph tape makes the bundle larger.** Nineteen static component vectors were re-encoded into an 85-symbol alphabet with coordinates as single characters, decoded by one interpreter, producing byte-identical output. It measured 20% smaller minified and **3% larger gzipped**: a packed tape is high-entropy and the templates it replaced compressed about 3.7:1. Dense packing wins in memory and loses on the wire.
- **A verbatim glyph table did not pay either, on this code.** Keeping the path data as low-entropy text and deleting only the per-variant functions and switch arms measured 23.5 B gzip per glyph against 33.6 B in a standalone prototype — but applied to the real `diode`, `transistor` and `ground` families it added 55 B. The prototype's baseline did not share substructure; `diodeShape` already hoists the junction path into a local and reuses it seven times, so the table de-duplicates worse than the code it would replace. Reverted.
- **Hoisting repeated string literals makes the bundle larger.** 2,525 literals across the compiler are only 916 distinct, and hoisting the most repeated ones into constants removes up to 3,044 B minified — while **adding 31 to 308 B gzipped**, the penalty growing with the number hoisted. Gzip already collapses repeats optimally; each new identifier is entropy it has to carry.
- **Family partitioning returns far less than projected.** Destructively stripping UML, quantum and digital from a scratch tree — the ceiling any plugin architecture could reach — recovers 2,273 B gzip (6.6%), not the 17% extrapolated from source-byte attribution. That estimate over-counted because it measured commented source, and JSDoc does not ship. The work is a registry threaded through the parser, layout and renderer plus a public entry per family, it only benefits hosts that opt into a narrow entry, and the default entry every existing host uses would grow. Not attempted on that evidence.
- **The bundle is at a gzip-efficiency floor.** Four independent techniques were measured and all three that reduced minified bytes increased gzipped bytes. The transferable rule: on this package, optimising for minified size is optimising against the metric that ships.
- **The compiler budget rises to 35 KiB from 34.** The arena accounts for 413 B, the writer 171 B and bundle nudging about 380 B; 40 B came back from the two deduplications above. Nudging cannot tree-shake out of the compile path — it is reached from the router, so every document that routes carries it — and it is what takes a reversal bus from twelve wires to thirty-two. Recorded here and paid for by a capability, in the same terms 0.5 used when relative placement moved the budget from 32. The package budget is unmoved at 37 KiB, with 138 B to spare.

## [0.6.0] - 2026-07-31

### Added

- **`snapshotSchematic` — a text digest of a diagram's geometry**, at `@schemd/core/snapshot`. Every component rectangle and every trace vertex, rounded to the three decimals the SVG writer emits, in source order, behind a `schemd-snapshot 1` version line. Committed as a fixture, a routing change now shows up in a pull request as the handful of coordinates that moved rather than as a red blob in an image diff. It does not replace the Chromium goldens: nothing here can tell you an arrowhead went missing, which is why `tests/visual` keeps the cases that need a renderer.
- **`parseSchematicSvg` — reading a compiled diagram back into declarations**, at `@schemd/core/decompile`. `full` mode already stamps each node group with its id, kind, label, line and orientation, positions it with a `translate` and paints it with a colour token; each wire group carries its endpoints, net, signal domain and bus width. This reads that back and writes canonical DSL. It is a bounded scanner over the attribute set the renderer writes, not an XML parser — the only inputs that need to work are documents this compiler produced.
- Recovery reports **what it could not get back**, in `lost`. Family options such as `type=` are not stamped anywhere a scanner can read — they survive only as prose inside an `aria-label` — so a recovered resistor is a plain resistor even if it was declared as a thermistor. There is deliberately no `fidelity: 'exact'` companion: every document with a component loses something, and a flag that can only hold one value tells a caller nothing.
- A group missing anything `full` mode always writes is **skipped rather than guessed at**. Inventing a label, a source line, or a straight-line curve for markup that was edited after the fact would put a fabricated declaration into recovered source.

### Verified

- The digest is checked against the drawing, not just against itself: the suite parses each component's `translate` and each trace's `d` back out of the compiled SVG and requires them to match the digest. A digest that drifted from what was drawn would be worse than none.
- Recovery is pinned by three round-trip properties — recovered source recompiles to the same topology, to the same placement, and is itself a fixed point — plus a fuzz property over randomized documents. That last one is an end-to-end assertion over the parser and the renderer at once: it fails if the renderer ever stamps a wire with an endpoint it did not draw, which no golden would notice.
- Six mutants join the kill gate: the digest must use the writer's precision, must report a stated orientation, must read a curve from the path that was drawn, must write a CSS colour without the token sigil, must reject a colour the parser does not define, and must skip a group missing its attributes. Thirty of thirty are killed.
- **One proposed mutant was removed rather than chased.** It swapped the digest's route-cache lookup for a fresh route — but both paths must produce identical output, and that agreement is the property the suite already asserts. It described an implementation detail, not a behaviour, and a mutant nothing can distinguish is noise in the gate.

## [0.5.0] - 2026-07-30

### Added

- **Relative placement.** A declaration can state where it sits instead of computing it: `resistor:R1 "1 kΩ" right-of VIN by 190 #amber`. Six relations — `right-of`, `left-of`, `above`, `below`, `aligned-x with`, `aligned-y with` — each taking a component or one of its terminals, and the four directions taking an optional `by` distance. `at (x, y)` is untouched, the two forms mix freely, and a document that uses only coordinates compiles to the bytes it always did.
- Directions measure from the referenced **body**, so `by 190` is 190 units of clear space between facing edges. An axis no relation sets is inherited from the first reference, so `right-of A` means beside A and level with it; an alignment overrides that.
- **It is a lowering pass, not a layout engine.** Relations resolve to one `at (x, y)` before the AST is finished, so the netlist, design rules, source map, and renderer never learn relative placement exists. Pinned as a property: a relative document and the absolute one it resolves to compile to **byte-identical SVG**.
- Resolution is one topological sort and one pass of arithmetic. Forward references work; a cycle is an error naming its members in order.
- `compileSchematic` returns `placements` — what each relation resolved to, with port aliases folded to canonical terminals, sorted by source line, empty when unused. Also at `@schemd/core/placement`.
- `compileSchematic` returns `routing` — `attempts` (rip-up retries, zero for a first-pass route), `rippedUp`, and `congestion` per routing-hash cell with `SCHEMATIC_CONGESTION_CELL_SIZE` describing the grid. Read out of the hash the router already filled.
- New `limits` fields: `placementDepth` (64) caps a reference chain, `routingAttempts` (12) caps routing passes. `routingAttempts: 1` restores pre-0.5 routing exactly.
- `routeSchematicConnections` and `validateSchematicGeometry` return routes _and_ the report. `routeConnections` and `validateDocumentGeometry` keep their signatures.

### Changed

- **Routing retries around contention rather than giving up at the first trace that will not fit.** The first pass is still the greedy source-order route, so anything that already compiled takes the path it always did. When a trace fails, what has been laid is torn up and tried again with that trace first and the rest ordered shortest-span-first.
- A reversal bus now routes at **twelve wires, up from ten**.
- **Thirteen is where it stops, and that is a limit of the channel model rather than of declaration order.** Widening the fence changes nothing, and twenty thousand random orders were searched at that width without finding one that routes. Pinned by a test so a future channel-model change has a target. **Corrected in 0.7.0:** the measurement was right and the conclusion was wrong. Twenty thousand orders cannot reach a layout in which no trace takes the middle channel, because in a greedy pass somebody always chooses first — so the search was evidence about ordering, not about the model. The same fence at the same pitch holds thirty-two wires.
- The gzip budgets rise to 34 KiB and 37 KiB, from 32 and 35. Relative placement cannot tree-shake out of the compile path — it is a language feature, so every document that parses carries it. Recorded rather than absorbed.

### Verified

- Ten mutants join the kill gate, one per load-bearing property. Twenty-four of twenty-four are killed.
- **A pre-existing mutant survived once rip-up existed, and we strengthened the test rather than retiring the mutant.** `terminal approaches are reserved before any wire is placed` was killed in 0.4.0 by a reversal-bus fixture that could not compile without the reservation; with retries in place the same fixture now compiles anyway, hiding the defect. It asserts `routing.attempts === 0` now — a bus that size is an ordinary figure and must not need a retry. This is the hazard the feature introduces generally: rip-up can paper over a router defect that used to fail loudly.
- Determinism is asserted rather than argued: a congested document compiles to one distinct output over 250 runs and reports the same routing over 50. What in-process repetition cannot check is a different process on a different platform, which CI covers by compiling on Linux the goldens written on macOS.
- The fuzz suite gains random placement graphs — forward, backward, self, and cyclic references — and asserts each one either resolves with finite coordinates or is rejected with a line-accurate diagnostic. Never a hang, never an unhandled throw.
- A congested-routing case joins the benchmark with its own ceiling. Every existing case routes on the first pass and would have stayed green while the retry path grew arbitrarily expensive.

### Performance

- Clean documents are unaffected, measured rather than assumed: the dense 16×16 routing benchmark is unchanged, because a first-pass route runs the code it ran before rip-up existed. The twelve-wire contended bus, which no source order can route at all, compiles in about 31 ms.

## [0.4.0] - 07/26/2026

### Fixed

- Every connection that declares a closed endpoint marker paints one. SVG resolves `marker-start` at the first vertex of a _path element_ and `marker-end` at its last — not once per subpath — so the compound trace that `default` and `embedded-css` output emit showed a single arrowhead however many wires shared a batch. Three `[arrow]` connections in one colour produced three lines and one arrow. Connections carrying `arrow`, `dot`, or `diamond-filled` now keep a path to themselves; unmarked traces still compound, and open markers still travel on their own carrier. Every marker fixture in the suite happened to give each wire a distinct colour, which put every wire in a batch of its own and hid the defect from the goldens.
- A reversal bus routes. The router scored reuse of an occupied channel as expensive-but-legal while `routeConnections` rejected it outright, so it could return a route it had already proved would be thrown out; a four-wire crossbar failed from the third wire on, with no workaround, since crossing traces must be orthogonal. A contact the contact validator rejects now costs the router infinity through the same predicate the validator uses, every trace reserves its terminal approach before any wire is placed, and a blocked channel offers a lane a pitch to either side. A reversal bus of ten wires compiles where three used to.
- Port aliases address one terminal everywhere. `SchematicEndpoint.port` has always been documented as canonical, but the parser never normalized it, so topology resolution, contact validation, the netlist and the design rules each keyed on whichever spelling the author typed. `R1.out -> A.in` beside `R1.r -> B.in` was rejected as two nets colliding at a point they shared, while the same diagram spelled `R1.out` twice compiled; `V1.out -> P1.in` escaped the `shorted-supply` rule that `V1.positive -> P1.in` triggered. The parser now rewrites both endpoints to the terminal they resolve to.
- Integrated-circuit pins serialize at the documented precision. Pin stubs and labels interpolated raw JavaScript numbers while every other vector went through the three-decimal writer, so a pin count that divides badly emitted seventeen significant digits — and a drawn stub end that disagreed with the routed port point below the third decimal.
- A terminal can no longer be wired to itself. `R1.in -> R1.in` compiled to `d="M 158 200 H 158"`: a wire that paints nothing, carries a label nobody can see, and adds a one-terminal net. Aliases made it easy to write by accident, since `emitter` and `source` are one lead on a MOSFET.

### Added

- **`limits`: an optional per-compilation resource budget.** `components`, `connections`, `sourceCharacters`, `wireCrossings` and `svgOutputBytes` may each be set on the compile options; every omitted field keeps its default, so passing nothing behaves exactly as before, and `Infinity` states no limit explicitly. This restores the cheap early rejection the retired counts used to provide, under the control of the host that knows whether the source is trustworthy: a budget rejects a document at the declaration that crosses it, before any routing or rendering.
- The budget is resolved once per compilation and handed to both passes, so an accessor cannot be generous to the parser and mean to the renderer — the same defence the fence's bounds and title already had. `compileSchematic` now snapshots bounds for the same reason.
- A misspelled field is an error rather than a silent no-op. A limit a host believes it set and did not is worse than no limit at all.

### Removed

- **A document is no longer capped at a component or connection count.** `MAX_SCHEMATIC_COMPONENTS` and `MAX_SCHEMATIC_CONNECTIONS` are gone, along with their entries in `SCHEMATIC_LIMITS` — a diagram may declare as many of either as it can place. Removing the counts alone would have changed nothing a user could see, because three other ceilings stood behind them: a 4,096-unit canvas that could not hold a thousand parts however many the parser allowed, a 131,072-character source cap that ran out near three thousand declarations, and a 2 MiB output cap. The canvas now runs to 1,048,576 units a side, one call reads up to 16,777,216 characters, and the writer emits up to 256 MiB. What remains bounds allocation, not diagram size. **Breaking for anyone importing the two constants or reading `SCHEMATIC_LIMITS.components`.**
- Scaling was measured rather than assumed: 64,000 components with 32,000 connections compile in about a second, at a flat 16 µs per component from 8,000 up. 11,200 components with 800 obstacle-dodging orthogonal traces take 130 ms. A performance gate now compares per-component cost at 1,000 and 10,000 components, so a quadratic term cannot reappear behind the retired ceiling.
- **Hosts compiling untrusted source should set a `limits` budget and a timeout.** The old counts doubled as a cheap early rejection; the defaults that replaced them sit far past any readable diagram, and no byte ceiling stops a small document from being expensive to route.

### Changed

- An unroutable orthogonal connection names both endpoints and three things that free a channel, in place of the bare `No collision-free orthogonal route exists.` The router now refuses contacts the validator would reject, so this is the diagnostic such a trace reaches.
- Canvas and title validation live in one place each instead of three near-identical copies across the fence parser, the runtime parser boundary and the renderer. `Render title must be a non-empty string of at most 512 characters.` is now `Render titles cannot be empty.` / `Render titles cannot exceed 512 characters.`, matching the parser's wording.
- The two size budgets rise to 32 KiB and 35 KiB gzip, from 31 KiB and 34 KiB. The configurable budget, port canonicalization and the routing fixes are real additions; the gate caught the growth, the two deduplications above paid part of it back, and the rest is recorded here rather than absorbed silently.
- The routing spatial hash addresses cells with a 2^26 column stride. The old 8,192 stride was only collision-free because bounds stopped at 4,096 units; two traces on a larger canvas would have hashed into one bucket and been compared as though they touched.
- `BoundedSvgWriter` takes an optional byte ceiling, defaulting to the compiler's. Verifying the boundary no longer means allocating 256 MiB to reach it.
- `canonicalPortName` is exported. Hosts that resolve author-written port names — link targets, hover cards, netlist overlays — need the same answer the compiler uses.

### Verified

- A regression suite states each defect and pins the property that makes it impossible, rather than the output that happened to change. Where the old behaviour was _asserted by the suite_ — a compound path carrying one arrowhead for two wires, a transistor lead wired to itself — the assertion is now its inverse.
- Seven mutants join the kill gate: a rejected contact must cost the router infinity, terminal approaches must be reserved before routing, a blocked channel must offer a lane aside, a closed marker must keep its trace out of a compound path, a supplied budget must be enforced rather than accepted, a misspelled budget field must fail, and one budget must govern the whole compilation. Fourteen of fourteen are killed.
- Two Chromium goldens cover the blind spot the existing four shared: four same-colour wires that each declare a closed marker, and a four-wire reversal bus.

### Performance

- Cubic Bézier obstacle testing no longer allocates four mapped arrays and four spreads per subdivision, on a function that halves the curve until its hull is a quarter-unit across. Bézier-heavy documents compile roughly 60% faster.
- Wire-contact testing allocates nothing per call, and the universal contact pass stamps candidates instead of allocating a `Set` for every span in the document. Dense orthogonal routing pays about 13% more than 0.3.8 overall: the router now prices spans it previously emitted blind, and has more places to put a wire.

## [0.3.8] - 07/26/2026

### Changed

- Geometry diagnostics say how to fix the diagram, not only what is wrong with it. An overlap now reports the amount and a coordinate that clears it — `R2 overlaps R1 by 44 units horizontally; move R2 to x >= 284, or use a UML container` — expressed in the `at (x, y)` origin the author types rather than the derived body rectangle. The advice follows the axis the author already used to separate the pair, so two parts side by side move apart sideways instead of being stacked because that happened to be eight units cheaper.
- Out-of-bounds diagnostics name the offending coordinate and the range it must fall in. A body that escapes the canvas after layout reports the overhang and an origin that would contain it, and notes that widening the fence is also an answer.

### Documented

- The README carries a standing statement of limitations and operational risks. `verifyNetlist` performs structural linting over a flat connectivity model — not electrical, timing, analog, or functional verification — and a clean result does not mean a circuit is correct. Routing is deterministic but bounded. The model is flat and capped at 512 components. Coverage percentages describe the exercised source, not the published package or every runtime.
- The 0.3.4 and 0.3.6 entries below are corrected in place: both announced a subpath the package export map did not expose, and the claim stood for three releases.

### Verified

- Every geometry diagnostic is asserted twice: once for the text it produces, and once by applying its own advice to the rejected document and compiling the result. Advice that fails to resolve the error fails the suite.

## [0.3.7] - 07/25/2026

### Fixed

- `@schemd/core/netlist` and `@schemd/core/describe` are importable. Both modules shipped in the tarball with no entry in the package `exports` map, so `import '@schemd/core/netlist'` failed with `ERR_PACKAGE_PATH_NOT_EXPORTED` while `dist/netlist.js` sat there unused — the netlist subpath since it was announced in 0.3.4, the describe subpath since 0.3.6. Nothing caught either, because every test imports from `src`, where subpaths do not exist.

### Verified

- A packaging test now decides, in one place, which source modules are public: every one of them must have a subpath, every subpath must resolve to the module it names, and no subpath may point at a module that is not there. Removing an entry fails the suite.

## [0.3.6] - 07/25/2026

### Added

- Diagrams can describe themselves. `describeSchematic` and `describeNetlist` derive a deterministic account of a document from its connectivity — scale and signal domain in one sentence fit for an `alt` attribute, an inventory grouped by kind, and one sentence per net naming the terminals it ties. Labels are flattened through the same `mathLabelText` the renderer uses, so `V_{in}` is spoken as `Vin` and `1 k\Omega` as `1 kΩ`. The description states only what the netlist proves: it does not name circuit archetypes, because recognising an intent the source never declared produces a confident wrong label, which is worse for a screen-reader user than an accurate structural one.
- The module is deliberately absent from the package entry, so neither size budget moves and a host that only compiles carries no prose generation. **Correction (0.3.7):** the module was intended to be reachable as `@schemd/core/describe`, but the required package export was missing until 0.3.7. Consumers of 0.3.6 cannot import that subpath.

### Verified

- Description output is covered to the project's 100% statement, branch, function, and line thresholds, including documents that declare nothing, a single component, labels that only repeat their identifier, and nouns whose plural is irregular.
- Both size budgets are unmoved from 0.3.5, because the entry point does not reach the new module.

## [0.3.5] - 07/25/2026

### Changed

- The router's spatial hash addresses both axes. Cells were keyed on x alone, so a single column held every obstacle stacked along it and a short segment paid the participation predicate and a slab test once per row — the quadratic term in routing a tall document. Obstacle and wire cells are now keyed on column and row, with a y-span rejection ahead of the exact predicates. Dense 16x16 routing drops from 7.7 ms to 4.1 ms, and a 512-component chain — one connection per component, the shape that provoked the old behaviour — from 40.4 ms to 16.3 ms. Output is byte-identical.
- Router lane candidates are gathered without intermediate arrays. Each list was built by spreading a two-element array per obstacle into a set; obstacle bounds are now added to the set directly. De-duplication still precedes the sort, because a grid repeats the same few coordinates on every row and collapsing runs after sorting proved markedly slower on exactly those documents.
- The slab test's first early-out is gone. The axis-aligned cases return before it, so both deltas are non-zero and no NaN can short-circuit; the clips are monotone, so an empty x interval stays empty and the second early-out already returns the same answer.

### Verified

- Output equivalence is checked against 173 documents — every diagram in the published documentation plus seeded random grids, including the 53 that compile to a diagnostic — by comparing SHA-256 digests of the compiled SVG before and after. All three changes are byte-identical to 0.3.4.
- Coverage, the targeted mutation gate, and the Chromium goldens all hold at their release thresholds. Removing the early-out kept branch coverage at 100% rather than stranding a branch the new filters made unreachable.

## [0.3.4] - 07/25/2026

### Added

- Connectivity is now a first-class artifact. `buildNetlist` returns the nodes, nets, and edges behind a validated document, `verifyNetlist` runs deterministic design rules over that model, and `inspectSchematic` does both in one call. Seven rules ship: shorted supply rails, conflicting bus widths, mixed signal domains, unconnected components, duplicate connections, contended digital drivers, and disconnected subcircuits. Diagnostics carry a stable code, a severity, the subjects involved, and the source line wherever a declaration owns the fault.
- `SCHEMATIC_RULES` publishes the rule catalogue — code, severity, and summary — so hosts can document or filter checks without hard-coding strings. **Correction (0.3.7):** the module was intended to be reachable as `@schemd/core/netlist`, but the required package export was missing until 0.3.7. Consumers of 0.3.4 through 0.3.6 cannot import that subpath.

### Changed

- Orthogonal routing no longer re-answers the same question. Obstacle participation is resolved once per route rather than once per segment query, obstacles spanning several buckets are examined once, and the innermost slab test allocates nothing. Dense 16x16 routing drops from 10.4 ms to 7.5 ms with byte-identical output.
- Every component emitted two label elements carrying identical paint. With a stylesheet present that paint now lives in the stylesheet; without one it travels on a single inherited group. Text lengths round through the shared number formatter, so `textLength="17.849999999999998"` is gone. A 512-component diagram falls from 279,243 to 246,987 bytes, a repeated instance from 541 to 478 bytes, and the Chromium goldens are unchanged.

### Verified

- Netlist extraction and every rule are covered to the project's 100% statement, branch, function, and line thresholds, including documents whose edges name components that were never declared.

## [0.3.3] - 07/21/2026

### Changed

- `cnot` is now an intrinsic two-track controlled-X with continuous control and target rails. Canonical `in1`/`out1` and `in2`/`out2` ports compose directly with quantum wires; legacy `in`, `out`, `control`, and `target` endpoint spellings remain valid.

### Verified

- A Chromium golden locks the two-rail CNOT geometry and its reversed horizontal orientation.

## [0.3.2] - 07/20/2026

### Added

- Signal connections now resolve to first-class net topology. Exact shared terminals and junction branches join implicitly, `net=NAME` joins disconnected segments explicitly, unnamed nets receive deterministic `$N` identities, and every net enforces one signal-domain/width contract.
- Straight, cubic Bézier, and orthogonal routes now share one collision policy across component bodies, transformed endpoint markers, and topology-aware wire contacts. Separate nets may meet only at bridgeable perpendicular orthogonal crossings.
- Physical-body overlap detection rejects accidental node collisions while preserving edge contact, UML semantic containment, and lifeline activation/execution/destruction overlays. The validator uses an x-ordered, lazily expired y-bucket sweep and includes a 240-body adversarial regression.
- Chromium visual regression gates now pin net/junction/bridge geometry plus line, Bézier, marker, container, activation, and destruction output in committed, font-independent goldens.
- Orthogonal routing now builds one document-level x-bucket index and reuses it for every obstacle query. Source-ordered routes add their flattened wire segments and connector-label rectangles to the same index: same-net reuse is free, strict crossings are cheap, and unrelated collinear channel reuse is strongly discouraged.
- Deterministic bounded property fuzzing exercises 60 randomized parallel-net documents and 24 randomized crossing meshes. A dependency-free mutation gate isolates seven high-risk net, routing, overlap, and marker mutants in a temporary tree and requires a 100% kill score.
- A third Chromium golden renders every open marker family over a checkerboard host background, making opaque interiors, hidden carrier leakage, and endpoint-trace bleed pixel-visible.

### Changed

- Full-mode wire groups expose `data-net-id`, and `SchematicWireSource` carries the same parser-resolved identity for host simulations and probes.
- Same-net crossings remain continuous without bridge arcs. Separate-net collinear overlap, endpoint contact, non-orthogonal crossing, and subpixel bridge clusters now fail with source-line diagnostics instead of producing ambiguous copper or malformed scallops.
- Mixed-curve wire contact checks use bounded spatial buckets; all-orthogonal documents retain the specialized crossing pass and its bridge ownership order.
- Open arrow, triangle, and diamond markers no longer assume a white or theme-surface fill. A zero-width semantic carrier places the marker while the visible trace is inset beneath its genuinely transparent interior, including in interactive hover states.
- Bridge control points now remain in traversal order, so the final routed point is always the actual target endpoint rather than a bridge extremum.
- The component type guards and the SVG number formatter now have exactly one implementation each: the parser and renderer import layout's canonical guards, `svgNumber` is an alias of `formatNumber` (proven byte-identical across 2M sampled values), and the renderer's 24 repeated text-paint and 8 `lengthAdjust` attribute literals are shared fragments. Output is byte-identical.

### Fixed

- The public parser now validates and snapshots JavaScript-supplied source, bounds, and title values before parsing or routing, preventing raw `TypeError`s and geometry changes from volatile accessors.
- The documented legacy `schematic` fence identifier works again; recognition no longer rejects the alias before its compatibility grammar can run.
- `schematicSourceMap` now enforces the same parser-provenance boundary as the renderer instead of trusting forged mutable documents.
- The bounded SVG writer commits its byte count atomically, so a rejected multibyte append does not corrupt subsequent in-budget writes.
- Full-mode component accessibility labels now expose rendered Unicode micro-math text instead of raw `_`, brace, and backslash syntax.
- Grammar documentation no longer claims unsupported delimiter escaping.

### Verified

- Compiler bundle: 101,672 B minified, 30,348 B gzip — 372 B below the 30,720 B gate.
- Coverage: 100% statements, branches, functions, and lines across 143 unit, stress, and property tests; 7/7 targeted mutants killed; 3 Chromium visual goldens.
- Across three isolated Node.js 26.4.0 / Apple Silicon runs, the median warm run measured 0.249 ms for the representative compile, 5.727 ms at the 512-component ceiling, and 10.705 ms for the occupancy-aware dense 16×16 crossing fixture.
- Runtime dependencies: zero.

## [0.3.1] - 07/20/2026

### Fixed

- Orthogonal routing no longer fails diagrams whose components sit closer than twice the 12-unit clearance margin. The post-routing guard now rejects only physical body clips; escape stubs may legitimately pass through a neighbor's clearance ring, so densely packed parallel wires route as straight traces instead of throwing `Orthogonal route intersects … after routing.`
- Empty `qgate` detail rows (`parameter=""`, `phase=""`, `matrix=""`) no longer reserve blank text space: layout and renderer now agree that empty details are absent, so such gates keep the canonical shared quantum shell.
- `embedded-css` output no longer emits keyboard-focusable component and wire groups beneath its `role="img"` root, which flattened them for assistive technology while leaving unlabeled tab stops. Internal `tabindex`/ARIA semantics are now exclusive to `full` mode, and every `full`-mode root is `role="group"` regardless of which semantic hooks are enabled.

### Changed

- `renderSchematic` skips the redundant geometry revalidation pass when the parser's route cache proves the same frozen document already validated against identical bounds, and computes the AST-serializing signature hash only when no `idPrefix` is supplied. Rendered output is byte-identical; hosts that pass `idPrefix` (such as compile endpoints) no longer pay an `O(document)` serialization per render.

### Verified release-candidate measurements

- Compiler bundle: 90,294 B minified, 26,479 B gzip — 4,241 B below the 30,720 B gate and 33 B smaller than 0.3.0.
- Coverage: 100% statements, branches, functions, and lines across 123 tests, including new regressions for sub-clearance routing, single-track barriers, and empty quantum detail rows.
- Runtime dependencies: zero. No public API, grammar, or geometry contracts changed; no migration is required.

## [0.3.0] - 07/19/2026

### Added

- Exact quarter-turn component orientation through `orientation=right|down|left|up`, including rotated ports, outward normals, AABBs, text extents, obstacle routing, and four-turn identity.
- Electrical sources, native junctions/test points/connectors, power symbols, switch and protection families, amplifiers, resonators, meters, loads, expanded passive/diode/transistor variants, and side-aware IC orientation.
- Digital buffers, logic states, clocks, latches/flip-flops, mux/demux blocks, encoders, decoders, registers, counters, half/full adders, comparators, and bus primitives.
- Named and parameterized quantum gates, preparation/reset/measurement, control and swap structures, generalized controlled gates, barriers/delays, and classical result nodes.
- First-class UML structure, deployment, activity, interaction, and state-machine primitives plus synchronous, asynchronous, return, control-flow, object-flow, assembly, and delegation relations.
- Public vocabulary registries and discriminated AST contracts for every new family, signal domain, output mode, semantic hook, and UML relation.

### Changed

- `qgate` now uses the same high-fidelity shell, typography, sizing discipline, orientation path, and semantic metadata quality as `hadamard`, while retaining optional `parameter`, `phase`, and `matrix` detail rows.
- Orthogonal routing consumes rotated component obstacles and terminates at exact rotated semantic ports.
- Repeated canonical geometry is amortized through diagram-local `<symbol>`/`<use>` reuse; unused families emit no definitions.
- The hard compiler budget is now exactly 30,720 B gzip and fails at 30,721 B.

### Compatibility and migration

- Existing syntax without orientation remains valid; omitted orientation is byte-for-byte equivalent to `orientation=right` where compatibility is promised.
- Existing component kinds, public entry points, port aliases, `hadamard`, `cnot`, `qgate`, IC, diode/transistor, logic, and UML documents remain supported.
- New public AST members are additive. TypeScript consumers with exhaustive switches over `SchematicComponent['kind']` must add the 0.3.0 discriminants.
- See [the 0.2.x migration guide](./docs/MIGRATION-0.3.md) for exact changes.

### Verified release-candidate measurements

- Compiler grew from 59,363 B minified / 18,181 B gzip in 0.2.1 to 90,714 B minified / 26,398 B gzip in 0.3.0. The candidate retains 4,322 B below the 30,720 B gate.
- Coverage: 100% statements, branches, functions, and lines.
- Runtime dependencies: zero.
- On Node.js 26.4.0 / Apple Silicon, the Phase 5 warm medians were 0.202 ms for the representative RC compile, 6.583 ms for 512 rotated components, and 2.982 ms for the dense 16×16 routing fixture. Their SVG outputs were 6,019 B, 279,243 B, and 44,604 B respectively.
- The repeated-symbol fixture emitted 1,353 B for one resistor and 35,463 B for 64 mixed-orientation instances: 541.429 B per additional labeled instance after the shared symbol definition. Re-run `bun run benchmark` on the release commit for machine-specific latency confirmation.

### Known limits

- Quarter-turn orientation is intentionally rejected for rotationally symmetric UML/electrical nodes where it would have no semantic effect.
- Standards options implement documented visual subsets; this package does not claim IEEE, IEC, OpenQASM, or OMG certification.
- Text sizing remains deterministic and SSR-safe rather than font-engine exact. Hosts using materially different fonts should preserve the supplied SVG typography or allocate additional label space.

## [0.2.1]

- Last 0.2.x release. Historical documentation remains at [the official 0.2.1 route](https://schemd.johnowolabiidogun.dev/docs/0.2.1/overview).
