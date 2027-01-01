import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mutants = [
	{
		name: "one rendered glyph stays upright on a vertical wire",
		file: "src/symbols/quantum.ts",
		from: '/../u.test(mathLabelText(op))',
		to: 'op.length > 1',
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "a fitted rail on its own keeps the height of its mark",
		file: "src/symbols/quantum.ts",
		from: 'if (tracks === 1) {',
		to: 'if (tracks === 1 && !rails) {',
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "gate text takes its colour from a group",
		file: "src/symbols/common.ts",
		from: '\tpaintGroup(color, palette, T(\'schematic-gate-symbol\', 0, y, size, body, \' text-anchor="middle"\'));',
		to: '\t`<text ${colorAttributes(color, \'schematic-gate-symbol\', palette)} ${TEXT_PAINT} x="0" y="${y}" text-anchor="middle" font-size="${size}">${body}</text>`;',
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "the transistor enclosure is part of the shared symbol key",
		file: "src/symbols/electrical.ts",
		from: "${c.enclosure === 'none' ? '-none' : ''}",
		to: "",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "formatting keeps a transistor without its enclosure",
		file: "src/format.ts",
		from: "push('enclosure', component.enclosure);",
		to: "",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: 'a mirrored part reflects its pins',
		file: 'src/symbols/index.ts',
		from: '.mirror ? -y : y }',
		to: '.mirror ? y : y }',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'a wire leaves a mirrored part on the side of its pin',
		file: 'src/symbols/index.ts',
		from: 'normal: place(component, local.nx, local.ny)',
		to: 'normal: rotate({ x: local.nx, y: local.ny }, turnOf(component))',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'the symbol is reflected before it is turned',
		file: 'src/renderer.ts',
		from: 'rotate(${turn * 90}) scale(1 -1)',
		to: 'scale(1 -1) rotate(${turn * 90})',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'the symbol is reflected across its own axis',
		file: 'src/renderer.ts',
		from: 'scale(1 -1)',
		to: 'scale(-1 1)',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'the hotspots stand on the reflected pins',
		file: 'src/renderer.ts',
		from: 'const pt = place(c, p.x, p.y);',
		to: 'const pt = place({ ...c, mirror: false } as SchematicComponent, p.x, p.y);',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'mirror=false leaves no trace in the document',
		file: 'src/parser.ts',
		from: 'if (mirror === \'true\')',
		to: 'if (mirror)',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'only transistors and amplifiers can be mirrored',
		file: 'src/parser.ts',
		from: 'kind === \'transistor\' || kind === \'amplifier\' ? pop(\'mirror\'',
		to: '!uml ? pop(\'mirror\'',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'the schema offers the reflection of an amplifier',
		file: 'src/schema.ts',
		from: '...(kind === \'amplifier\' ? [mirror] : [])',
		to: '',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'formatting keeps the reflection',
		file: 'src/format.ts',
		from: 'if (\'mirror\' in component && component.mirror) push(\'mirror\', \'true\');',
		to: '',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'a compiled drawing says which parts are mirrored',
		file: 'src/renderer.ts',
		from: '${mirror ? \' data-mirror="true"\' : \'\'}',
		to: '',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'a recovered part keeps its reflection beside its orientation',
		file: 'src/decompile.ts',
		from: 'if (component.mirror) options.push(\'mirror=true\');',
		to: '',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: 'the geometry digest states a reflection',
		file: 'src/snapshot.ts',
		from: 'if (\'mirror\' in component && component.mirror) fields.push(\'mirror=true\');',
		to: '',
		tests: ["tests/mirror.test.ts"]
	},
	{
		name: "the NPN arrow points out along the emitter",
		file: "src/symbols/electrical.ts",
		from: "M4 18l-10-4 6-6Z",
		to: "M-4 10l10 4-6 6Z",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the PNP arrow points back to the base",
		file: "src/symbols/electrical.ts",
		from: "M-4 10l10 4-6 6Z",
		to: "M4 18l-10-4 6-6Z",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the arrow stays on the emitter inside the enclosure",
		file: "src/symbols/electrical.ts",
		from: "M4 18l-10-4",
		to: "M18 32l-10-4",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "only the IGBT has an insulated gate beside the emitter legs",
		file: "src/symbols/electrical.ts",
		from: "t.endsWith('igbt')",
		to: "false",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "a JFET arrow points into an N channel",
		file: "src/symbols/electrical.ts",
		from: "M-4 0l-10-5v10Z",
		to: "M-16 0l10-5v10Z",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the NMOS body arrow points into the channel",
		file: "src/symbols/electrical.ts",
		from: "M-2 0l10-5v10Z",
		to: "M10 0l-10-5v10Z",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "enhancement MOSFETs retain three channel segments",
		file: "src/symbols/electrical.ts",
		from: "M-4-18V-8M-4-4V4M-4 8V18",
		to: "M-4-18V18",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the MOSFET body meets its source",
		file: "src/symbols/electrical.ts",
		from: "M-4 0H12V13",
		to: "M-4 0H12V-13",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the upper FET lead ends at its port",
		file: "src/symbols/electrical.ts",
		from: "M-4-13H12V-22H42",
		to: "M-4-13H12V-22H40",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "embedded CSS cannot outline a filled arrow",
		file: "src/symbols/electrical.ts",
		from: " stroke-opacity=\"0\"",
		to: "",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "a photodiode receives light",
		file: "src/symbols/electrical.ts",
		from: "rays(p, np, type === 'led')",
		to: "rays(p, np, true)",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "a thermistor has a foot at the end of its diagonal",
		file: "src/symbols/electrical.ts",
		from: "M-26 19H-16L16-19",
		to: "M-16 19L16-19",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the wiper ends on the IEC body",
		file: "src/symbols/electrical.ts",
		from: "'M0 10' : 'M10 12'",
		to: "'M0 12' : 'M10 12'",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "an open switch reaches the output pin",
		file: "src/symbols/electrical.ts",
		from: "spst: 'M-42 0H-24L20-12M24 0H42'",
		to: "spst: 'M-42 0H-24L20-12M24-12H42'",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the SCR gate starts on its cathode bar",
		file: "src/symbols/electrical.ts",
		from: "10M10 10L22 22H34",
		to: "10M-2 8L12 22H34",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the diode output cannot bridge the varactor plates",
		file: "src/symbols/electrical.ts",
		from: "16M16-16V16",
		to: "10M16-16V16",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the switch rests on the normally closed contact",
		file: "src/symbols/electrical.ts",
		from: "L26 12H42M26-12H42",
		to: "L26-12H42M26 12H42",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the relay linkage reaches the blade",
		file: "src/symbols/electrical.ts",
		from: "M0-2V-7",
		to: "M0-2V-4",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the curved plate bows towards the positive plate",
		file: "src/symbols/electrical.ts",
		from: "Q1 0 7 18M-21-12H-13M-17-16V-8M4",
		to: "Q13 0 7 18M-21-12H-13M-17-16V-8M10",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the top face stays inside the deployment box",
		file: "src/symbols/uml.ts",
		from: "l12-10H${ur}V",
		to: "l12-10H${u(r+12)}V",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "the package tab is on the left",
		file: "src/symbols/uml.ts",
		from: "H0v12H${ur}",
		to: "H0v12H${ul}",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "the preparation lead starts at the tip",
		file: "src/symbols/quantum.ts",
		from: "M40 0H10L-10",
		to: "M40 0H0L-10",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "a negative control stays open",
		file: "src/symbols/quantum.ts",
		from: "M-42 0H-5M5 0H42",
		to: "M-42 0H42",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "target boxes interrupt the horizontal rails",
		file: "src/symbols/quantum.ts",
		from: "i < controls ? 5 : half",
		to: "i < controls ? 5 : 0",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "fitted targets connect in spatial order",
		file: "src/symbols/quantum.ts",
		from: "rails[a]! - rails[b]!",
		to: "a - b",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "rotating a gate moves the operator with its target",
		file: "src/symbols/quantum.ts",
		from: "c.controls + i, tracks",
		to: "i, tracks",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "IEC marks stay visible",
		file: "src/symbols/logic.ts",
		from: "gateLabel(c.color, IEC_SYMBOLS[c.kind], 14, 4, palette)",
		to: "''",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "a TRIAC has opposing junctions",
		file: "src/symbols/electrical.ts",
		from: "M42 0H14V18L-14 9 14 0V-18",
		to: "M42 0H14V18",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "an AC current source retains its wave",
		file: "src/symbols/electrical.ts",
		from: "M-9-11q5-8 9 0t9 0",
		to: "",
		tests: ["tests/electrical-art.test.ts"]
	},
	{
		name: "the pin check cannot reuse a marker query buffer",
		file: "src/layout.ts",
		from: "for (const e of occupied.query(reach, true))",
		to: "for (const e of candidates)",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "a reference counts the parts, labels and wires it would cover",
		file: "src/layout.ts",
		from: "\t\t\t\t\t\tcost += 1;",
		to: "\t\t\t\t\t\tcost += 0;",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "a reference never steps past a neighbouring part",
		file: "src/layout.ts",
		from: "passed[flip] = 1_000;",
		to: "passed[flip] = 0;",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "a straight wire label keeps integer midpoint arithmetic",
		file: "src/layout.ts",
		from: "return curved ? Math.hypot(dx, dy)",
		to: "return !curved ? Math.hypot(dx, dy)",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "removing a wire resolves the aliases its currents use",
		file: "src/format.ts",
		from: "a.quantity === 'current' && a.connectionIndex === index",
		to: "written.includes(a.line - 1)",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "omitted positions match the formatter and schema",
		file: "src/parser.ts",
		from: "lineNum, 'pos', ANNOTATION_DEFAULTS.pos",
		to: "lineNum, 'pos'",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "joined nets inherit the earliest segment's signal contract",
		file: "src/parser.ts",
		from: "const first = connections[root]!;",
		to: "const first = c;",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "XML escaping leaves valid surrogate pairs intact",
		file: "src/xml.ts",
		from: "new RegExp(XML_UNSAFE, 'gu')",
		to: "new RegExp(XML_UNSAFE, 'g')",
		tests: ["tests/renderer.test.ts"]
	},
	{
		name: "a closed marker keeps its trace out of a compound path",
		file: "src/renderer.ts",
		from: "\t\tconst key = ma.includes('marker-') ?",
		to: "\t\tconst key = ma.includes('marker-') && false ?",
		tests: ["tests/renderer.test.ts","tests/regressions.test.ts"]
	},
	{
		name: "a caller-supplied budget is enforced, not merely accepted",
		file: "src/limits.ts",
		from: "\t\tresolved[name] = limit as number;",
		to: "\t\tresolved[name] = resolved[name]!;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a misspelled budget field fails instead of being ignored",
		file: "src/limits.ts",
		from: "\t\tif (!CONFIGURABLE_LIMITS.includes(name)) fail",
		to: "\t\tif (false && !CONFIGURABLE_LIMITS.includes(name)) fail",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "one budget governs the whole compilation",
		file: "src/compiler.ts",
		from: "\t\tlimits: resolveSchematicLimits(limits)",
		to: "\t\tlimits",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "render: false skips SVG serialization in compileSchematic",
		file: "src/compiler.ts",
		from: "\tif (render === false) {",
		to: "\tif (false) {",
		tests: ["tests/compiler.test.ts"]
	},
	{
		name: "non-SVG compilation validates renderer options",
		file: "src/compiler.ts",
		from: "\t\tnormalizeRenderOptions(settled);",
		to: "",
		tests: ["tests/compiler.test.ts"]
	},
	{
		name: "non-boolean compile render option is rejected",
		file: "src/compiler.ts",
		from: "\tif (render !== undefined && typeof render !== 'boolean') {",
		to: "\tif (false) {",
		tests: ["tests/compiler.test.ts"]
	},
	{
		name: "open triangle interiors stay transparent",
		file: "src/renderer.ts",
		from: "d=\"M0 1 11 6 0 11Z\" fill=\"none\"",
		to: "d=\"M0 1 11 6 0 11Z\" fill=\"context-stroke\"",
		tests: ["tests/renderer.test.ts"]
	},
	{
		name: "an unconstrained axis inherits the first reference",
		file: "src/placement.ts",
		from: "\t\tlet x = seed.originX;\n\t\tlet y = seed.originY;",
		to: "\t\tlet x = 0;\n\t\tlet y = 0;",
		tests: ["tests/placement.test.ts"]
	},
	{
		name: "a direction measures from the reference body, not its origin",
		file: "src/placement.ts",
		from: "\tif (rel.port === undefined) return { ...componentExtent(c, true), originX: toMilli(c.x), originY: toMilli(c.y) };",
		to: "\tif (rel.port === undefined) return { minX: toMilli(c.x), maxX: toMilli(c.x), minY: toMilli(c.y), maxY: toMilli(c.y), originX: toMilli(c.x), originY: toMilli(c.y) };",
		tests: ["tests/placement.test.ts"]
	},
	{
		name: "the two axis gap defaults stay distinct",
		file: "src/placement.ts",
		from: "PLACEMENT_HORIZONTAL_GAP : PLACEMENT_VERTICAL_GAP) * 1000",
		to: "PLACEMENT_HORIZONTAL_GAP : PLACEMENT_HORIZONTAL_GAP) * 1000",
		tests: ["tests/placement.test.ts"]
	},
	{
		name: "the placement depth budget is enforced",
		file: "src/placement.ts",
		from: "\t\tif (chain > placementDepth) {",
		to: "\t\tif (false && chain > placementDepth) {",
		tests: ["tests/placement.test.ts"]
	},
	{
		name: "reported placements are ordered by source line",
		file: "src/placement.ts",
		from: "\treturn placements.sort((l, r) => l.line - r.line);",
		to: "\treturn placements.sort((l, r) => r.line - l.line);",
		tests: ["tests/placement.test.ts"]
	},
	{
		name: "a declaration waits for every reference it names",
		file: "src/placement.ts",
		from: "\t\t\tif (rem === 0) ready.push(dep);",
		to: "\t\t\tready.push(dep);",
		tests: ["tests/placement.test.ts"]
	},
	{
		name: "a digest only reuses routes for the requested label mode",
		file: "src/snapshot.ts",
		from: "parsedSchematicGeometry(document, canvas, fence.labels)",
		to: "parsedSchematicGeometry(document, canvas)",
		tests: ["tests/snapshot.test.ts"]
	},
	{
		name: "a digest states the precision the SVG writer uses",
		file: "src/snapshot.ts",
		from: "\treturn value.toFixed(3);",
		to: "\treturn value.toFixed(2);",
		tests: ["tests/snapshot.test.ts"]
	},
	{
		name: "a digest reports the orientation a declaration stated",
		file: "src/snapshot.ts",
		from: "\tif ('orientation' in component && component.orientation !== undefined) {",
		to: "\tif ('orientation' in component && component.orientation === undefined) {",
		tests: ["tests/snapshot.test.ts"]
	},
	{
		name: "recovery reads a curve from the path that was drawn",
		file: "src/decompile.ts",
		from: "\tif (/\\s[HV]\\s/.test(path)) return 'ortho';",
		to: "\tif (false) return 'ortho';",
		tests: ["tests/decompile.test.ts"]
	},
	{
		name: "recovery writes a CSS colour without the token sigil",
		file: "src/decompile.ts",
		from: "\tif (color.kind === 'css') return color.value;",
		to: "\tif (color.kind === 'css') return `#${color.value}`;",
		tests: ["tests/decompile.test.ts"]
	},
	{
		name: "recovery rejects a colour token the parser does not define",
		file: "src/decompile.ts",
		from: "\treturn (SEMANTIC_COLORS as readonly string[]).includes(value);",
		to: "\treturn true;",
		tests: ["tests/decompile.test.ts"]
	},
	{
		name: "recovery skips a group missing what full mode always writes",
		file: "src/decompile.ts",
		from: "\t\tif (id === undefined || kind === undefined || label === undefined || line === undefined) {",
		to: "\t\tif (id === undefined || kind === undefined) {",
		tests: ["tests/decompile.test.ts"]
	},
	{
		name: "the SVG writer refuses a chunk that overruns the budget",
		file: "src/renderer.ts",
		from: "\t\tif (bytes > this.limit - this.at) svgLimitFail(this.limit);",
		to: "\t\tif (false) svgLimitFail(this.limit);",
		tests: ["tests/byte-writer.test.ts"]
	},
	{
		name: "a rejected SVG append commits nothing",
		file: "src/renderer.ts",
		from: "\t\tif (bytes > this.limit - this.at) svgLimitFail(this.limit);",
		to: "\t\tif (bytes > this.limit - this.at) { this.at += bytes; svgLimitFail(this.limit); }",
		tests: ["tests/byte-writer.test.ts"]
	},
	{
		name: "the SVG writer reports the size it actually wrote",
		file: "src/renderer.ts",
		from: "\t\treturn this.at;",
		to: "\t\treturn this.limit;",
		tests: ["tests/byte-writer.test.ts","tests/compiler.test.ts"]
	},
	{
		name: "a branch joins the net at the end wired above it",
		file: "src/parser.ts",
		from: "c.trunk = fW ? 'from' : 'to';",
		to: "c.trunk = 'from';",
		tests: ["tests/trunk.test.ts"]
	},
	{
		name: "an instance parameter overrides the default",
		file: "src/parser.ts",
		from: "const v = supplied.get(param) ?? fb;",
		to: "const v = fb ?? supplied.get(param);",
		tests: ["tests/subcircuit.test.ts"]
	},
	{
		name: "a subcircuit cannot contain itself",
		file: "src/parser.ts",
		from: "if (stack.includes(kind!)) {",
		to: "if (false) {",
		tests: ["tests/subcircuit.test.ts"]
	},
	{
		name: "an exposed terminal resolves through every level of nesting",
		file: "src/parser.ts",
		from: "while (expanded?.instances.has(id)) {",
		to: "if (expanded?.instances.has(id)) {",
		tests: ["tests/subcircuit.test.ts"]
	},
	{
		name: "shared terminals must unify inferred nets",
		file: "src/parser.ts",
		from: "\t\tuf.tie(terminals, epKey(c.from), i);\n\t\tuf.tie(terminals, epKey(c.to), i);",
		to: "",
		tests: ["tests/topology.test.ts"]
	},
	{
		name: "equal explicit net names must unify disconnected terminals",
		file: "src/parser.ts",
		from: "\t\tif (c.net !== undefined) uf.tie(names, c.net, i);",
		to: "",
		tests: ["tests/topology.test.ts"]
	},
	{
		name: "connector labels remain routing obstacles",
		file: "src/layout.ts",
		from: "label: (route) => labelRectAt(c, midpoint(route)),",
		to: "label: () => undefined,",
		tests: ["tests/layout.test.ts"]
	},
	{
		name: "port aliases resolve to one canonical terminal",
		file: "src/parser.ts",
		from: "from.port = checkEnd(from, false);",
		to: "checkEnd(from, false);",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "vertically touching component bounds are not overlaps",
		file: "src/geom.ts",
		from: "l.maxY > r.minY",
		to: "l.maxY >= r.minY",
		tests: ["tests/layout.test.ts"]
	},
	{
		name: "overlap diagnostics follow geometry order across spatial buckets",
		file: "src/layout.ts",
		from: "seenBodies.query(cur.rect, true)",
		to: "seenBodies.query(cur.rect, false)",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a family set is derived from the registry it classifies",
		file: "src/layout.ts",
		from: "const UML = new Set<string>(UML_COMPONENT_KINDS);",
		to: "const UML = new Set<string>();",
		tests: ["tests/uml.test.ts","tests/layout.test.ts"]
	},
	{
		name: "a bridge never bulges into a neighbouring wire",
		file: "src/layout.ts",
		from: "limit = Math.min(limit, Math.floor((x - run.x) / 2));",
		to: "limit = Math.min(limit, radius);",
		tests: ["tests/layout.test.ts"]
	},
	{
		name: "pin stubs of separate nets that touch are named, not routed",
		file: "src/layout.ts",
		from: "if (identity[o.index] !== identity[s.index] && segmentContact(s.a, s.b, o.a, o.b) !== undefined) {",
		to: "if (false) {",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts"]
	},
	{
		name: "a drawn wire may not pass through a foreign terminal",
		file: "src/layout.ts",
		from: "if (segmentContact(chords[s - 1]!, chords[s]!, at, at) !== undefined) {",
		to: "if (false) {",
		tests: ["tests/layout.test.ts"]
	},
	{
		name: "a pin exit through its own text turns only beyond it",
		file: "src/layout.ts",
		from: "if (placed.normal.y < 0 && r.minY < esc.y && r.maxY > esc.y - clearance) esc = { x: esc.x, y: r.minY };",
		to: "",
		tests: ["tests/regressions.test.ts","tests/layout.test.ts"]
	},
	{
		name: "congestion cells are reported in a stable order",
		file: "src/layout.ts",
		from: "congestion: [...cells.values()].sort((l, r) => l.x - r.x || l.y - r.y),",
		to: "congestion: [...cells.values()].reverse(),",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a contested location costs every net, touching or not",
		file: "src/route.ts",
		from: "let cost = g + len * ((ge & BH_SOFT) !== 0 ? 2 : 1) + hist;",
		to: "let cost = g + len * ((ge & BH_SOFT) !== 0 ? 2 : 1);",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "no shortcut retakes a priced track",
		file: "src/route.ts",
		from: "if ((a.x !== b.x && a.y !== b.y) || sameAs(a, b) || history.size > 0) return undefined;",
		to: "if ((a.x !== b.x && a.y !== b.y) || sameAs(a, b)) return undefined;",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "a priced path is compared with the whole canvas",
		file: "src/route.ts",
		from: "if (wide.cost < found.cost) found = wide;",
		to: "if (false) found = wide;",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "routing order is geometric, not declaration order",
		file: "src/route.ts",
		from: "cmpPt(a.a, b.a) || cmpPt(a.b, b.b) || ",
		to: "",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "a short detour beats an avoidable bridge",
		file: "src/route.ts",
		from: "if (better !== undefined && better.crossings < first.crossings) return better;",
		to: "if (false) return better;",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "a tree never meets four ways",
		file: "src/route.ts",
		from: "if (deg >= 3) continue;",
		to: "",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "a junction is held two pitches off the pins",
		file: "src/route.ts",
		from: "Math.abs(pin.x - x) + Math.abs(pin.y - y) < 2 * PITCH",
		to: "Math.abs(pin.x - x) + Math.abs(pin.y - y) < 0",
		tests: ["tests/trunk.test.ts"]
	},
	{
		name: "a stub through a third body is reported",
		file: "src/route.ts",
		from: "return fail(i, 'unroutable', 0);",
		to: "",
		tests: ["tests/route.test.ts","tests/layout.test.ts"]
	},
	{
		name: "text holding an escape point cannot wall it in",
		file: "src/route.ts",
		from: "\t\t\t\tif (!holdsEscape(ob.rect)) block(ob.rect);",
		to: "\t\t\t\tblock(ob.rect);",
		tests: ["tests/regressions.test.ts","tests/layout.test.ts"]
	},
	{
		name: "torn-up copper no longer occupies the canvas",
		file: "src/route.ts",
		from: "if (p.dead || (p.a.x < win.minX",
		to: "if ((p.a.x < win.minX",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "a wire ending on another net is a contact",
		file: "src/route.ts",
		from: "if (o.net !== p.net && along >= lo(o, !h) && along <= hi(o, !h)) flag(p, o, end);",
		to: "",
		tests: ["tests/route.test.ts"]
	},
	{
		name: "the router heap prefers the deeper of two equal estimates",
		file: "src/route.ts",
		from: "g1 > g2 || (g1 === g2 && s1 < s2);",
		to: "s1 < s2;",
		tests: ["tests/route.test.ts","tests/regressions.test.ts","tests/trunk.test.ts","tests/layout.test.ts"]
	},
	{
		name: "rounding is symmetric about zero",
		file: "src/geom.ts",
		from: "const rounded = Math.floor(Math.abs(numerator) / denominator + 0.5);\n\treturn numerator < 0 ? -rounded : rounded;",
		to: "return Math.round(numerator / denominator);",
		tests: ["tests/geom.test.ts"]
	},
	{
		name: "orientation falls back to exact BigInt products",
		file: "src/geom.ts",
		from: "const limit = 67_108_864;",
		to: "const limit = Number.POSITIVE_INFINITY;",
		tests: ["tests/geom.test.ts"]
	},
	{
		name: "formatted decimals carry no trailing zeros",
		file: "src/geom.ts",
		from: "return value === 0 ? '0' : String(value / UNIT);",
		to: "return value === 0 ? '0' : (value / UNIT).toFixed(3);",
		tests: ["tests/geom.test.ts"]
	},
	{
		name: "a fourth decimal rounds the milli-unit",
		file: "src/geom.ts",
		from: "if (frac.length > 3 && frac.charCodeAt(3) >= 53) val += 1;",
		to: "",
		tests: ["tests/geom.test.ts"]
	},
	{
		name: "an unknown endpoint is reported at its token",
		file: "src/parser.ts",
		from: "fail(`Unknown component ${ep.componentId}.`, lineNum, epSpan((s) => (isTo ? s.toId : s.fromId)), 'reference');",
		to: "fail(`Unknown component ${ep.componentId}.`, lineNum, undefined, 'reference');",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "voltage arrow points from negative reference toward positive reference",
		file: "src/layout.ts",
		from: "if (isVoltage && !isSigns) half = -half;",
		to: "",
		tests: ["tests/annotations.test.ts"]
	},
	{
		name: "cross-component current annotation requires a direct wire",
		file: "src/parser.ts",
		from: "if (branch === 0) {",
		to: "if (false && branch === 0) {",
		tests: ["tests/annotations.test.ts"]
	},
	{
		name: "competing duplicate annotations on the same target and slot are rejected",
		file: "src/parser.ts",
		from: "if (prev !== undefined) {",
		to: "if (false && prev !== undefined) {",
		tests: ["tests/annotations.test.ts"]
	},
	{
		name: "a failed component is not blamed again by its wires",
		file: "src/parser.ts",
		from: "if (poisoned.has(cn.from.componentId) || poisoned.has(cn.to.componentId)) continue;",
		to: "",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "diagnostics are listed in source order",
		file: "src/parser.ts",
		from: "return reporter.diagnostics.sort((l, r) => l.line! - r.line!);",
		to: "return reporter.diagnostics;",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "a substituted line carries no column",
		file: "src/parser.ts",
		from: "if (source.shifted === true) return undefined;",
		to: "",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "copied coordinates are offset by the instance position",
		file: "src/parser.ts",
		from: "coord(syntax.x.text, dx)",
		to: "coord(syntax.x.text, 0)",
		tests: ["tests/subcircuit.test.ts"]
	},
	{
		name: "nested instance offsets compose",
		file: "src/parser.ts",
		from: "dx + parseMilli(inst[3]!), dy + parseMilli(inst[4]!)",
		to: "parseMilli(inst[3]!), parseMilli(inst[4]!)",
		tests: ["tests/subcircuit.test.ts"]
	},
	{
		name: "expansion is held to the source character budget",
		file: "src/parser.ts",
		from: "if (characters > budget) {",
		to: "if (false) {",
		tests: ["tests/subcircuit.test.ts"]
	},
	{
		name: "an alias names the terminal drawn at its point",
		file: "src/symbols/index.ts",
		from: "return ports.find((e) => e.x === local.x && e.y === local.y)?.id ?? local.id;",
		to: "return local.id;",
		tests: ["tests/ports.test.ts"]
	},
	{
		name: "reset accepts the numbered spellings of its one track",
		file: "src/symbols/quantum.ts",
		from: "if (c.kind === 'reset' && /^(in|out)1$/.test(name)) name = name.slice(0, -1);",
		to: "",
		tests: ["tests/ports.test.ts"]
	},
	{
		name: "orientation turns clockwise",
		file: "src/symbols/common.ts",
		from: "{ right: 0, down: 1, left: 2, up: 3 }",
		to: "{ right: 0, down: 3, left: 2, up: 1 }",
		tests: ["tests/ports.test.ts","tests/primitives.test.ts"]
	},
	{
		name: "a battery's long plate is on its positive terminal",
		file: "src/symbols/electrical.ts",
		from: "M -42 0 H -8 M -8 -10 V 10 M 8 -16 V 16 M 8 0 H 42",
		to: "M -42 0 H -8 M -8 -16 V 16 M 8 -10 V 10 M 8 0 H 42",
		tests: ["tests/primitives.test.ts"]
	},
	{
		name: "a current source's arrow points at its negative terminal",
		file: "src/symbols/electrical.ts",
		from: "M-12 0l10-5v10Z",
		to: "M12 0l-10-5v10Z",
		tests: ["tests/primitives.test.ts"]
	},
	{
		name: "a voltage source's plus sign sits beside its positive terminal",
		file: "src/symbols/electrical.ts",
		from: "rotate({ x: 11, y: 0 }, turnOf(c))",
		to: "rotate({ x: -11, y: 0 }, turnOf(c))",
		tests: ["tests/primitives.test.ts"]
	},
	{
		name: "a current-controlled voltage source carries its signs",
		file: "src/symbols/electrical.ts",
		from: "['voltage-dc', 'vcvs', 'ccvs']",
		to: "['voltage-dc', 'vcvs']",
		tests: ["tests/primitives.test.ts"]
	},
	{
		name: "a relation is read only where the last one ended",
		file: "src/syntax.ts",
		from: "(?:\\\\s+by\\\\s+(${DEC}))?(?:\\\\s+|$)`, 'yd');",
		to: "(?:\\\\s+by\\\\s+(${DEC}))?(?:\\\\s+|$)`, 'gd');",
		tests: ["tests/syntax.test.ts"]
	},
	{
		name: "a relative declaration needs a tail after its relations",
		file: "src/syntax.ts",
		from: "if (relations.length > 0 && cur < text.length) {",
		to: "if (relations.length > 0) {",
		tests: ["tests/syntax.test.ts"]
	},
	{
		name: "a token reports the columns it sits at",
		file: "src/syntax.ts",
		from: "const idx = m.indices?.[g];\n\treturn { text: m[g]!, start: idx ? idx[0] : 0, end: idx ? idx[1] : 0 };",
		to: "return { text: m[g]!, start: 0, end: m[g]!.length };",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "a wire sets off along its pin's axis",
		file: "src/route.ts",
		from: "const heading = mode === 'point' ? axes[0] : 0;",
		to: "const heading = 0;",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a pin is never entered from behind, along its own stub",
		file: "src/route.ts",
		from: "if (isEnd && along[idx] !== to) v |= AVOID;",
		to: "",
		tests: ["tests/layout.test.ts","tests/route.test.ts","tests/regressions.test.ts"]
	},
	{
		name: "a free pin is never passed through",
		file: "src/layout.ts",
		from: "\t\t\tif (wired.has(key)) continue;",
		to: "\t\t\tcontinue;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a wire runs inside its own component's clearance only at a price",
		file: "src/route.ts",
		from: "let cost = g + len * ((ge & BH_SOFT) !== 0 ? 2 : 1) + hist;",
		to: "let cost = g + len + hist;",
		tests: ["tests/regressions.test.ts","tests/layout.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "entering same-net copper away from the target is charged as a crossing",
		file: "src/route.ts",
		from: "if ((nf & (OWN | SAME)) !== 0 && next !== targetCell) cost += SAME_NET_CROSSING;",
		to: "if ((nf & OWN) !== 0 && next !== targetCell) cost += SAME_NET_CROSSING;",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a lead of another net is contact, not open board",
		file: "src/route.ts",
		from: "\t\t\t\t\t\tif (dir !== ndir || (flags & OTHER_END) !== 0) pen += contact;",
		to: "\t\t\t\t\t\tif (dir !== ndir) pen += contact;",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a loop is drawn along copper the net already has",
		file: "src/route.ts",
		from: "if (loops.length > 0) {",
		to: "if (false && loops.length > 0) {",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a connection end joins the tree only where it carries no arrow",
		file: "src/route.ts",
		from: "const mayJoin = freeIsTo ? w.joinFrom : w.joinTo;",
		to: "const mayJoin = freeIsTo ? w.joinTo : w.joinFrom;",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "equal-key drafts are ordered by their endpoints, not by source order",
		file: "src/route.ts",
		from: " || cmpText(sigOf(a), sigOf(b)));",
		to: ");",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a same-net crossing is marked with a dot",
		file: "src/layout.ts",
		from: "for (const dot of dots.values()) append(joins, order[dot.top]!, dot);",
		to: "",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "the renderer draws every same-net dot, not only the junction",
		file: "src/renderer.ts",
		from: " + joins.map((p) => dot(p, true)).join('');",
		to: ";",
		tests: ["tests/renderer.test.ts","tests/regressions.test.ts"]
	},
	{
		name: "the renderer draws the dot where a wire joins its net",
		file: "src/renderer.ts",
		from: " + (junction ? dot(junction, true) : '')",
		to: "",
		tests: ["tests/renderer.test.ts","tests/regressions.test.ts"]
	},
	{
		name: "copper drawn twice on one row is one crossing",
		file: "src/layout.ts",
		from: "\t\t\t\t\tif (run.y === lastY) continue;\n",
		to: "",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a bridge stops short of its own net joining the run",
		file: "src/layout.ts",
		from: "if (d <= radius) limit = Math.min(limit, Math.floor((d - 1) / 1000) * 1000);",
		to: "if (d <= radius) limit = Math.min(limit, radius);",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a lead is never run through another body",
		file: "src/layout.ts",
		from: "if (!(facing && (e.owner === c.from.componentId || e.owner === c.to.componentId)) && segmentEntersRect(s.a, s.b, e.rect)) {",
		to: "if (e.owner !== c.from.componentId && e.owner !== c.to.componentId && segmentEntersRect(s.a, s.b, e.rect)) {",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a lead is never run into a free pin",
		file: "src/layout.ts",
		from: "} else if (e.pin !== undefined && freeHit === undefined && segmentContact(s.a, s.b, e.point!, e.point!) !== undefined) {",
		to: "} else if (false) {",
		tests: ["tests/layout.test.ts","tests/regressions.test.ts","tests/route.test.ts","tests/trunk.test.ts"]
	},
	{
		name: "a register numbers its extra inputs from two",
		file: "src/symbols/logic.ts",
		from: "return mk(range('in', c.inputs, true),",
		to: "return mk(range('in', c.inputs),",
		tests: ["tests/ports.test.ts","tests/regressions.test.ts","tests/layout.test.ts"]
	},
	{
		name: "hand-built buffers can omit the variant",
		file: "src/symbols/logic.ts",
		from: "c.variant?.startsWith('tristate')",
		to: "c.variant!.startsWith('tristate')",
		tests: ["tests/symbol-art.test.ts"]
	},
	{
		name: "a tristate buffer draws its enable lead to the pin",
		file: "src/symbols/logic.ts",
		from: "P(p, 'M 0 42 V 10.154')",
		to: "P(p, 'M 0 24 V 12')",
		tests: ["tests/ports.test.ts"]
	},
	{
		name: "a splitter's tap is its first output",
		file: "src/symbols/logic.ts",
		from: "if (c.kind === 'bus' && name === 'tap') return pts[left.length];",
		to: "if (c.kind === 'bus' && name === 'tap') return undefined;",
		tests: ["tests/ports.test.ts","tests/regressions.test.ts","tests/parser.test.ts"]
	},
	{
		name: "text that fits is never compressed",
		file: "src/symbols/common.ts",
		from: "return mathLabelTextWidthAt(value, fontSize) <= maximum ?",
		to: "return mathLabelTextWidthAt(value, fontSize) < 0 ?",
		tests: ["tests/renderer.test.ts","tests/uml.test.ts","tests/snapshot.test.ts","tests/math-label.test.ts"]
	},
	{
		name: "bold text is measured wider",
		file: "src/math-label.ts",
		from: "const BOLD_FACTOR = 1.043;",
		to: "const BOLD_FACTOR = 1;",
		tests: ["tests/math-label.test.ts","tests/uml.test.ts","tests/renderer.test.ts"]
	},
	{
		name: "a parsed label is frozen before it is shared",
		file: "src/math-label.ts",
		from: "const frozen = Object.freeze(segments.map((s) => Object.freeze(s)));",
		to: "const frozen = segments;",
		tests: ["tests/math-label.test.ts"]
	},
	{
		name: "a placement failure takes its dependants down silently",
		file: "src/placement.ts",
		from: "\tfor (const id of [...failed]) abandon(id);\n",
		to: "",
		tests: ["tests/placement.test.ts","tests/diagnose.test.ts","tests/parser.test.ts","tests/regressions.test.ts"]
	},
	{
		name: "a cycle is reported once, not once per member",
		file: "src/placement.ts",
		from: "\t\tfor (const m of cycle) abandon(m);\n",
		to: "",
		tests: ["tests/placement.test.ts","tests/diagnose.test.ts","tests/parser.test.ts"]
	},
	{
		name: "left-of mirrors right-of exactly",
		file: "src/placement.ts",
		from: "else if (rel.kind === 'left-of') x = rg.minX - gap - atOrigin.maxX;",
		to: "else if (rel.kind === 'left-of') x = rg.minX - gap - atOrigin.maxX + 1;",
		tests: ["tests/placement.test.ts"]
	},
	{
		name: "a lead stops before the text beside a test point",
		file: "src/layout.ts",
		from: "[TEXT_WIRE_CLEARANCE, 0]",
		to: "[TEXT_WIRE_CLEARANCE]",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a junction has no lead: its wires leave the node itself",
		file: "src/layout.ts",
		from: "\t\tif (isMeetingPoint(comp)) {\n\t\t\tconst res = { placed, comp, term: { owner, point: placed.point, escape: placed.point } };\n\t\t\ttermCache.set(key, res);\n\t\t\treturn res;\n\t\t}\n",
		to: "",
		tests: ["tests/regressions.test.ts","tests/trunk.test.ts","tests/layout.test.ts"]
	},
	{
		name: "a junction's body never stands in its own wires' way",
		file: "src/layout.ts",
		from: "kind: isMeetingPoint(c) ? 'node' : 'body', rect: body }",
		to: "kind: 'body', rect: body }",
		tests: ["tests/regressions.test.ts","tests/trunk.test.ts","tests/layout.test.ts"]
	},
	{
		name: "a wire written to a junction part is drawn to it",
		file: "src/layout.ts",
		from: "\t\t\tmeetTo: isMeetingPoint(ends.to.comp),",
		to: "\t\t\tmeetTo: false,",
		tests: ["tests/regressions.test.ts","tests/trunk.test.ts","tests/layout.test.ts"]
	},
	{
		name: "a wire written from a junction or a test point is drawn from it",
		file: "src/layout.ts",
		from: "\t\t\tmeetFrom: isMeetingPoint(ends.from.comp),",
		to: "\t\t\tmeetFrom: false,",
		tests: ["tests/regressions.test.ts","tests/trunk.test.ts","tests/layout.test.ts"]
	},
	{
		name: "a net enters the circle of a test point along the lines through its centre alone",
		file: "src/layout.ts",
		from: "if (c.kind === 'testpoint' && wired.has(`${c.id}.node`)) {",
		to: "if (false) {",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a test point that nothing is wired to moves no wire",
		file: "src/layout.ts",
		from: "if (c.kind === 'testpoint' && wired.has(`${c.id}.node`)) {",
		to: "if (c.kind === 'testpoint') {",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a wire turns towards a test point beyond the length of a diamond there",
		file: "src/route.ts",
		from: "\t\t\t\t\t\tpen += shut(cx, ry);",
		to: "",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the lead of a pin that ends beside a test point is a turn too",
		file: "src/route.ts",
		from: "\t\t\t\t\t\t\tpen += shut(nx, ny);",
		to: "",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the short way of the search turns no closer than the search itself",
		file: "src/route.ts",
		from: " && shut(h ? targetX : cx, h ? ry : targetY) === 0",
		to: "",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a run as long as the marker is too short",
		file: "src/route.ts",
		from: "manDist(t.point, at) > 12_000",
		to: "manDist(t.point, at) >= 12_000",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "there is a line to turn at just beyond a diamond",
		file: "src/route.ts",
		from: "if (far) for (const d of [-13_000, 13_000])",
		to: "if (false) for (const d of [-13_000, 13_000])",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "only the wire that carries a diamond turns further out",
		file: "src/layout.ts",
		from: "far: comp.kind === 'testpoint' && (marker === 'triangle' || marker === 'diamond')",
		to: "far: comp.kind === 'testpoint'",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a wire that must reach a point goes before the ones that can join its net",
		file: "src/route.ts",
		from: "(goesFirst(bw, bf ? bw.joinFrom : bw.joinTo) - goesFirst(aw, af ? aw.joinFrom : aw.joinTo) ||",
		to: "(",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a net without a route is drawn again with its arrowheads first",
		file: "src/route.ts",
		from: "for (const first of [1, 2, 3])",
		to: "for (const first of [1])",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a net with a diamond and an arrowhead has a third try, with both first",
		file: "src/route.ts",
		from: "for (const first of [1, 2, 3])",
		to: "for (const first of [1, 2])",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a net is drawn again in the order of its parts before every marker goes first",
		file: "src/route.ts",
		from: "for (const first of [1, 2, 3])",
		to: "for (const first of [1, 3])",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the first try puts only the open markers first",
		file: "src/route.ts",
		from: "for (const first of [1, 2, 3])",
		to: "for (const first of [3, 2])",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a net that has a route keeps its order, arrowheads or not",
		file: "src/route.ts",
		from: "unit.first !== 1 && !join",
		to: "!join",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "only a wire that cannot join its net goes first on a later try",
		file: "src/route.ts",
		from: "unit.first !== 1 && !join",
		to: "unit.first !== 1",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a wire with an open marker goes first",
		file: "src/route.ts",
		from: "+(w.from.far || w.to.far ? unit.first !== 2 : ",
		to: "+(w.from.far || w.to.far ? false : ",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a net without a route with its open markers first is drawn again without that",
		file: "src/route.ts",
		from: "+(w.from.far || w.to.far ? unit.first !== 2 : ",
		to: "+(w.from.far || w.to.far ? true : ",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the open markers go first again on the third try",
		file: "src/route.ts",
		from: "+(w.from.far || w.to.far ? unit.first !== 2 : ",
		to: "+(w.from.far || w.to.far ? unit.first === 1 : ",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a marked end is found from the next cell of the index",
		file: "src/route.ts",
		from: "unit.far.add(t, inflate(spanOf(t.point, t.point), 12_000))",
		to: "unit.far.add(t, spanOf(t.point, t.point))",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the other wires of a net leave a diamond room to be followed",
		file: "src/route.ts",
		from: "Infinity : 2 * BEND",
		to: "Infinity : 0",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the other wires of a net turn close to a diamond where there is no other way",
		file: "src/route.ts",
		from: "Infinity : 2 * BEND",
		to: "Infinity : Infinity",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the wire that carries a diamond never turns close to it",
		file: "src/route.ts",
		from: "t === wire.from || t === wire.to ? Infinity : 2 * BEND",
		to: "2 * BEND",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "wires meet at a test point as they do at a junction",
		file: "src/layout.ts",
		from: "c.kind === 'junction' || c.kind === 'testpoint';",
		to: "c.kind === 'junction';",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a junction's text sits beside its dot",
		file: "src/layout.ts",
		from: "c.kind === 'testpoint' || (!centred && c.kind === 'junction');",
		to: "c.kind === 'testpoint';",
		tests: ["tests/regressions.test.ts","tests/trunk.test.ts","tests/layout.test.ts"]
	},
	{
		name: "the text of a test point sits beside its circle",
		file: "src/layout.ts",
		from: "c.kind === 'testpoint' || (!centred && c.kind === 'junction');",
		to: "!centred && c.kind === 'junction';",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a part beside a test point is placed clear of its text",
		file: "src/layout.ts",
		from: "c.kind === 'testpoint' || (!centred && c.kind === 'junction');",
		to: "!centred && isMeetingPoint(c);",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a part beside a junction stays where it was",
		file: "src/layout.ts",
		from: "c.kind === 'testpoint' || (!centred && c.kind === 'junction');",
		to: "isMeetingPoint(c);",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a lower limit in a message is rounded up",
		file: "src/layout.ts",
		from: "(up ? v + 999 : v) / 1000",
		to: "v / 1000",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "an upper limit in a message is rounded down",
		file: "src/layout.ts",
		from: "(up ? v + 999 : v) / 1000",
		to: "(v + 999) / 1000",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the color decides which connection of a loop is on top",
		file: "src/layout.ts",
		from: ".sort((a, b) => cmpText(connections[a]!.color.value, connections[b]!.color.value));",
		to: ";",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a loop in one net leaves the paint order of the other nets alone",
		file: "src/layout.ts",
		from: "const looped = (i: number) => nets.has(net(i));",
		to: "const looped = (i: number) => nets.size > 0 || i < 0;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "crossing junctions inherit the top painted wire's color",
		file: "src/layout.ts",
		from: "dot.top = Math.max(dot.top, rank[i]!, rank[run.index]!);",
		to: "dot.top = Math.max(rank[i]!, rank[run.index]!);",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "crossing junction ownership compares paint rank, not source index",
		file: "src/layout.ts",
		from: "rank[w] = at;",
		to: "rank[w] = w;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "SVG recovery restores the order of the source",
		file: "src/decompile.ts",
		from: ".sort((a, b) => a[0] - b[0])",
		to: "",
		tests: ["tests/decompile.test.ts"]
	},
	{
		name: "UML connectors with a loop are told apart by the ends they share",
		file: "src/layout.ts",
		from: "connections[i]!.netId ?? wires.find(i);",
		to: "connections[i]!.netId;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "SVG recovery orders the wires of a subcircuit by the id of their trace",
		file: "src/decompile.ts",
		from: "?.[1] ?? line)",
		to: " && line)",
		tests: ["tests/decompile.test.ts"]
	},
	{
		name: "the text of a test point is measured before its sheet is accepted",
		file: "src/layout.ts",
		from: "(!meets && c.kind !== 'ic'",
		to: "(c.kind !== 'junction' && c.kind !== 'ic'",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "two connectors between the same sides are ordered by how they look",
		file: "src/route.ts",
		from: ",${w.look}`;",
		to: "`;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "two wires of a net between the same pins are ordered by how they look",
		file: "src/route.ts",
		from: "\t\t\t\t\tcmpText(aw.look, bw.look) ||\n",
		to: "",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the marker of a wire is part of how it looks",
		file: "src/layout.ts",
		from: "[c.label, c.markerStart, c.markerEnd, c.color.value, c.width, c.dashed]",
		to: "[c.label, c.markerStart, c.color.value, c.width, c.dashed]",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "the color of a wire is part of how it looks",
		file: "src/layout.ts",
		from: "[c.label, c.markerStart, c.markerEnd, c.color.value, c.width, c.dashed]",
		to: "[c.label, c.markerStart, c.markerEnd, c.width, c.dashed]",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "text set beside a part starts at its anchor",
		file: "src/renderer.ts",
		from: "\t\t\t\tconst ta = t.a === undefined ? '' : ` text-anchor=\"${t.a}\"`;",
		to: "\t\t\t\tconst ta = '';",
		tests: ["tests/regressions.test.ts","tests/labels.test.ts"]
	},
	{
		name: "a part's extent covers text set beside it",
		file: "src/layout.ts",
		from: "for (const t of labelRects(c, defaultLabels, centred)) includeRect(box, t);",
		to: "for (const t of labelRects(c, defaultLabels, centred)) growRect(box, t.minX, t.minY, box.maxX, t.maxY);",
		tests: ["tests/regressions.test.ts","tests/layout.test.ts","tests/topology.test.ts","tests/parser.test.ts"]
	},
	{
		name: "a junction's dot keeps out every other net",
		file: "src/route.ts",
		from: "\t\t\t\tif (!own.has(ob.owner)) block(ob.rect);",
		to: "\t\t\t\tif (false) block(ob.rect);",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a ket closes with an angle bracket, not the command's text",
		file: "src/math-label.ts",
		from: "rangle ⟩ ",
		to: "",
		tests: ["tests/math-label.test.ts"]
	},
	{
		name: "a junction with every side taken joins its net's copper instead",
		file: "src/route.ts",
		from: "\t\t\tif (path === undefined && meet && mayJoin && !first) {",
		to: "\t\t\tif (false) {",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "placement measures from a junction's centred rows",
		file: "src/placement.ts",
		from: "componentExtent(c, true)",
		to: "componentExtent(c, false)",
		tests: ["tests/regressions.test.ts","tests/placement.test.ts"]
	},
	{
		name: "a reference to a declaration that already failed is not reported as undeclared",
		file: "src/placement.ts",
		from: "\t\t\tif (ref === undefined && failedDeclarations?.has(rel.ref)) {",
		to: "\t\t\tif (false) {",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "connections are still checked after a placement fails",
		file: "src/parser.ts",
		from: "\tfor (let ci = 0; ci < connections.length; ci += 1) {",
		to: "\tif (reporter.failed) return undefined;\n\tfor (let ci = 0; ci < connections.length; ci += 1) {",
		tests: ["tests/diagnose.test.ts"]
	},
	{
		name: "options with no bounds ask for a measured sheet",
		file: "src/limits.ts",
		from: "\tif (raw === undefined || raw === 'auto') return 'auto';",
		to: "\tif (raw === 'auto') return 'auto';",
		tests: ["tests/auto-canvas.test.ts"]
	},
	{
		name: "a fence with no bounds asks for a measured sheet",
		file: "src/parser.ts",
		from: "\tlet bounds: SchematicBounds | 'auto' = 'auto';",
		to: "\tlet bounds: SchematicBounds | 'auto' = { width: 64, height: 64 };",
		tests: ["tests/auto-canvas.test.ts"]
	},
	{
		name: "a measured sheet keeps its margin around the drawing",
		file: "src/layout.ts",
		from: "\tconst margin = SCHEMATIC_SHEET_MARGIN * 1000;",
		to: "\tconst margin = 0;",
		tests: ["tests/auto-canvas.test.ts"]
	},
	{
		name: "a measured sheet holds its wire labels",
		file: "src/layout.ts",
		from: "\t\tif (cn.label !== undefined) includeRect(box, wireLabelRect(cn, route)!);",
		to: "\t\tvoid cn;",
		tests: ["tests/auto-canvas.test.ts"]
	},
	{
		name: "a measured sheet has no edge for an origin to be outside of",
		file: "src/parser.ts",
		from: "\tif (fence.bounds === 'auto') return undefined;",
		to: "\tif (fence.bounds === 'auto') fence = { ...fence, bounds: { width: 64, height: 64 } };",
		tests: ["tests/auto-canvas.test.ts"]
	},
	{
		name: "the surface starts where a measured sheet starts",
		file: "src/renderer.ts",
		from: "\tconst origin = sheet.x === 0 && sheet.y === 0 ? '' : ` x=\"${sheet.x}\" y=\"${sheet.y}\"`;",
		to: "\tconst origin = '';",
		tests: ["tests/auto-canvas.test.ts"]
	},
	{
		name: "a declaration with no position is a head and then a colour or an option block",
		file: "src/syntax.ts",
		from: "relations.length === 0 && UNPLACED_TAIL.test(head[4]!) && !PLACEMENT_WORD.test(head[4]!)",
		to: "relations.length === 0 && !PLACEMENT_WORD.test(head[4]!)",
		tests: ["tests/draft.test.ts", "tests/placement.test.ts"]
	},
	{
		name: "a placement word alone is not a colour",
		file: "src/syntax.ts",
		from: "relations.length === 0 && UNPLACED_TAIL.test(head[4]!) && !PLACEMENT_WORD.test(head[4]!)",
		to: "relations.length === 0 && UNPLACED_TAIL.test(head[4]!)",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "the draft follows a wire the way it was written before it follows one backwards",
		file: "src/draft.ts",
		from: "if (wire.forward && open(wire)) commit(",
		to: "if (open(wire)) commit(",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "a pin at its part's centre has no side",
		file: "src/draft.ts",
		from: "pin.point.x === toMilli(part.x) && pin.point.y === toMilli(part.y);",
		to: "false;",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "a drafted part keeps clear of every part already down",
		file: "src/draft.ts",
		from: "const clearance = DRAFT_CLEARANCE * 1000;",
		to: "const clearance = 0;",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "a part too close to its own neighbour moves out, not aside",
		file: "src/draft.ts",
		from: "if (crowd(subject, point.x, point.y, anchor) !== 1) break;",
		to: "if (crowd(subject, point.x, point.y, anchor) !== 0) break;",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "an author's position is never drafted over",
		file: "src/draft.ts",
		from: "const open = (wire: { readonly other: SchematicComponent }): boolean => drafted.has(wire.other) && !placed.has(wire.other);",
		to: "const open = (wire: { readonly other: SchematicComponent }): boolean => !placed.has(wire.other);",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "a relation that reaches a drafted part waits for the draft",
		file: "src/parser.ts",
		from: "if (late.has(e.component.id) || !e.relations.some((r) => late.has(r.ref))) continue;",
		to: "if (true) continue;",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "a document with no stated position starts at the draft origin",
		file: "src/draft.ts",
		from: "\tif (wholeDocument) {",
		to: "\tif (false) {",
		tests: ["tests/draft.test.ts"]
	},
	{
		name: "a junction its net's copper already runs through joins the tree there",
		file: "src/route.ts",
		from: "\t\t\t\tfor (let at = 1; at < path.length; at += 1) walkSeg(meetIdx, pts, path[at - 1]!, path[at]!, markConn);",
		to: "\t\t\t\tvoid meetIdx;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "a fitted gate never reads a part still to fit",
		file: "src/fit.ts",
		from: "far.componentId === c.id || pending.has(far.componentId)) continue;",
		to: "far.componentId === c.id) continue;",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "a pin wired only to its own part is not lined up with itself",
		file: "src/fit.ts",
		from: "if (far.componentId === c.id || pending.has",
		to: "if (pending.has",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "the nearest partner decides",
		file: "src/fit.ts",
		from: "if (dx < bestDx ||",
		to: "if (dx > bestDx ||",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "equally near partners go to the higher one",
		file: "src/fit.ts",
		from: "(pt.y < bestY ||",
		to: "(pt.y > bestY ||",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "a rail prefers its input's wire to its output's",
		file: "src/fit.ts",
		from: "arrival(c, p.id, connections, byId, pending) ?? arrival(c, outs[i]!.id, connections, byId, pending)",
		to: "arrival(c, outs[i]!.id, connections, byId, pending) ?? arrival(c, p.id, connections, byId, pending)",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "unwired terminals before the first wired one extend upward",
		file: "src/fit.ts",
		from: "if (i < first) return known[first]! - (first - i) * pitch;",
		to: "if (i < first) return known[first]! + (first - i) * pitch;",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "rails the least gap apart are accepted",
		file: "src/fit.ts",
		from: "if (lv - uv < FIT_GAP * 1000) {",
		to: "if (lv - uv <= FIT_GAP * 1000) {",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "pins the least gap apart are accepted",
		file: "src/fit.ts",
		from: "if (lo - up >= FIT_GAP * 1000) continue;",
		to: "if (lo - up > FIT_GAP * 1000) continue;",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "a fitted part is centred between its wires",
		file: "src/fit.ts",
		from: "\tconst centre = roundDiv(order[0]![0] + order.at(-1)![0], 2);",
		to: "\tconst centre = order[0]![0];",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "a fitted body never shrinks below its usual height",
		file: "src/fit.ts",
		from: "const height = Math.max(c.bodyHeight * 1000, 2 * (reach + pitch));",
		to: "const height = 2 * (reach + pitch);",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "an alignment at a terminal lines that terminal up",
		file: "src/placement.ts",
		from: "else y = rg.originY - (rel.at === undefined ? 0 : resolvePlaced(originComp, rel.at)!.point.y);",
		to: "else y = rg.originY;",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "fitted gates with different rails never share one drawing",
		file: "src/symbols/quantum.ts",
		from: "symbol: (c) => (c.rails === undefined ? 'cnot' : `cnot-${c.rails.join('_')}`)",
		to: "symbol: () => 'cnot'",
		tests: ["tests/fit.test.ts"]
	},
	{
		name: "a junction end partway along copper is a node of the copper graph",
		file: "src/route.ts",
		from: "\t\tfor (const p of ends) pts.set(pointKey(p), p);",
		to: "\t\tvoid ends;",
		tests: ["tests/regressions.test.ts"]
	},
	{
		name: "an absolute declaration may leave its label out",
		file: "src/syntax.ts",
		from: "const COMP_SRC = `^(${ID}):(${ID})(?:\\\\s+\"([^\"]+)\")?",
		to: "const COMP_SRC = `^(${ID}):(${ID})\\\\s+\"([^\"]+)\"",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "a relative declaration may leave its label out",
		file: "src/syntax.ts",
		from: "const HEAD = new RegExp(`^(${ID}):(${ID})(?:\\\\s+\"([^\"]+)\")?",
		to: "const HEAD = new RegExp(`^(${ID}):(${ID})\\\\s+\"([^\"]+)\"",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "a part declared without a label has the empty label",
		file: "src/parser.ts",
		from: "const label = syntax.label?.text ?? '';\n\t\t\tconst tailRaw = syntax.tail.text;",
		to: "const label = syntax.label?.text ?? syntax.id.text;\n\t\t\tconst tailRaw = syntax.tail.text;",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "a part without a label draws no label row",
		file: "src/renderer.ts",
		from: "\t\t\t\tif (t.lb) {",
		to: "\t\t\t\tif (true) {",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "a part without a label leaves it out of its accessible name",
		file: "src/renderer.ts",
		from: "${c.kind}${c.label === '' ? '' : `, ${mathLabelText(c.label)}`}",
		to: "${c.kind}${`, ${mathLabelText(c.label)}`}",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "wires need not keep clear of a label row that is not drawn",
		file: "src/layout.ts",
		from: "...(t.lb ? [row(t.lw, t.ly)] : [])",
		to: "row(t.lw, t.ly)",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "a part without a label decompiles without one",
		file: "src/decompile.ts",
		from: "${component.id}${component.label === '' ? '' : ` \"${component.label}\"`} at (",
		to: "${component.id} \"${component.label}\" at (",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "a swap has no controls until it is given some",
		file: "src/schema.ts",
		from: "qFit(['swap'], [count('controls', 0)",
		to: "qFit(['swap'], [count('controls', 1)",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "a buffer's terminal counts are fixed at one",
		file: "src/schema.ts",
		from: "count('inputs', 1, 1, 1), count('outputs', 1, 1, 1), orientation]);",
		to: "count('inputs', 1), count('outputs', 1, 1, 1), orientation]);",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "a full adder defaults to three inputs",
		file: "src/schema.ts",
		from: "count('inputs', 2, 1, 32, { full: 3 })",
		to: "count('inputs', 2, 1, 32, { full: 2 })",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "a stereotype needs at least one character",
		file: "src/schema.ts",
		from: "text('stereotype', 1, 128)",
		to: "text('stereotype', 0, 128)",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "an IC needs one pin on some side",
		file: "src/schema.ts",
		from: "requiresOneOf: ['left', 'right', 'top', 'bottom'],",
		to: "requiresOneOf: ['left', 'right', 'top'],",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "ports are asked of the parser with the options given",
		file: "src/schema.ts",
		from: "const raw = options[opt.name];",
		to: "const raw = undefined;",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "a ports error carries no line, since there is no document",
		file: "src/schema.ts",
		from: "if (findOpt(key) === undefined) err(`Option ${key} is not supported.`);",
		to: "if (findOpt(key) === undefined) throw new SchematicSyntaxError(`Option ${key} is not supported.`, 1);",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "a per-component labels option overrides the fence default",
		file: "src/layout.ts",
		from: "\tconst mode = c.labels ?? defaultLabels;",
		to: "\tconst mode = defaultLabels;",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "hiding designators omits them from both rendering and layout",
		file: "src/layout.ts",
		from: "\tconst id = mode === 'both' || mode === 'id';",
		to: "\tconst id = true;",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "label-pos=top stacks designator above the label",
		file: "src/layout.ts",
		from: "dy: top && both ? base - 17 : base",
		to: "dy: base",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "label-pos=left places text to the left of the component body",
		file: "src/layout.ts",
		from: "x: (left ? -1 : 1) * (fromMilli(hwM) + 8)",
		to: "x: fromMilli(hwM) + 8",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "changing fence labels invalidates cached geometry",
		file: "src/route-cache.ts",
		from: "${labels === 'both' ? '' : `|${labels}`}",
		to: "",
		tests: ["tests/labels.test.ts"]
	},
	{
		name: "math spacing escapes expand to spaces",
		file: "src/math-label.ts",
		from: "if (next === ',' || next === ';' || next === ':' || next === ' ') return { text: ' ', end: index + 2 };",
		to: "if (false) return { text: ' ', end: index + 2 };",
		tests: ["tests/math-label.test.ts"]
	},
	{
		name: "upright text commands strip their command name",
		file: "src/math-label.ts",
		from: "if (cmd === 'text' || cmd === 'mathrm' || cmd === 'rm') return { text: '', end };",
		to: "if (false) return { text: '', end };",
		tests: ["tests/math-label.test.ts"]
	},
	{
		name: "Greek uppercase skips unassigned code point U+03A2",
		file: "src/math-label.ts",
		from: "if (i !== 17) MATH_SYMBOLS[name[0]!.toUpperCase() + name.slice(1)] = String.fromCharCode(0x391 + i);",
		to: "if (false) MATH_SYMBOLS[name[0]!.toUpperCase() + name.slice(1)] = String.fromCharCode(0x391 + i);",
		tests: ["tests/math-label.test.ts"]
	},
	{
		name: "the Markdown grammar accepts the full title length allowed by the parser",
		file: "src/grammar.ts",
		from: "maxLength: MAX_TITLE_LENGTH",
		to: "maxLength: 256",
		tests: ["tests/grammar.test.ts"]
	},
	{
		name: "grammar math symbol table includes uppercase Greek except U+03A2",
		file: "src/grammar.ts",
		from: "export const SCHEMATIC_MATH_COMMANDS: Readonly<Record<string, string>> = MATH_SYMBOLS;",
		to: "export const SCHEMATIC_MATH_COMMANDS: Readonly<Record<string, string>> = F(Object.fromEntries(Object.entries(MATH_SYMBOLS).filter(([k]) => k[0] === k[0]!.toLowerCase())));",
		tests: ["tests/grammar.test.ts"]
	},
	{
		name: "GBNF grammar enumerates every registered component kind",
		file: "src/grammar.ts",
		from: "`kind ::= ${quotedList(COMPONENT_KINDS)}`",
		to: "`kind ::= \"resistor\"`",
		tests: ["tests/grammar.test.ts"]
	},
	{
		name: "structured diagnostics strip the Line N prefix from SchematicSyntaxError",
		file: "src/diagnostics.ts",
		from: "return input.message.slice(`Line ${input.line}: `.length);",
		to: "return input.message;",
		tests: ["tests/diagnostics-subpath.test.ts"]
	},
	{
		name: "label overlap audit ignores enclosing UML containers",
		file: "src/diagnostics.ts",
		from: "if (b.component.id === a.owner || isEnclosingContainer(b.component, a.owner)) continue;",
		to: "if (b.component.id === a.owner) continue;",
		tests: ["tests/diagnostics-subpath.test.ts"]
	},
	{
		name: "label overlap audit detects wire crossings through labels",
		file: "src/diagnostics.ts",
		from: "if (segmentEntersRect(seg.a, seg.b, a.rect)) {",
		to: "if (false && segmentEntersRect(seg.a, seg.b, a.rect)) {",
		tests: ["tests/diagnostics-subpath.test.ts"]
	},
	{
		name: "materializePlacements leaves subcircuit bodies untouched",
		file: "src/format.ts",
		from: "if (isSubcircuitOpen(trimmed)) {\n\t\t\tinSubcircuit = true;\n\t\t\tcontinue;\n\t\t}",
		to: "if (false && isSubcircuitOpen(trimmed)) {\n\t\t\tinSubcircuit = true;\n\t\t\tcontinue;\n\t\t}",
		tests: ["tests/format.test.ts"]
	},
	{
		name: "materializePlacements keeps relative declarations unless includeRelative is true",
		file: "src/format.ts",
		from: "if (decl.form === 'relative' && !includeRelative) return;",
		to: "if (false && decl.form === 'relative' && !includeRelative) return;",
		tests: ["tests/format.test.ts"]
	},
	{
		name: "patchSchematicSource removes dangling connections on component removal by default",
		file: "src/format.ts",
		from: "if (edit.removeConnections !== false) {",
		to: "if (edit.removeConnections === true) {",
		tests: ["tests/format.test.ts"]
	},
	{
		name: "IEC resistors draw a rectangular body instead of zigzag",
		file: "src/symbols/electrical.ts",
		from: "const iec = c.standard === 'iec';",
		to: "const iec = false;",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "sheet-level standard=iec propagates to resistors, fixed inductors, and logic gates",
		file: "src/parser.ts",
		from: "const useIec = normalized.standard === 'iec' && (kind === 'resistor' || kind === 'inductor' || (CLASSICAL_GATE_KINDS as readonly string[]).includes(kind));",
		to: "const useIec = false;",
		tests: ["tests/v17-features.test.ts", "tests/v19-features.test.ts"]
	},
	{
		name: "IEC fixed inductors draw a solid filled rectangle instead of IEEE coils",
		file: "src/symbols/electrical.ts",
		from: "\t\tif (c.standard === 'iec') {\n\t\t\treturn P(p, 'M -42 0 H -26 M 26 0 H 42') + R(np, -26, -8, 52, 16);\n\t\t}",
		to: "\t\tif (false && c.standard === 'iec') {\n\t\t\treturn P(p, 'M -42 0 H -26 M 26 0 H 42') + R(np, -26, -8, 52, 16);\n\t\t}",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "coupled and transformer inductors reject explicit standard=iec",
		file: "src/symbols/electrical.ts",
		from: "if (k === 'inductor' && passiveType !== 'fixed' && standard === 'iec') {",
		to: "if (false && k === 'inductor' && passiveType !== 'fixed' && standard === 'iec') {",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "sheet-level standard=iec skips non-fixed inductors",
		file: "src/parser.ts",
		from: "useIec && !attrs.has('standard') && (kind !== 'inductor' || (attrs.get('type') ?? 'fixed') === 'fixed')",
		to: "useIec && !attrs.has('standard')",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "formatter preserves standard=ieee on fixed inductors under an IEC fence",
		file: "src/format.ts",
		from: "if (k === 'resistor' || (k === 'inductor' && (passive.passiveType ?? 'fixed') === 'fixed')) {",
		to: "if (k === 'resistor') {",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "schema enforces valuesByType on enum options such as inductor standard",
		file: "src/schema.ts",
		from: "const allowed = opt.valuesByType?.[chosenType] ?? opt.values;",
		to: "const allowed = opt.values;",
		tests: ["tests/schema.test.ts"]
	},
	{
		name: "transformer omits iron core bars when core=air",
		file: "src/symbols/electrical.ts",
		from: "const core = c.core === 'iron' ? P(p, 'M -2 -22 V 22 M 2 -22 V 22') : '';",
		to: "const core = P(p, 'M -2 -22 V 22 M 2 -22 V 22');",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "transformer distinguishes same and opposite polarity dot placement",
		file: "src/symbols/electrical.ts",
		from: "const dots = c.dots === 'none' ? '' : C(np, -20, -24, 3) + C(np, 20, c.dots === 'same' ? -24 : 24, 3);",
		to: "const dots = c.dots === 'none' ? '' : C(np, -20, -24, 3) + C(np, 20, -24, 3);",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "transformer keeps primary and secondary terminals distinct",
		file: "src/symbols/electrical.ts",
		from: "port('secondary-in', 42, -18, 1, 0),",
		to: "port('primary-in', 42, -18, 1, 0),",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "transformer symbol key isolates core and polarity dot variants",
		file: "src/symbols/electrical.ts",
		from: "symbol: (c) => `transformer-${c.core}-${c.dots}`",
		to: "symbol: () => 'transformer'",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "formatter serializes non-default transformer core and dots options",
		file: "src/format.ts",
		from: "} else if (k === 'transformer') {",
		to: "} else if (false && k === 'transformer') {",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "full-mode accessible metadata includes transformer core and polarity dots",
		file: "src/renderer.ts",
		from: "if (c.kind === 'transformer') return join(c.core, c.dots !== 'none' && `${c.dots} dots`);",
		to: "if (false && c.kind === 'transformer') return join(c.core, c.dots !== 'none' && `${c.dots} dots`);",
		tests: ["tests/v19-features.test.ts"]
	},
	{
		name: "spst-closed renders a distinct closed-switch glyph",
		file: "src/symbols/electrical.ts",
		from: "M-42 0H-24L24-4M24-8V4M24 0H42",
		to: "M-42 0H-24L20-12M24 0H42",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "pushbutton renders a distinct plunger glyph",
		file: "src/symbols/electrical.ts",
		from: "M-42 0H-20M20 0H42M-20-9H20M0-9V-19M-9-19H9",
		to: "M-42 0H-24L20-12M24 0H42",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "pushbutton-nc renders a distinct normally-closed plunger glyph",
		file: "src/symbols/electrical.ts",
		from: "M-42 0H-20V6H20V0H42M0 6V-14M-9-14H9",
		to: "M-42 0H-24L20-12M24 0H42",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "standalone option omits the figure wrapper",
		file: "src/renderer.ts",
		from: "const out = norm.standalone ? svgEl : `<figure class=\"schematic-frame\"${hooks ? ' data-schematic' : ''}>${svgEl}<figcaption>${title}</figcaption></figure>`;",
		to: "const out = `<figure class=\"schematic-frame\"${hooks ? ' data-schematic' : ''}>${svgEl}<figcaption>${title}</figcaption></figure>`;",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "custom description overrides default component count in <desc>",
		file: "src/renderer.ts",
		from: "norm.description !== undefined\n\t\t\t? chk(escapeXml(norm.description))\n\t\t\t: `${nComp} component${nComp === 1 ? '' : 's'} and ${nConn} connection${nConn === 1 ? '' : 's'}.`;",
		to: "`${nComp} component${nComp === 1 ? '' : 's'} and ${nConn} connection${nConn === 1 ? '' : 's'}.`;",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "palette mode emits CSP-safe presentation color attributes",
		file: "src/symbols/common.ts",
		from: "if (palette !== undefined) {",
		to: "if (false) {",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "diagnostics classifies parser and layout out-of-bounds errors as component-out-of-bounds",
		file: "src/diagnostics.ts",
		from: "[/^(\\S+) (?:is outside|geometry exceeds) the declared (\\d+)x(\\d+) bounds:/,",
		to: "[/^NEVER_MATCHES_OUT_OF_BOUNDS/,",
		tests: ["tests/diagnostics-subpath.test.ts"]
	},
	{
		name: "assembled wires reject self-intersections including stub interior crossings",
		file: "src/route.ts",
		from: "const points = assembleSimple(raw);\n\t\tif (points === undefined) return false;",
		to: "const points = compact(raw);",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "formatting under an IEC fence preserves explicit standard=ieee overrides across structuredClone",
		file: "src/format.ts",
		from: "const fmtOpts: FormatSchematicOptions = { standard: optStandard(options) ?? document.standard ?? 'ieee' };",
		to: "const fmtOpts: FormatSchematicOptions = {};",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "full-mode SVG recovery reads presentation color for custom palette tokens",
		file: "src/decompile.ts",
		from: "if (token === 'custom') return parseCssColor(attribute(tag, 'color')) ?? { kind: 'token', value: 'slate' };",
		to: "",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "full-mode SVG recovery scopes color extraction to each component's own group body",
		file: "src/decompile.ts",
		from: "color: recoverColor(groupBody(svg, openEnd + 1))",
		to: "color: recoverColor(svg.slice(openEnd + 1))",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "groupBody balances nested <g> tags instead of stopping at the first </g>",
		file: "src/decompile.ts",
		from: "if (depth === 0) return svg.slice(start, close);",
		to: "return svg.slice(start, close);",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "unescapeXml decodes numeric apostrophe entities (&#39;) emitted by escapeXml",
		file: "src/decompile.ts",
		from: "\t'&#39;': \"'\",\n",
		to: "",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "standalone output counts UTF-8 title byte overhead once",
		file: "src/renderer.ts",
		from: "const title = chk(escapeXml(norm.title), norm.standalone ? 1 : 2);",
		to: "const title = chk(escapeXml(norm.title), 2);",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "default signature hashes custom description in an unambiguous tuple",
		file: "src/renderer.ts",
		from: "\t\t\t\tnorm.description ?? null,",
		to: "\t\t\t\tnull,",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "gateLabel sets fill=currentColor so standalone internal markings remain visible without stylesheets",
		file: "src/symbols/common.ts",
		from: "`<text class=\"${cls}\" ${TEXT_PAINT} x=",
		to: "`<text class=\"${cls}\" x=",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "long-route spatial validation rejects self-intersections past 32 vertices",
		file: "src/route.ts",
		from: "if (!okPair(j, i) && segmentContact(pts[j - 1]!, pts[j]!, a, b) !== undefined) return undefined;",
		to: "void j;",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "passive vertical extents account for variant stems, arrows, and coupled windings",
		file: "src/symbols/electrical.ts",
		from: "extents: (c) => [42_000, (EXTRA_EY[c.passiveType ?? ''] ?? 18) * 1000],",
		to: "extents: () => [42_000, 18_000],",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "diode vertical extents account for LED, photodiode, SCR, and TRIAC glyphs",
		file: "src/symbols/electrical.ts",
		from: "extents: (c) => [42_000, (EXTRA_EY[c.diodeType] ?? 20) * 1000],",
		to: "extents: () => [42_000, 20_000],",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "fence parser rejects duplicate named attributes",
		file: "src/parser.ts",
		from: "if (attrs.has(key)) fail(`Fence attribute ${key} is set twice.`);",
		to: "",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "palette lookup checks own properties rather than Object.prototype",
		file: "src/symbols/common.ts",
		from: "const own = (k: string) => (Object.hasOwn(palette, k) ? palette[k] : undefined);",
		to: "const own = (k: string) => palette[k];",
		tests: ["tests/v17-features.test.ts"]
	},
	{
		name: "coincident wire endpoints are rejected before emitting NaN current arrows",
		file: "src/layout.ts",
		from: "if (!Number.isFinite(ux)) fail('Annotation terminals coincide. Move the parts apart.', a.line, undefined, 'geometry');",
		to: "",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "scripts that point at an annotation's stroke move the label out",
		file: "src/layout.ts",
		from: "const out = lean + script;",
		to: "const out = lean;",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "only scripts on the side of the stroke move an annotation's label",
		file: "src/layout.ts",
		from: "mathLabelShift(a.label, ny < 0 ? 14_000 : -7_000)",
		to: "mathLabelShift(a.label, 14_000)",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "the box of an annotation's label covers a subscript above the stroke",
		file: "src/layout.ts",
		from: "maxY: labelPt.y + 4_000 + (ny < 0 ? script : 0)",
		to: "maxY: labelPt.y + 4_000",
		tests: ["tests/annotation-regressions.test.ts"]
	},
	{
		name: "the box of an annotation's label covers a superscript below the stroke",
		file: "src/layout.ts",
		from: "minY: labelPt.y - 11_000 - (ny > 0 ? script : 0)",
		to: "minY: labelPt.y - 11_000",
		tests: ["tests/annotation-regressions.test.ts"]
	}
];

const sandbox = await mkdtemp(join(tmpdir(), 'schemd-mutation-'));
try {
	for (const path of ['src', 'tests']) await cp(join(root, path), join(sandbox, path), { recursive: true });
	for (const path of ['package.json', 'tsconfig.json', 'vitest.config.ts']) {
		await cp(join(root, path), join(sandbox, path));
	}
	await symlink(join(root, 'node_modules'), join(sandbox, 'node_modules'), 'dir');
	const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
	const survivors = [];

	for (const mutant of mutants) {
		const path = join(sandbox, mutant.file);
		const original = await readFile(join(root, mutant.file), 'utf8');
		const first = original.indexOf(mutant.from);
		if (first < 0 || original.indexOf(mutant.from, first + mutant.from.length) >= 0) {
			throw new Error(`Mutation target must occur exactly once: ${mutant.name}`);
		}
		await writeFile(path, original.replace(mutant.from, mutant.to));
		const result = spawnSync(process.execPath, [vitest, 'run', ...mutant.tests], {
			cwd: sandbox,
			env: { ...process.env, FORCE_COLOR: '0' },
			encoding: 'utf8',
			timeout: 45_000
		});
		await writeFile(path, original);
		if (result.error !== undefined && result.error.code !== 'ETIMEDOUT') throw result.error;
		if (result.status === 0) {
			survivors.push({ mutant, output: `${result.stdout}${result.stderr}` });
			console.error(`SURVIVED  ${mutant.name}`);
		} else {
			console.log(`KILLED    ${mutant.name}`);
		}
	}

	if (survivors.length > 0) {
		for (const { mutant, output } of survivors) {
			console.error(`\n--- ${mutant.name} ---\n${output.trim()}`);
		}
		process.exitCode = 1;
	} else {
		console.log(`\nMutation score: 100% (${mutants.length}/${mutants.length} killed)`);
	}
} finally {
	await rm(sandbox, { recursive: true, force: true });
}
