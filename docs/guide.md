# Using @schemd/core

[Install and compile a first schematic](../README.md#compile)

## Validation and rendering

For validation or netlist analysis, pass `render: false` to `compileSchematic`. It validates the
source and renderer options, computes placement, measures the sheet and routes the wires.
The result includes the usual document and source map, with `svg: ''` and `metrics.svgBytes: 0`.
A later render can still exceed the SVG byte budget.

```ts
import { buildNetlist, compileSchematic, renderSchematic } from "@schemd/core";

const options = { title: "Resistor" };
const { document } = compileSchematic('resistor:R1 "1k" at (120, 120) #amber', {
  ...options,
  render: false,
});
const netlist = buildNetlist(document);
const svg = renderSchematic(document, options);
```

Two kinds of line, and a part may state its position either way:

```text
kind:ID "label" at (x, y) #color [options]
kind:ID "label" right-of REF by 190 #color [options]
SOURCE.port -> TARGET.port #color [line|bezier|ortho options]
```

The quoted label may be left out: `junction:J1 at (300, 120) #slate` draws the designator alone. Non-UML components also accept `labels=both|value|id|none` (or `labels="..."` on the `schemd` fence) and `label-pos=auto|top|bottom|left|right`, and labels render built-in TeX-style math (subscripts, superscripts, all Greek letters, `\text`/`\mathrm`/`\rm`, spacing escapes, and common engineering symbols). Set `standard="iec"` on the fence (or `standard=iec` on individual resistors, fixed inductors, and classical logic gates) to switch from IEEE to IEC symbols; `transformer` represents an isolated two-winding transformer (`core=iron|air`, `dots=none|same|opposite`) with `primary-in`, `primary-out`, `secondary-in`, and `secondary-out` ports; `switch` supports `spst`, `spst-closed`, `spdt`, `pushbutton`, `pushbutton-nc`, and `relay`. Pass `standalone: true` to emit a bare `<svg>` without the `<figure>` wrapper, `palette: "light" | "dark"` (or a custom color map) for self-contained CSP-safe presentation colors with zero inline `style=` attributes, and `description` to customize the `<desc>` element.

A block you draw more than once can be written once as a sub-circuit and placed by name. Instances may nest, take parameters, and are reached through the terminals the block exposes:

```text
subcircuit divider [top="10 k" bottom="10 k"] {
  resistor:RT "{{top}}" at (0, 0) #amber [orientation=down]
  resistor:RB "{{bottom}}" below RT by 40 #amber [orientation=down]
  RT.out -> RB.in #amber [ortho]
  expose mid = RT.out
}
divider:U1 at (200, 100) [top="22 k"]
U1.mid -> ADC.in #blue [ortho]
```

A net that reaches several terminals is drawn as a tree: each further wire leaves the copper its net already has, with a junction dot, instead of running back to its own pin.

A gate or block that spans several wires can take its height from them. `fit=wires` lines each of its terminals up with the terminal wired to it and centres the part between them, so a CNOT's rails sit on its qubits and an IC's pins on the wires that feed them — no jogs. A part placed by relation can line up one of its own terminals instead of its centre:

```text
cnot:CX "CNOT" at (460, 150) #purple [fit=wires]
ic:U1 "Oracle" at (470, 230) #purple [left="i0,i1,i2" right="o0,o1,o2" fit=wires]
and:G2 "G" right-of R2 by 80 aligned-y with R2.out at in2 #blue [inputs=2]
```

Bad variants, duplicate options, unknown ports, mismatched bus widths, unsafe colours, and out-of-bounds geometry all fail with a line-accurate diagnostic before any SVG is written. `diagnoseSchematic` lists every problem in a document at once, each with its line and column range, for an editor to underline.

## Directed references

`voltage "V" across V1.negative -> V1.positive` puts the reference plus at
`V1.negative`. `current along R1.in -> R1.out` points toward `R1.out`.
Neither rewires the part. See the [inverted source example, options and editor API](https://github.com/schemd/core/blob/main/docs/annotations.md).

## What it compiles

Electrical, digital, quantum, and UML families — the full vocabulary is in the [component reference](https://schemd.johnowolabiidogun.dev/docs/latest/component-reference).

A compiled diagram is also a model. `buildNetlist` gives you nodes, nets, and edges; `verifyNetlist` runs seven design rules over them; `describeSchematic` turns the same connectivity into prose for a screen reader. The compilation also hands back its own working: `sourceMap` (every vector's declaration line), `placements` (what each relation resolved to), and `routing` (negotiation rounds, torn-up wires, per-cell congestion).

Every kind's options are also available as data. `@schemd/core/schema` exports `SCHEMATIC_COMPONENT_SCHEMAS`, which gives each option's type, its allowed values or range and its default, and `describeComponentPorts(kind, options)`, which asks the parser for a part's terminals. A test proves the schema against the parser, so an editor can list what a kind accepts without copying a table.

For Rust, Go and other offline consumers, see the [portable component contract](https://github.com/schemd/core/blob/main/docs/contract.md). Its release assets include pin examples and conformance cases with named nets and diagnostics.

Three opt-in subpaths support machine consumers, editors, and AI repair loops without adding a byte to the compile entry: `@schemd/core/grammar` exports `SCHEMATIC_LANGUAGE_DESCRIPTOR`, all 96 `SCHEMATIC_MATH_COMMANDS`, EBNF and GBNF grammars (`buildSchemdEbnf`, `buildSchemdGbnf`), and a Draft 2020-12 JSON IR schema (`buildSchemdJsonSchema`); `@schemd/core/diagnostics` classifies errors into stable sub-codes with structured payloads and port hints (`classifyDiagnostic`, `diagnoseSchematicStructured`), checks pure-geometry label collisions (`checkLabelOverlaps`), and bundles verification into `auditSchematic`; `@schemd/core/format` serializes documents back to canonical DSL (`formatSchematicDocument`), freezes drafted or relative coordinates (`materializePlacements`), and applies surgical source edits (`patchSchematicSource`).

And the output is readable back. `snapshotSchematic` writes a text digest of the geometry, so a routing change reviews as a handful of moved coordinates rather than an image diff; `parseSchematicSvg` reads a `full`-mode SVG back into declarations, naming what the markup does not carry rather than guessing at it.

### Transistor circles

All eight transistor types are drawn inside a circle. The circle is optional in
IEEE 315, and many integrated-circuit schematics leave it out. Set
`enclosure=none` to do the same:

```text
transistor:Q1 "2N3904" at (200, 120) #blue [type=npn]
transistor:M1 "core" at (360, 120) #blue [type=nmos enclosure=none]
```

The pins stay in place, so you can change the option without moving a wire.

### Mirrored transistors and amplifiers

`orientation` turns a part, and a turn cannot bring the emitter of a PNP above its
collector while the base stays on the left. Set `mirror=true` to reflect a
`transistor` or an `amplifier` across its own axis. `mirror=false` is the default:

```text
power:VCC at (380, 60) #rose [type=vcc orientation=up]
transistor:Q1 "BC557" at (300, 180) #blue [type=pnp mirror=true]
resistor:RC "1 k" at (380, 300) #amber [orientation=down]
VCC.in -> Q1.emitter #rose [ortho]
Q1.collector -> RC.in #blue [ortho]
```

- The reflection comes before `orientation`. A mirrored PNP that faces down has
  its emitter to the right of its collector.
- The symbol and its terminals move together. Terminal names, aliases and nets stay
  the same, and the texts stay upright.
- On an amplifier the two inputs and their signs change places, and so do the
  supplies: facing right, `negative` is above `positive` and `v+` is at the bottom.
- The compiler never mirrors a part on its own, not even a P-channel one.

### Controlled gates with several targets

`controlled` repeats the named operator on each target under the same controls.
For example, `[operator="X" targets=2]` draws an X on each of two wires.
The operator is a label. Writing `operator="SWAP"` on two targets labels
two separate boxes. Use the `swap` component to draw one exchange between
two wires. Keep names short because each box fits 44 units of text.
On vertical wires, longer names turn with the box and single letters stay upright.

## Before you rely on it

Please read the [limitations](https://schemd.johnowolabiidogun.dev/docs/latest/overview#limitations) before treating a clean compile as an engineering result. The short version:

- **`verifyNetlist` is structural linting, not verification.** It cannot tell you anything about analog correctness, timing, impedance, drive strength, metastability, or quantum validity. A clean result means no rule fired.
- **Routing is heuristic and bounded.** Each net is routed once on a channel lattice in an order taken from the geometry, and any contention left over is negotiated away for a bounded number of rounds. Wires are placed where a draughtsman would put them in the common cases, not provably optimally, and a document crowded beyond what the lattice can separate is rejected with the wire that could not be placed.
- **The model is flat underneath.** Sub-circuits are expanded into ordinary parts before anything else reads the document, so the netlist, the SVG and the decompiler all see the flattened drawing — there are no sub-sheets, no ports between pages, no simulation, no timing analysis, and no certification. It suits documentation, teaching, and schematics rather than large engineering designs.
- **Text is measured for Arial and placed without regard to its neighbours.** Label widths match Arial, Helvetica, Liberation Sans and Arimo, which the SVG names as its font; on a crowded sheet a label can overlap another part or a wire. Space parts by at least a label's width.
- **Compiling source you did not write?** Pass [`limits`](https://schemd.johnowolabiidogun.dev/docs/latest/limits) and a timeout of your own. In a browser or editor plugin (where untrusted or AI-generated source should never block the UI thread), run `compileSchematic` inside a dedicated Web Worker and `worker.terminate()` on timeout:

  ```ts
  // schemd.worker.ts
  import { compileSchematic } from "@schemd/core";
  self.onmessage = ({ data: { id, source, options } }) => {
    try {
      self.postMessage({ id, ok: true, result: compileSchematic(source, options) });
    } catch (error) {
      self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  };

  // main thread: reject and worker.terminate() if no reply arrives within e.g. 250 ms
  ```
- **Published performance figures are narrow.** Warm medians on one machine. Run `bun run benchmark` on yours.

## Compatibility

Version 1.10.0 keeps all 16 public entry points. Tools that consume the language descriptor can use grammar revision 2 to detect voltage and current references.

Since 1.9.0, `standard="iec"` sheets draw fixed inductors as IEC 60617-04-03-01 solid rectangles. IEEE sheets retain the coils.

### Migrating from 0.8 to 1.0

1.0 reads the same language and keeps every entry point's signature; its API additions are `diagnoseSchematic`, `SCHEMATIC_DIAGNOSTIC_CODES` and the `column`, `endColumn` and `code` fields on `SchematicSyntaxError`. Drawings change, because the router is new: multi-terminal nets are trees, wires written to a junction part meet at it, a wire crossing its own net is dotted, bridges sit on vertical runs, text is measured rather than squeezed, every terminal of a digital block has its own slot, and geometry is exact to three decimals. A document 0.8 rejected is rejected with the same message, except that a crossing the new router can route around now compiles. There are two new rejections: a line or Bézier wire drawn through another component's pin, which reads as a connection it is not, and a flip-flop terminal named with another variant's letter, which 0.8 drew on the first input. The [changelog](https://github.com/schemd/core/blob/main/CHANGELOG.md) lists every change.

Upgrading across 0.4 as well? See [migration](https://schemd.johnowolabiidogun.dev/docs/latest/overview#migrate) — port aliases now report their canonical terminal, and the component and connection ceilings are gone.
