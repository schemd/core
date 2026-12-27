<p align="center">
  <img src="https://github.com/schemd/web/blob/main/src/lib/assets/brand/schemd-logo.svg" alt="Schemd — engineering vectors" width="640" />
</p>

# @schemd/core

`schemd` (`/skɛmd/`) is a strict, deterministic text-to-SVG compiler for electrical, digital, quantum, and UML diagrams. It has zero runtime dependencies and never touches a DOM, Canvas, browser layout, external font, or `getBBox()`.

Requires Node.js 24 or newer.

[Docs](https://schemd.johnowolabiidogun.dev/docs/latest/overview) · [API](https://schemd.johnowolabiidogun.dev/packages/core) · [Playground](https://schemd.johnowolabiidogun.dev/playground) · [Inspector](https://schemd.johnowolabiidogun.dev/inspector/latest) · [Changelog](https://github.com/schemd/core/blob/main/CHANGELOG.md) · [Roadmap](https://github.com/schemd/core/blob/main/ROADMAP.md)

## Install

```sh
npm install @schemd/core # or bun add / pnpm add / yarn add
```

## Compile

```ts
import { buildNetlist, compileSchematic, verifyNetlist } from "@schemd/core";

const { svg, document } = compileSchematic(
  `source:VIN "AC" at (90, 150) #blue [type=voltage-ac]
resistor:R1 "1 k\\Omega" at (280, 150) #amber
junction:VOUT "V_{out}" at (470, 150) #cyan
capacitor:C1 "100 nF" at (470, 290) #cyan [orientation=down]
VIN.positive -> R1.in #blue [line]
R1.out -> VOUT.node #amber [line]
VOUT.node -> C1.in #cyan [ortho]`,
  { title: "RC low-pass filter", mode: "full" },
);

const netlist = buildNetlist(document);
const diagnostics = verifyNetlist(netlist);
```

Pass `render: false` to validate, place, and route without emitting SVG. Use `diagnoseSchematic` to collect every line- and column-accurate diagnostic at once.

```text
kind:ID "label" at (x, y) #color [options]
kind:ID "label" right-of REF by 190 #color [options]
SOURCE.port -> TARGET.port #color [line|bezier|ortho options]
voltage "V" across V1.negative -> V1.positive [style=arrow|signs]
current "I" along R1.in -> R1.out [pos=before|mid|after]
```

Built-in features include parameterized `subcircuit` blocks, multi-terminal tree routing, `fit=wires` alignment, built-in TeX-style math labels, IEEE/IEC drafting standards (`standard="iec"`), bare `<svg>` output (`standalone`), and CSP-safe `palette` rendering. See the [authoring guide](https://github.com/schemd/core/blob/main/docs/guide.md) and [directed references guide](https://github.com/schemd/core/blob/main/docs/annotations.md) for worked examples.

## What it compiles

115 component kinds across electrical, digital, quantum, and UML families — see the [component reference](https://schemd.johnowolabiidogun.dev/docs/latest/component-reference).

- **Analysis & round-trip:** `buildNetlist`, `verifyNetlist` (7 structural design rules), `describeSchematic`, `snapshotSchematic`, and `parseSchematicSvg` (`full`-mode SVG recovery). Compilation also returns `sourceMap`, `placements`, and `routing`.
- **Opt-in subpaths (zero cost to the compile entry):**
  - `@schemd/core/schema` — `SCHEMATIC_COMPONENT_SCHEMAS`, `SCHEMATIC_ANNOTATION_SCHEMA`, and `describeComponentPorts`.
  - `@schemd/core/grammar` — `SCHEMATIC_LANGUAGE_DESCRIPTOR` (grammar revision 2), `SCHEMATIC_MATH_COMMANDS`, `buildSchemdEbnf`, `buildSchemdGbnf`, and `buildSchemdJsonSchema`.
  - `@schemd/core/diagnostics` — `classifyDiagnostic`, `diagnoseSchematicStructured`, `checkLabelOverlaps`, and `auditSchematic`.
  - `@schemd/core/format` — `formatSchematicDocument`, `materializePlacements`, and `patchSchematicSource`.
- **Offline ports (Rust, Go, etc.):** see the [portable component contract](https://github.com/schemd/core/blob/main/docs/contract.md).

## Before you rely on it

Please read the full [limitations](https://schemd.johnowolabiidogun.dev/docs/latest/overview#limitations) and [authoring guide](https://github.com/schemd/core/blob/main/docs/guide.md#before-you-rely-on-it) before treating a clean compile as an engineering result:

- **`verifyNetlist` is structural linting, not simulation.** It checks connectivity rules, not analog behavior, timing, impedance, or quantum validity.
- **Routing is heuristic and bounded** on a channel lattice, and **subcircuits flatten** into a single sheet during parsing.
- **Text metrics target Arial/Helvetica/Liberation Sans/Arimo.** Space parts by at least a label width on crowded sheets.
- **Untrusted or AI-generated input:** pass [`limits`](https://schemd.johnowolabiidogun.dev/docs/latest/limits) and run `compileSchematic` inside a Web Worker with a timeout (snippet in [docs/guide.md](https://github.com/schemd/core/blob/main/docs/guide.md#before-you-rely-on-it)).

## Compatibility

Version 1.10 keeps all 16 public entry points; grammar revision 2 exposes directed voltage and current references. Since 1.9.0, `standard="iec"` sheets draw fixed inductors as IEC 60617-04-03-01 solid rectangles. For 0.4 and 0.8 → 1.0 migration notes, see [docs/guide.md](https://github.com/schemd/core/blob/main/docs/guide.md#compatibility).

## Contributing & Community

`bun install`, `bun run test:visual:install` once, then `bun run release:check`.

[Contributing](https://github.com/schemd/core/blob/main/CONTRIBUTING.md) · [Issues](https://github.com/schemd/core/issues) · [Support](https://github.com/schemd/core/blob/main/SUPPORT.md) · [Security](https://github.com/schemd/core/blob/main/SECURITY.md) · [Code of Conduct](https://github.com/schemd/core/blob/main/CODE_OF_CONDUCT.md) · [Maintainers](https://github.com/schemd/core/blob/main/MAINTAINERS.md) · [MIT](./LICENSE)
