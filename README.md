# @schemd/core

Compile electrical, digital, quantum and UML diagrams from text to deterministic SVG. No runtime dependencies or DOM required. Use Node.js 24+.

[API](https://schemd.johnowolabiidogun.dev/packages/core) · [Playground](https://schemd.johnowolabiidogun.dev/playground) · [Docs](https://schemd.johnowolabiidogun.dev/docs/latest/overview) · [Inspector](https://schemd.johnowolabiidogun.dev/inspector/latest)

```sh
npm install @schemd/core
```

## Compile

```ts
import { compileSchematic, parseSchematicFence } from "@schemd/core";

const fence = parseSchematicFence('schemd bounds="760x460" title="RC low-pass filter"')!;

const { svg, metrics } = compileSchematic(
  `source:VIN "AC" at (90, 150) #blue [type=voltage-ac]
resistor:R1 "1 k\\Omega" right-of VIN by 190 #amber
junction:VOUT "V_{out}" right-of R1 by 190 #cyan
capacitor:C1 "100 nF" below VOUT by 140 #cyan [orientation=down]

VIN.positive -> R1.in #blue [line]
R1.out -> VOUT.node #amber [line]
VOUT.node -> C1.in #cyan [ortho]`,
  { ...fence, mode: "full" },
);
```

Pass `render: false` to validate, place and route without writing SVG. Use `diagnoseSchematic` for line and column diagnostics.

- [Authoring guide](https://github.com/schemd/core/blob/main/docs/guide.md) covers subcircuits, labels, symbol standards, analysis, limitations and migration.
- [Directed references](https://github.com/schemd/core/blob/main/docs/annotations.md) show voltage polarity and current direction independently of wiring.
- [Component contract](https://github.com/schemd/core/blob/main/docs/contract.md) documents the machine-readable counterpart of `@schemd/core/schema`.

`verifyNetlist` checks connectivity. A clean compile does not establish electrical correctness. For untrusted input, set [resource limits](https://schemd.johnowolabiidogun.dev/docs/latest/limits) and use a worker with a timeout.

[Changes](https://github.com/schemd/core/blob/main/CHANGELOG.md) · [Contributing](./CONTRIBUTING.md) · [Support](./SUPPORT.md) · [Security](./SECURITY.md) · [MIT](./LICENSE)
