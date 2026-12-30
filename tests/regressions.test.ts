/**
 * Adversarial cover for the five defects an audit found in 0.3.8, for the
 * retired component and connection ceilings, and for the budget that replaced
 * them.
 *
 * Each block states the defect or the contract, then pins the property that
 * makes it hold, rather than the incidental output that happened to change.
 * Where the old behaviour was *accepted by the suite* — a compound path
 * carrying one arrowhead for three wires, a transistor lead wired to itself —
 * the assertion here is deliberately the inverse of what shipped.
 */
import { describe, expect, test } from 'vitest';
import { checkLabelOverlaps } from '../src/diagnostics.js';

import {
	canonicalPortName,
	compileSchematic,
	componentRectangle,
	componentTextAnchors,
	connectionLabelPoint,
	inspectSchematic,
	parseSchematic,
	renderSchematic,
	resolvePortPoint,
	routeConnections,
	SCHEMATIC_LABEL_MODES,
	SCHEMATIC_LIMITS,
	SCHEMATIC_STANDARDS,
	SCHEMD_OUTPUT_MODES,
	type SchematicComponent,
	type SchematicConnection,
	type SchematicDocument,
	type SchematicFence,
	type SchematicLimitOptions
} from '../src/index.js';

const fence: SchematicFence = { bounds: { width: 1000, height: 700 }, title: 'Regression fixture' };

/** Every coordinate a generated SVG contains, as written. */
function emittedNumbers(svg: string): string[] {
	return svg.match(/-?\d+\.\d+/g) ?? [];
}

/** One reversal bus: `count` traces left to right, paired in opposite order. */
function crossbar(count: number, gap = 120, span = 900): string {
	const nodes: string[] = [];
	const wires: string[] = [];
	for (let index = 0; index < count; index += 1) {
		nodes.push(`port:L${index} "L" at (60,${80 + index * gap}) #blue`);
		nodes.push(`port:R${index} "R" at (${span},${80 + (count - 1 - index) * gap}) #blue`);
		wires.push(`L${index}.out -> R${index}.in #blue [ortho]`);
	}
	return [...nodes, ...wires].join('\n');
}

/** Axis-aligned spans of one path's `M`/`H`/`V` walk, for overlap checking. */
function axisSpans(path: string): { x: number; y: number; horizontal: boolean; from: number; to: number }[] {
	const spans: { x: number; y: number; horizontal: boolean; from: number; to: number }[] = [];
	const tokens = path.match(/[MHVA][^MHVA]*/g) ?? [];
	let x = 0;
	let y = 0;
	for (const token of tokens) {
		const numbers = (token.slice(1).match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
		if (token[0] === 'M') {
			x = numbers[0]!;
			y = numbers[1]!;
		} else if (token[0] === 'H') {
			const next = numbers[0]!;
			spans.push({ x, y, horizontal: true, from: Math.min(x, next), to: Math.max(x, next) });
			x = next;
		} else if (token[0] === 'V') {
			const next = numbers[0]!;
			spans.push({ x, y, horizontal: false, from: Math.min(y, next), to: Math.max(y, next) });
			y = next;
		} else {
			/* Bridge arc: it only hops an existing crossing, so advance the pen. */
			x = numbers[5]!;
			y = numbers[6]!;
		}
	}
	return spans;
}

/** The straight runs of an orthogonal trace, as [x0, y0, x1, y1]; a bridge arc counts as part of its run. */
function segmentsOf(d: string): [number, number, number, number][] {
	const runs: [number, number, number, number][] = [];
	let [x, y] = [0, 0];
	for (const [, command, rest] of d.matchAll(/([MHVA]) ([^MHVA]*)/g)) {
		const values = rest!.trim().split(/[ ,]+/).map(Number);
		const [toX, toY] = command === 'H' ? [values[0]!, y] : command === 'V' ? [x, values[0]!] : [values.at(-2)!, values.at(-1)!];
		if (command !== 'M') runs.push([x, y, toX, toY]);
		[x, y] = [toX, toY];
	}
	return runs;
}

describe('compound paths never swallow an endpoint marker', () => {
	/*
	 * SVG paints marker-start at the first vertex of a path element and
	 * marker-end at its last — not once per subpath. Batching traces that carry
	 * closed markers therefore rendered one arrowhead however many wires shared
	 * the batch, and every marker fixture in the suite used a distinct colour per
	 * wire, which put each one in its own batch and hid it.
	 */
	const marked = (marker: string, count: number): string => {
		const nodes: string[] = [];
		const wires: string[] = [];
		for (let index = 0; index < count; index += 1) {
			const y = 90 + index * 110;
			nodes.push(`port:L${index} "L" at (90,${y}) #blue`);
			nodes.push(`port:R${index} "R" at (520,${y}) #blue`);
			wires.push(`L${index}.out -> R${index}.in #blue [${marker}]`);
		}
		return [...nodes, ...wires].join('\n');
	};

	test.each([
		['arrow', 'marker-end'],
		['dot', 'marker-end'],
		['marker-end=diamond-filled', 'marker-end'],
		['marker-start=arrow', 'marker-start'],
		['marker-start=dot', 'marker-start']
	])('renders %s once per declaring connection in every mode', (option, attribute) => {
		const source = marked(option, 4);
		for (const mode of SCHEMD_OUTPUT_MODES) {
			const { svg } = compileSchematic(source, { ...fence, mode, idPrefix: 'marker' });
			expect(svg.match(new RegExp(`${attribute}="url\\(#`, 'g'))).toHaveLength(4);
		}
	});

	test('keeps unmarked traces compounded while marked ones stand alone', () => {
		const source = `port:A "A" at (90,90) #blue
port:B "B" at (520,90) #blue
port:C "C" at (90,220) #blue
port:D "D" at (520,220) #blue
port:E "E" at (90,350) #blue
port:F "F" at (520,350) #blue
A.out -> B.in #blue [arrow]
C.out -> D.in #blue
E.out -> F.in #blue`;
		const { svg } = compileSchematic(source, { ...fence, idPrefix: 'mixed' });
		const traces = [...svg.matchAll(/class="[^"]*schematic-trace[^"]*" d="([^"]*)"/g)].map(
			(match) => match[1]!
		);
		/* One path for the marked wire, one compounding the two unmarked ones. */
		expect(traces.map((trace) => (trace.match(/M /g) ?? []).length)).toEqual([1, 2]);
		expect(svg.match(/marker-end="url\(#/g)).toHaveLength(1);
	});

	test('leaves open markers batching on their own carriers', () => {
		const source = `class:A "A" at (150,120) #blue
class:B "B" at (600,120) #blue
class:C "C" at (150,320) #blue
class:D "D" at (600,320) #blue
A.right -> B.left #blue [realization]
C.right -> D.left #blue [realization]`;
		const { svg } = compileSchematic(source, { ...fence, idPrefix: 'open' });
		/* Both triangles paint, and neither rides on the compounded trace. */
		expect(svg.match(/marker-end="url\(#[^"]*-marker-triangle\)"/g)).toHaveLength(2);
		expect(svg.match(/schematic-marker-carrier/g)).toHaveLength(2);
	});
});

describe('orthogonal routing completes a reversal bus', () => {
	/*
	 * The router scored reuse of an occupied channel as an expensive but legal
	 * option while `routeConnections` rejected it outright, so it could return a
	 * route it had already proved would be thrown out. A four-wire crossbar — an
	 * ordinary figure, and one with no DSL workaround, since crossing traces must
	 * be orthogonal — failed to compile from the third wire on.
	 */
	test.each([2, 3, 4, 6, 8])('compiles a %i-wire reversal on an open canvas', (count) => {
		const bounds = { width: 1000, height: 200 + count * 120 };
		const { document, svg, routing } = compileSchematic(crossbar(count), {
			bounds,
			title: 'Reversal bus',
			idPrefix: `bus-${count}`
		});
		expect(document.connections).toHaveLength(count);
		expect(svg).not.toContain('NaN');
		/*
		 * On the *first pass*, and this clause is load-bearing. 0.5 added rip-up,
		 * which retries around a trace that cannot be placed — and in doing so it can
		 * paper over a router defect that used to fail loudly here. Asserting only
		 * that these compile would let the reservation of terminal approaches, the
		 * channel-lane offer, and the contact pricing all regress silently, with the
		 * retry loop quietly absorbing the cost. A bus this size is an ordinary
		 * figure and must not need a retry.
		 */
		expect(routing.attempts).toBe(0);
	});

	test('lays every trace of a reversal bus in its own channel', () => {
		const count = 6;
		const bounds = { width: 1000, height: 200 + count * 120 };
		const { document } = compileSchematic(crossbar(count), { bounds, title: 'Reversal bus' });
		const routes = renderSchematic(document, { bounds, title: 'Reversal bus', mode: 'full' });
		const paths = [...routes.matchAll(/class="[^"]*schematic-trace[^"]*" d="([^"]*)"/g)].map(
			(match) => axisSpans(match[1]!)
		);
		/*
		 * The property the old router violated: no two traces of different nets
		 * may share a channel over any length. Bridges cover crossings; a
		 * collinear overlap can never be drawn legibly.
		 */
		for (let left = 0; left < paths.length; left += 1) {
			for (let right = left + 1; right < paths.length; right += 1) {
				for (const first of paths[left]!) {
					for (const second of paths[right]!) {
						if (first.horizontal !== second.horizontal) continue;
						const sameChannel = first.horizontal ? first.y === second.y : first.x === second.x;
						if (!sameChannel) continue;
						const overlap =
							Math.min(first.to, second.to) - Math.max(first.from, second.from);
						expect(overlap).toBeLessThan(0);
					}
				}
			}
		}
	});

	test('separates two nets that share one column instead of rejecting them', () => {
		const source = `port:T1 "T1" at (300,80) #blue [orientation=down]
port:B1 "B1" at (300,560) #blue [orientation=up]
port:T2 "T2" at (300,200) #cyan [orientation=down]
port:B2 "B2" at (300,420) #cyan [orientation=up]
T1.out -> B1.in #blue [ortho]
T2.out -> B2.in #cyan [ortho]`;
		const { svg } = compileSchematic(source, { ...fence, mode: 'full', idPrefix: 'column' });
		const traces = [...svg.matchAll(/class="[^"]*schematic-trace[^"]*" d="([^"]*)"/g)].map(
			(match) => match[1]!
		);
		expect(traces).toHaveLength(2);
		expect(traces[0]).not.toBe(traces[1]);
	});

	test('spends a detour to avoid a bridge it does not need', () => {
		/*
		 * A bridge crossing is legal but not free, and the sparse search is the one
		 * place that trade-off is decided edge by edge. Priced at zero the third
		 * trace below hops the second one for nothing; priced properly it goes
		 * round, and the diagram carries no arc at all.
		 */
		const source = `port:N0 "N" at (580,480) #blue [orientation=down]
port:N1 "N" at (80,480) #blue [orientation=right]
port:N2 "N" at (280,480) #blue [orientation=down]
port:N3 "N" at (480,380) #blue [orientation=up]
port:N4 "N" at (580,780) #blue [orientation=left]
port:N5 "N" at (280,280) #blue [orientation=up]
N1.out -> N2.in #blue [ortho]
N3.in -> N2.in #blue [ortho]
N4.out -> N5.out #blue [ortho]`;
		const { svg } = compileSchematic(source, {
			bounds: { width: 900, height: 900 },
			title: 'Bridge economy',
			mode: 'full',
			idPrefix: 'economy'
		});
		expect(svg).not.toContain(' A ');
		expect(
			[...svg.matchAll(/schematic-trace[^"]*" d="([^"]*)"/g)].map((match) => match[1])
		).toEqual([
			'M 122 480 H 134 V 412 H 280 V 438',
			'M 480 422 V 552 H 250 V 412',
			'M 538 780 H 510 V 212 H 280 V 238'
		]);
		/* The two wires into N2.in are one net: the second joins the first at a
		   dot, clear of the pin and its lead, instead of running its own lead into
		   it. Every wire leaves its pin straight through the pin's own text and
		   turns only beyond it. */
		expect(svg).toMatch(/schematic-node-fill" fill="currentColor" cx="250" cy="412" r="3"/);
	});

	test('routes identically on every compile of one source', () => {
		const source = crossbar(5);
		const bounds = { width: 1000, height: 800 };
		const first = compileSchematic(source, { bounds, title: 'Determinism', idPrefix: 'run' });
		const second = compileSchematic(source, { bounds, title: 'Determinism', idPrefix: 'run' });
		expect(second.svg).toBe(first.svg);
	});

	test('names both endpoints and a remedy when no channel is left', () => {
		/* Two facing terminals six units apart leave no corridor for either net. */
		const source = `port:A "A" at (60,300) #blue
port:B "B" at (150,300) #blue
port:X "X" at (60,120) #blue
port:Y "Y" at (600,480) #blue
A.out -> Y.in #blue [ortho]
B.in -> X.in #blue [ortho]`;
		expect(() => compileSchematic(source, { ...fence })).toThrow(
			'Line 6: A.out and B.in sit too close to route apart as separate nets: the wires leaving them would touch. Move one of them away, or join them with a shared net.'
		);
	});
});

describe('port aliases address one terminal everywhere', () => {
	/*
	 * `SchematicEndpoint.port` is documented as canonical, but the parser never
	 * normalized it, so topology, contact validation, the netlist and the design
	 * rules all keyed on whichever spelling the author happened to type. Two
	 * spellings of one pin became two terminals that merely coincided.
	 */
	const aliasFixture = (left: string, right: string): string =>
		`resistor:R1 "R" at (200,300) #amber
port:A "A" at (520,160) #blue
port:B "B" at (520,440) #blue
R1.${left} -> A.in #blue [ortho]
R1.${right} -> B.in #blue [ortho]`;

	test('treats every spelling of one lead as one terminal', () => {
		const canonical = parseSchematic(aliasFixture('out', 'out'), fence);
		for (const [left, right] of [
			['out', 'r'],
			['r', 'right'],
			['right', 'out']
		] as const) {
			const aliased = parseSchematic(aliasFixture(left, right), fence);
			expect(aliased.connections).toEqual(canonical.connections);
		}
	});

	test.each([
		['resistor:R1 "R" at (200,300) #amber', 'R1', ['in', 'left', 'l'], 'in'],
		['resistor:R1 "R" at (200,300) #amber', 'R1', ['out', 'right', 'r'], 'out'],
		['diode:D1 "D" at (200,300) #amber', 'D1', ['cathode', 'k', 'c'], 'cathode'],
		['transistor:Q1 "Q" at (200,300) #amber [type=nmos]', 'Q1', ['emitter', 'source', 'e', 's'], 'source'],
		['source:V1 "V" at (200,300) #amber', 'V1', ['out', 'positive'], 'positive'],
		['junction:J1 "J" at (200,300) #amber', 'J1', ['in', 'out', 'node'], 'node'],
		['and:G1 "G" at (200,300) #amber', 'G1', ['in', 'in1'], 'in1'],
		['class:C1 "C" at (200,300) #amber', 'C1', ['in', 'left'], 'left']
	])('canonicalizes %s aliases to one name', (declaration, id, aliases, canonical) => {
		const document = parseSchematic(declaration, fence);
		const component = document.components.find(
			(candidate: SchematicComponent) => candidate.id === id
		)!;
		for (const alias of aliases) {
			expect(canonicalPortName(component, alias)).toBe(canonical);
		}
	});

	test('keeps two pins drawn at one point distinct', () => {
		/* A flip-flop renders preset and clear on the same stub; they are still
		   two logical pins, so neither may absorb the other. */
		const document = parseSchematic('flipflop:F1 "F" at (300,300) #amber', fence);
		const flipflop = document.components[0]!;
		expect(canonicalPortName(flipflop, 'preset')).toBe('preset');
		expect(canonicalPortName(flipflop, 'clear')).toBe('clear');
	});

	test('applies design rules to the aliased spelling', () => {
		const rules = (port: string): string[] =>
			inspectSchematic(
				parseSchematic(
					`source:V1 "5V" at (200,300) #amber
power:P1 "VCC" at (600,300) #amber
V1.${port} -> P1.in #amber [ortho]`,
					fence
				)
			).diagnostics.map((diagnostic) => diagnostic.code);
		expect(rules('positive')).toContain('shorted-supply');
		expect(rules('out')).toEqual(rules('positive'));
	});

	test('detects a duplicate connection written with different aliases', () => {
		const document = parseSchematic(
			`resistor:R1 "R" at (200,300) #amber
resistor:R2 "R" at (600,300) #amber
R1.out -> R2.in #amber [ortho]
R1.r -> R2.left #amber [ortho]`,
			fence
		);
		expect(inspectSchematic(document).diagnostics.map((one) => one.code)).toContain(
			'duplicate-connection'
		);
	});

	test('reports canonical terminals through the source map and full-mode markup', () => {
		const compiled = compileSchematic(
			`resistor:R1 "R" at (200,300) #amber
port:A "A" at (600,300) #blue
R1.r -> A.in #amber [ortho]`,
			{ ...fence, mode: 'full', idPrefix: 'canonical' }
		);
		expect(compiled.sourceMap.wires[0]!.source).toBe('R1.out');
		expect(compiled.svg).toContain('data-wire-source="R1.out"');
	});
});

describe('generated geometry serializes at the documented precision', () => {
	/*
	 * Integrated-circuit pins interpolated raw JavaScript numbers while every
	 * other vector went through the three-decimal serializer, so a pin count that
	 * divides badly emitted seventeen significant digits — and a stub end that
	 * disagreed with the routed port point below the third decimal.
	 */
	test.each([3, 5, 6, 7, 9, 11, 13])('keeps a %i-pin chip within three decimals', (pins) => {
		const side = (prefix: string): string =>
			Array.from({ length: pins }, (_, index) => `${prefix}${index}`).join(',');
		const { svg } = compileSchematic(
			`ic:U1 "MCU" at (500,350) #slate [left="${side('l')}" top="${side('t')}"]`,
			{ ...fence, idPrefix: 'chip' }
		);
		expect(emittedNumbers(svg).length).toBeGreaterThan(0);
		for (const number of emittedNumbers(svg)) {
			expect(number.split('.')[1]!.length).toBeLessThanOrEqual(3);
		}
	});

	test('lands a wire exactly on the pin stub it joins', () => {
		const { svg } = compileSchematic(
			`ic:U1 "MCU" at (400,350) #slate [right="a,b,c,d,e,f"]
port:P "P" at (900,350) #blue
U1.a -> P.in #blue [ortho]`,
			{ ...fence, idPrefix: 'stub' }
		);
		/*
		 * The chip draws its pins in local coordinates and the router places the
		 * wire in absolute ones. Seven pins over a body height that does not divide
		 * by seven is exactly where a raw JavaScript number and a three-decimal one
		 * part company, so the two must still agree once the group transform is
		 * applied.
		 */
		const stubY = Number(/schematic-token--slate" d="M 44 (-?[\d.]+) H 60"/.exec(svg)![1]);
		const [, traceX, traceY] = /class="[^"]*schematic-trace[^"]*" d="M ([\d.]+) (-?[\d.]+)/.exec(
			svg
		)!;
		expect(Number(traceX)).toBe(400 + 60);
		expect(Number(traceY)).toBe(Number((350 + stubY).toFixed(3)));
	});
});

describe('a document is not capped at a component count', () => {
	/*
	 * 512 components and 2,048 connections were arbitrary ceilings, and three
	 * other limits stood behind them: a 4,096-unit canvas that could not hold a
	 * thousand parts however many the parser allowed, a source-character cap that
	 * ran out at roughly three thousand declarations, and a 2 MiB output cap.
	 * Removing one without the others would have changed nothing a user could see.
	 */
	const grid = (count: number, wired: boolean) => {
		const columns = Math.ceil(Math.sqrt(count * 1.6));
		const lines: string[] = [];
		for (let index = 0; index < count; index += 1) {
			const x = 60 + (index % columns) * 110;
			const y = 60 + Math.floor(index / columns) * 100;
			lines.push(`resistor:R${index} "R" at (${x},${y}) #amber`);
		}
		if (wired) {
			for (let index = 0; index + 1 < count; index += 2) {
				if (Math.floor(index / columns) !== Math.floor((index + 1) / columns)) continue;
				lines.push(`R${index}.out -> R${index + 1}.in #amber [ortho]`);
			}
		}
		return {
			source: lines.join('\n'),
			bounds: {
				width: 120 + columns * 110,
				height: 160 + Math.ceil(count / columns) * 100
			}
		};
	};

	test.each([600, 2_000])('compiles %i components, past the old 512 ceiling', (count) => {
		const { source, bounds } = grid(count, false);
		const { document, svg } = compileSchematic(source, {
			bounds,
			title: 'Large document',
			idPrefix: 'large'
		});
		expect(document.components).toHaveLength(count);
		expect(svg.match(/class="schematic-component"/g)).toHaveLength(count);
	});

	test('compiles more connections than the old 2,048 ceiling', () => {
		const { source, bounds } = grid(6_000, true);
		const { document } = compileSchematic(source, {
			bounds,
			title: 'Large document',
			idPrefix: 'large'
		});
		expect(document.connections.length).toBeGreaterThan(2_048);
	});

	test('accepts a canvas past the old 4,096-unit ceiling', () => {
		const { document } = compileSchematic('resistor:R1 "R" at (5000,5000) #amber', {
			bounds: { width: 10_000, height: 10_000 },
			title: 'Wide canvas'
		});
		expect(document.components).toHaveLength(1);
	});

	test('keeps the spatial hash exact on a canvas no 4,096 stride would survive', () => {
		/*
		 * Cell keys are `column * stride + row`. The old stride assumed 64 cells per
		 * axis; two traces this far apart would have collided into one bucket and
		 * been compared as though they touched.
		 */
		const { svg } = compileSchematic(
			`port:A "A" at (200,200) #blue
port:B "B" at (60000,200) #blue
port:C "C" at (200,60000) #cyan
port:D "D" at (60000,60000) #cyan
A.out -> B.in #blue [ortho]
C.out -> D.in #cyan [ortho]`,
			{ bounds: { width: 61_000, height: 61_000 }, title: 'Far apart', idPrefix: 'far' }
		);
		expect(svg.match(/schematic-trace/g)).toHaveLength(2);
		expect(svg).not.toContain(' A ');
	});

	test.each([
		['components', 3, /exceeds the 3 component limit/],
		['connections', 2, /exceeds the 2 connection limit/],
		['sourceCharacters', 40, /exceeds the 40 character limit/]
	])('enforces a caller-supplied %s budget', (name, limit, message) => {
		const source = `resistor:R0 "R" at (100,120) #amber
resistor:R1 "R" at (300,120) #amber
resistor:R2 "R" at (500,120) #amber
resistor:R3 "R" at (700,120) #amber
R0.out -> R1.in #amber [ortho]
R1.out -> R2.in #amber [ortho]
R2.out -> R3.in #amber [ortho]`;
		expect(() => compileSchematic(source, { ...fence, limits: { [name]: limit } })).toThrow(
			message
		);
		/* The same document with no budget is fine, so the limit did the rejecting. */
		expect(() => compileSchematic(source, fence)).not.toThrow();
	});

	test('enforces a caller-supplied output byte budget', () => {
		const source = 'resistor:R1 "R" at (300,300) #amber';
		expect(() => compileSchematic(source, { ...fence, limits: { svgOutputBytes: 256 } })).toThrow(
			/exceeds the 256 byte output limit/
		);
		expect(() =>
			compileSchematic(source, { ...fence, limits: { svgOutputBytes: 268_435_456 } })
		).not.toThrow();
	});

	test('enforces a caller-supplied wire-crossing budget', () => {
		const source = `port:L0 "L" at (60,300) #blue
port:R0 "R" at (900,300) #blue
port:T0 "T" at (300,120) #cyan [orientation=down]
port:B0 "B" at (300,560) #cyan [orientation=up]
port:T1 "T" at (500,120) #cyan [orientation=down]
port:B1 "B" at (500,560) #cyan [orientation=up]
L0.out -> R0.in #blue [ortho]
T0.out -> B0.in #cyan [ortho]
T1.out -> B1.in #cyan [ortho]`;
		expect(() => compileSchematic(source, { ...fence })).not.toThrow();
		for (const render of [true, false]) {
			expect(() => compileSchematic(source, { ...fence, render, limits: { wireCrossings: 1 } })).toThrow(
				expect.objectContaining({
					code: 'routing',
					line: 9,
					message: expect.stringContaining('Wire crossing complexity exceeds 1 intersections')
				})
			);
		}
	});

	test('rejects a malformed budget instead of ignoring it', () => {
		const source = 'resistor:R1 "R" at (300,300) #amber';
		for (const limits of [7, 'tight', null] as unknown[]) {
			expect(() =>
				compileSchematic(source, { ...fence, limits: limits as never })
			).toThrow(/limits must be an object/);
		}
		/* A misspelled field is the dangerous case: silently ignoring it leaves a
		   host believing it set a ceiling it never set. */
		expect(() =>
			compileSchematic(source, { ...fence, limits: { component: 4 } as never })
		).toThrow(/Unknown compiler limit component\./);
		for (const limit of [0, -1, 1.5, Number.NaN, '4', -Number.POSITIVE_INFINITY]) {
			expect(() =>
				compileSchematic(source, { ...fence, limits: { components: limit as never } })
			).toThrow(/must be a positive integer or Infinity/);
		}
	});

	test('reads Infinity as no limit, and omission as the default', () => {
		const source = Array.from(
			{ length: 40 },
			(_, index) => `resistor:R${index} "R" at (${80 + (index % 8) * 110},${80 + Math.floor(index / 8) * 120}) #amber`
		).join('\n');
		const wide = { bounds: { width: 1000, height: 800 }, title: 'Budget' };
		expect(() =>
			compileSchematic(source, { ...wide, limits: { components: Number.POSITIVE_INFINITY } })
		).not.toThrow();
		expect(() => compileSchematic(source, { ...wide, limits: {} })).not.toThrow();
		expect(() => compileSchematic(source, { ...wide, limits: { components: 39 } })).toThrow(
			/39 component limit/
		);
	});

	test('resolves a budget once, so a getter cannot move it between passes', () => {
		/*
		 * The same defence the fence's bounds and title get. A budget read where it
		 * is enforced could be generous to the parser and mean to the renderer, or
		 * the reverse, and the document would be validated against neither.
		 */
		let reads = 0;
		const volatile = {
			get components() {
				reads += 1;
				return reads === 1 ? 4 : 1;
			}
		} as unknown as SchematicLimitOptions;
		const source = `resistor:R0 "R" at (100,120) #amber
resistor:R1 "R" at (300,120) #amber`;
		expect(() => compileSchematic(source, { ...fence, limits: volatile })).not.toThrow();
		expect(reads).toBe(1);
	});

	test('defaults to no component or connection ceiling at all', () => {
		expect(SCHEMATIC_LIMITS).toEqual({
			minimumBound: 64,
			maximumBound: 1_048_576,
			components: Number.POSITIVE_INFINITY,
			connections: Number.POSITIVE_INFINITY,
			sourceCharacters: 16_777_216,
			wireCrossings: 32_768,
			svgOutputBytes: 268_435_456,
			placementDepth: 64,
			routingAttempts: 12,
			maxAnnotations: 512
		});
		expect(Object.isFrozen(SCHEMATIC_LIMITS)).toBe(true);
	});
});

describe('a terminal cannot be wired to itself', () => {
	/*
	 * `R1.in -> R1.in` compiled to `d="M 158 200 H 158"` — a wire that paints
	 * nothing, carries a label nobody can see, and adds a one-terminal net to the
	 * netlist. Aliases made it easy to write by accident: on a MOSFET, `emitter`
	 * and `source` are the same lead.
	 */
	test.each(['line', 'bezier', 'ortho'])('rejects a self-connection routed as %s', (curve) => {
		expect(() =>
			parseSchematic(
				`resistor:R1 "R" at (300,300) #amber\nR1.in -> R1.in #amber [${curve}]`,
				fence
			)
		).toThrow('Line 2: R1.in cannot connect to itself; a connection needs two distinct terminals.');
	});

	test('rejects a self-connection disguised by two spellings of one lead', () => {
		expect(() =>
			parseSchematic(
				`transistor:Q1 "Q" at (300,300) #amber [type=nmos]\nQ1.emitter -> Q1.source #amber`,
				fence
			)
		).toThrow(/Q1\.source cannot connect to itself/);
		expect(() =>
			parseSchematic(
				`resistor:R1 "R" at (300,300) #amber\nR1.out -> R1.r #amber`,
				fence
			)
		).toThrow(/R1\.out cannot connect to itself/);
	});

	test('still measures a degenerate route handed straight to the layout API', () => {
		/*
		 * `parseSchematic` now rejects a self-connection, but `routeConnections` is
		 * exported and takes no parser provenance, so a host assembling its own AST
		 * can still present one. Nothing downstream may divide by the zero length
		 * that produces.
		 */
		const port: SchematicComponent = {
			kind: 'port',
			id: 'P',
			label: 'P',
			x: 300,
			y: 300,
			color: { kind: 'token', value: 'blue' },
			line: 1
		};
		const degenerate: SchematicConnection = {
			from: { componentId: 'P', port: 'in' },
			to: { componentId: 'P', port: 'in' },
			color: { kind: 'token', value: 'blue' },
			curve: 'line',
			markerStart: 'none',
			markerEnd: 'none',
			label: 'loop',
			line: 1
		};
		const routes = routeConnections([degenerate], new Map([['P', port]]));
		expect(routes[0]!.d).toBe('M 258 300 L 258 300');
		expect(connectionLabelPoint(routes[0]!)).toEqual({ x: 258, y: 300 });
	});

	test('still accepts the two distinct leads of one component', () => {
		const document: SchematicDocument = parseSchematic(
			`resistor:R1 "R" at (300,300) #amber\nR1.l -> R1.right #amber`,
			fence
		);
		expect(document.connections[0]).toMatchObject({
			from: { componentId: 'R1', port: 'in' },
			to: { componentId: 'R1', port: 'out' }
		});
	});
});

describe('routing report', () => {
	test('lists congestion cells column by column, then row by row', () => {
		const source = `port:A "A" at (80,100) #blue
port:B "B" at (520,300) #blue [orientation=left]
port:C "C" at (80,300) #cyan
port:D "D" at (520,100) #cyan [orientation=left]
A.out -> B.in #blue [ortho]
C.out -> D.in #cyan [ortho]`;
		const { routing } = compileSchematic(source, { bounds: { width: 640, height: 400 }, title: 'congestion' });
		expect(routing.congestion.length).toBeGreaterThan(4);
		const sorted = [...routing.congestion].sort((left, right) => left.x - right.x || left.y - right.y);
		expect(routing.congestion).toEqual(sorted);
		expect(new Set(routing.congestion.map((cell) => cell.x)).size).toBeGreaterThan(1);
	});
});

describe('free pins', () => {
	test('no routed wire passes through a pin nothing is wired to', () => {
		/* C's top pin is free. Running along C's body edge is legal, but that edge
		   holds the pin, and a wire over it would read as joined to it. */
		const source = `port:A "A" at (70,100) #blue
junction:J "junction" at (260,100) #cyan
port:B "B" at (450,100) #blue [orientation=left]
port:C "C" at (260,210) #cyan [orientation=up]
A.out -> J.node #blue [ortho]
J.node -> B.in #blue [ortho]
J.node -> C.in #cyan [ortho]`;
		const document = parseSchematic(source, { bounds: { width: 900, height: 540 }, title: 'free pins' });
		const free = resolvePortPoint(document.components.find((component) => component.id === 'C')!, 'out');
		const routes = routeConnections(document.connections, new Map(document.components.map((component) => [component.id, component])), { width: 900, height: 540 });
		for (const route of routes) {
			for (let step = 1; step < route.points.length; step += 1) {
				const [a, b] = [route.points[step - 1]!, route.points[step]!];
				const through = Math.min(a.x, b.x) <= free.x && free.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= free.y && free.y <= Math.max(a.y, b.y);
				expect(through, `${route.d}`).toBe(false);
			}
		}
	});
});

describe('found by the layout property search', () => {
	const traces = (svg: string) => [...svg.matchAll(/schematic-trace[^"]*" d="([^"]*)"/g)].map((match) => match[1]!);

	test('a connection written twice is crossed once, not twice at one point', () => {
		/* The repeat is drawn along the first; counting its copper as a second
		   crossing put two bridge arcs at one point and failed the document. */
		const result = compileSchematic(
			`switch:C0 "V_{out}" at (160, 460) #amber [type=spdt orientation=left]
mux:C1 "Q" at (580, 220) #blue [inputs=4 orientation=up]
cnot:C2 "Load" at (600, 720) #amber
port:C3 "1 k\\Omega" at (280, 540) #amber [orientation=right]
amplifier:C4 "1 k\\Omega" at (660, 640) #cyan [type=opamp orientation=down]
ground:C5 "R" at (520, 420) #cyan
testpoint:C6 "V_{out}" at (500, 500) #amber
C1.enable -> C3.in #blue [ortho]
C0.common -> C1.in1 #blue [ortho]
C3.out -> C1.in4 #blue [bezier]
C4.v+ -> C6.node #blue [ortho net=N1]
C4.v+ -> C6.node #blue [ortho]`,
			{ bounds: { width: 800, height: 850 }, title: 'repeat', mode: 'full' }
		);
		const [crossing, , , repeatedA, repeatedB] = traces(result.svg);
		/* One bridge, over both copies. */
		expect(crossing).toBe('M 638 206 H 650 V 495 A 5 5 0 0 0 650 505 V 558 H 226 V 540 H 238');
		expect(repeatedA).toBe(repeatedB);
	});

	test('two connectors between the same sides are drawn apart, whichever is written first', () => {
		const lines = ['testpoint:C0 "Q" at (440, 140) #amber', 'class:C1 "1 k\\Omega" at (500, 280) #cyan', 'class:C2 "1 k\\Omega" at (360, 200) #slate'];
		const forward = 'C2.left -> C1.right #blue [ortho association]';
		const backward = 'C1.right -> C2.left #blue [ortho association]';
		const fence = { bounds: { width: 600, height: 400 }, title: 'pair', mode: 'full' } as const;
		const one = compileSchematic([...lines, forward, backward].join('\n'), fence);
		const other = compileSchematic([...lines, backward, forward].join('\n'), fence);
		const [a, b] = traces(one.svg);
		expect(a).not.toBe(b);
		expect(traces(other.svg).sort()).toEqual([a, b].sort());
	});

	test('the same connector written twice is drawn twice, apart', () => {
		const result = compileSchematic(
			'class:C1 "A" at (500, 280) #cyan\nclass:C2 "B" at (200, 200) #slate\nC2.right -> C1.left #blue [ortho association]\nC2.right -> C1.left #blue [ortho association]',
			{ bounds: { width: 700, height: 400 }, title: 'twice', mode: 'full' }
		);
		const [a, b] = traces(result.svg);
		expect(a).not.toBe(b);
	});

	test('a bridge stops short of a junction on its own run', () => {
		const result = compileSchematic(
			`flipflop:C0 "Microcontroller" at (420, 280) #amber [type=d orientation=down]
transistor:C1 "x" at (560, 280) #cyan [type=npn]
action:C2 "Q" at (660, 120) #cyan
amplifier:C3 "x" at (960, 320) #amber [type=opamp orientation=left]
port:C4 "Q" at (1020, 480) #cyan
resistor:C5 "1 k\\Omega" at (600, 440) #cyan [orientation=down]
mux:C6 "Q" at (100, 560) #blue [inputs=4]
C1.base -> C5.in #blue [ortho]
C3.v+ -> C4.in #blue [ortho net=N0]
C1.emitter -> C4.in #blue [ortho]
C1.base -> C6.select #blue [ortho]
C3.positive -> C6.in1 #blue [ortho]
C0.d -> C4.in #blue [ortho label="bus"]
C5.in -> C4.out #blue [ortho label="bus"]`,
			{ bounds: { width: 1200, height: 850 }, title: 'short bridge', mode: 'full' }
		);
		/* The junction sits at y = 372 on the run x = 482; the arc over y = 368
		   ends a whole unit before it, so the dot lands on copper. */
		expect(traces(result.svg)).toContain('M 518 280 H 482 V 365 A 3 3 0 0 0 482 371 V 648 H 86 V 618');
		expect(result.svg).toContain('cx="482" cy="372"');
	});

	test('a lead that runs into another part\'s free pin is named', () => {
		expect(() =>
			compileSchematic(
				`not:C0 "Sensor input" at (280, 440) #cyan
ic:C1 "V_{out}" at (280, 320) #cyan [left="A,B,C" right="Y,Z"]
nand:C2 "Microcontroller" at (160, 320) #cyan
C2.out1 -> C1.Y #blue [ortho]`,
				{ bounds: { width: 1400, height: 700 }, title: 'free pin' }
			)
		).toThrow('Line 4: C2.out1 sits against C1.B, which nothing is wired to: the wire leaving C2.out1 would read as joined to it. Move one of them away, or wire C1.B.');
	});

	test('a wire never runs through a pin of its own net to reach the tree', () => {
		/* Entering same-net copper away from the joint is charged like a
		   crossing; free, the second wire ran straight up through C0.negative. */
		const result = compileSchematic(
			`source:C0 "V_{out}" at (260, 240) #slate [type=voltage-dc]
hadamard:C1 "Q" at (360, 180) #blue
diode:C2 "V_{out}" at (220, 80) #slate [orientation=right]
C1.out -> C2.anode #blue [ortho]
C0.positive -> C2.cathode #blue [ortho]
C2.cathode -> C0.negative #blue [ortho]`,
			{ bounds: { width: 1200, height: 400 }, title: 'own pin', mode: 'full' }
		);
		expect(traces(result.svg)[1]).toBe('M 302 240 H 314 V 312 H 192 V 228 H 206');
	});

	test('a lead that runs into its partner from the side is named, not reported as unroutable', () => {
		expect(() =>
			compileSchematic(
				`class:C0 "Microcontroller" at (880, 260) #amber
not:C1 "x" at (400, 260) #blue [orientation=right]
source:C2 "V_{out}" at (500, 280) #slate [type=voltage-dc]
C2.positive -> C1.out1 #blue [ortho]`,
				{ bounds: { width: 1000, height: 400 }, title: 'partner' }
			)
		).toThrow('Line 4: C1.out1 sits against C2: the wire leaving it would run straight through C2. Move one of them away.');
	});

	test('copies of one connection that differ only in a marker or a label share one copper, in any order', () => {
		/* The last tie-breaks between candidates the geometry cannot separate:
		   whether the end on the tree may join it, then whether a label rides
		   along. Whichever wins, the copies are one net drawn once. */
		const parts = 'port:P "P" at (100, 150) #blue\nport:Q "Q" at (500, 260) #blue [orientation=left]';
		for (const copies of [
			['P.out -> Q.in #blue [ortho marker-start=arrow]', 'P.out -> Q.in #blue [ortho]', 'P.out -> Q.in #blue [ortho marker-start=arrow]'],
			['P.out -> Q.in #blue [ortho label="a"]', 'P.out -> Q.in #blue [ortho]', 'P.out -> Q.in #blue [ortho label="b"]']
		]) {
			for (const order of [copies, [...copies].reverse()]) {
				const result = compileSchematic(`${parts}\n${order.join('\n')}`, { bounds: { width: 640, height: 400 }, title: 'copies', mode: 'full' });
				expect(traces(result.svg)).toEqual(Array(3).fill('M 142 150 H 554 V 260 H 542'));
			}
		}
	});

	test('of two equal connections, the one whose growing end may join is drawn as the branch', () => {
		/* The arrowed copy may still join the tree at its plain end, so it is
		   the one grown from the copper the net already has. */
		const result = compileSchematic(
			`port:C0 "R" at (740, 540) #blue [orientation=up]
port:C2 "1 k\\Omega" at (640, 80) #blue
and:C4 "Q" at (920, 560) #slate [inputs=3]
C4.in1 -> C2.out #blue [ortho label="bus"]
C4.in1 -> C0.out #blue [ortho arrow]
C4.in1 -> C0.out #blue [ortho]`,
			{ bounds: { width: 1200, height: 850 }, title: 'branch', mode: 'full' }
		);
		expect(traces(result.svg)).toEqual(['M 872 548 H 770 V 80 H 682', 'M 770 472 H 740 V 498', 'M 872 548 H 770 V 472 H 740 V 498']);
	});

	test('a wire crossing its own net is dotted at each crossing, in either render mode', () => {
		const source = `port:A "A" at (100, 160) #amber
port:B "B" at (650, 160) #amber
port:C "C" at (100, 260) #amber
port:D "D" at (650, 260) #amber
port:T "T" at (350, 80) #amber [orientation=down]
port:U "U" at (350, 360) #amber [orientation=up]
A.out -> B.in #blue [ortho net=N]
C.out -> D.in #blue [ortho net=N]
T.out -> U.out #blue [ortho net=N]`;
		const bounds = { width: 750, height: 440 };
		const full = compileSchematic(source, { bounds, title: 'dots', mode: 'full' }).svg;
		expect(traces(full)).toEqual(['M 142 160 H 608', 'M 142 260 H 608', 'M 350 122 V 318']);
		expect(full.match(/schematic-junction" fill="currentColor" cx="350" cy="(160|260)"/g)).toHaveLength(2);
		const compact = compileSchematic(source, { bounds, title: 'dots' }).svg;
		expect(compact).toContain('M 347 160 a 3 3 0 1 0 6 0 a 3 3 0 1 0 -6 0 M 347 260 a 3 3 0 1 0 6 0');
	});

	test('a wire never reaches its pin by running along the pin\'s own lead', () => {
		/* Its lead's nodes are closed to the search, not merely charged: priced,
		   the third wire ran along C1's edge through C1.common and looped back. */
		const result = compileSchematic(
			`measure:C0 "x" at (520, 120) #blue
switch:C1 "Microcontroller" at (180, 180) #amber [type=spdt orientation=up]
measure:C3 "Sensor input" at (260, 200) #blue [orientation=left]
C1.normally-closed -> C0.out #blue [ortho net=N0]
C3.in -> C1.common #blue [ortho]
C3.out -> C1.common #blue [ortho]`,
			{ bounds: { width: 1200, height: 400 }, title: 'lead', mode: 'full' }
		);
		expect(traces(result.svg)[2]).toBe('M 220 200 H 200 V 96 H 132 V 250 H 180 V 222');
	});
});

describe('wires between the same two pins', () => {
	/** Every wire with its markers, its color and its text, in an order of their own. */
	const seen = (parts: readonly string[], wires: readonly string[]) =>
		compileSchematic([...parts, ...wires].join('\n'), { bounds: { width: 700, height: 600 }, title: 'order', mode: 'full' })
			.svg.split('<g class="schematic-wire"').slice(1)
			.map((wire) => [...wire.split('<g class="schematic-component"')[0]!.matchAll(/schematic-trace"[^>]*? d="[^"]*"[^>]*>|<text.*?<\/text>/g)].map((match) => match[0].replace(/#schematic-\w+-marker/g, '#marker')).join(''))
			.sort();
	const orders = (lines: readonly string[]): string[][] => (lines.length < 2 ? [[...lines]] : lines.flatMap((line) => orders(lines.filter((other) => other !== line)).map((rest) => [line, ...rest])));
	const AROUND = ['resistor:A at (240, 440) #amber [orientation=down]', 'resistor:B at (240, 240) #amber [orientation=up]'];

	test.each([
		['the marker', 'marker-end=open-arrow', 'marker-end=none'], ['the kind of marker', 'marker-end=open-arrow', 'marker-end=diamond'], ['the text', 'label="1 V"', 'label="2 V"'], ['having a text', 'label="+5 V"', 'marker-end=none']
	])('look the same whichever line comes first, when they differ in %s', (_, one, other) => {
		/* The first line took the whole path, and the next one only the branch to it. */
		for (const kind of ['testpoint', 'junction']) {
			const parts = [`${kind}:X at (260, 300) #slate [labels=none]`, ...AROUND];
			const all = orders(['A.out -> B.out #blue [ortho]', `A.out -> X.node #blue [ortho ${one}]`, `A.out -> X.node #blue [ortho ${other}]`]).map((wires) => seen(parts, wires));
			expect(all[0]).toHaveLength(3);
			for (const drawn of all) expect(drawn).toEqual(all[0]);
		}
	});

	test('look the same whichever line comes first, when they differ in color', () => {
		const parts = ['testpoint:X at (260, 300) #slate [labels=none]', ...AROUND];
		const all = orders(['A.out -> X.node #blue [ortho]', 'A.out -> B.out #blue [ortho]', 'A.out -> X.node #rose [ortho]']).map((wires) => seen(parts, wires));
		for (const drawn of all) expect(drawn).toEqual(all[0]);
	});

	/** The colors of the traces, from the lowest to the one on top. */
	const painted = (parts: readonly string[], wires: readonly string[], mode: 'full' | 'embedded-css' | 'default') =>
		[...compileSchematic([...parts, ...wires].join('\n'), { bounds: { width: 700, height: 600 }, title: 'order', mode }).svg.matchAll(/schematic-token--(\w+) schematic-trace/g)].map((match) => match[1]!);

	test.each(['full', 'embedded-css', 'default'] as const)('the same color is on top whichever line comes first, in %s mode', (mode) => {
		const repeated = ['A.out -> X.node #blue [ortho]', 'A.out -> B.out #blue [ortho]', 'A.out -> X.node #emerald [ortho]'];
		const loop = ['A.out -> X.node #emerald [ortho]', 'X.node -> B.out #blue [ortho]', 'B.out -> A.out #cyan [ortho]'];
		const straight = ['A.out -> X.node #emerald [line]', 'A.out -> X.node #blue [line]'];
		const parts = ['testpoint:X at (260, 300) #slate [labels=none]', ...AROUND];
		for (const [wires, colors] of [[repeated, ['blue', 'emerald']], [loop, ['blue', 'cyan', 'emerald']], [straight, ['blue', 'emerald']]] as const) {
			for (const order of orders(wires)) expect(painted(parts, order, mode).filter((color, i, all) => color !== all[i - 1])).toEqual(colors);
		}
	});

	test('connections without a loop are painted in the order of their lines, and every connection keeps its line', () => {
		const parts = ['testpoint:X at (260, 300) #slate [labels=none]', ...AROUND];
		const tree = ['A.out -> X.node #emerald [ortho]', 'B.out -> X.node #blue [ortho]'];
		expect(painted(parts, tree, 'full')).toEqual(['emerald', 'blue']);
		expect(painted(parts, [...tree].reverse(), 'default')).toEqual(['blue', 'emerald']);
		const { svg } = compileSchematic([...parts, ...tree, 'A.out -> X.node #amber [ortho]'].join('\n'), { bounds: { width: 700, height: 600 }, title: 'order', mode: 'full', idPrefix: 'p' });
		expect([...svg.matchAll(/data-source-line="(\d+)"[^>]*>(?:<path[^>]*carrier[^>]*>)?<path id="(p-wire-\d+)-vector" class="schematic-token schematic-token--(\w+) schematic-trace/g)].map((match) => match.slice(1))).toEqual([
			['6', 'p-wire-2', 'amber'], ['5', 'p-wire-1', 'blue'], ['4', 'p-wire-0', 'emerald']
		]);
	});

	test.each(['full', 'embedded-css', 'default'] as const)('a loop in one net does not change how other nets are painted (%s mode)', (mode) => {
		const parts = ['A', 'B', 'C', 'D', 'E', 'F'].map((id, i) => `resistor:${id} at (${i % 2 ? 400 : 120}, ${100 + 100 * Math.floor(i / 2)}) #slate`);
		const others = ['A.out -> B.in #slate [ortho]', 'C.out -> D.in #amber [ortho]'];
		/* The loop alone is painted by color, in the places of its own lines. */
		const wires = ['E.out -> F.in #emerald [ortho]', others[0]!, 'E.out -> F.in #cyan [ortho]', others[1]!];
		expect(painted(parts, wires, mode)).toEqual(['cyan', 'slate', 'emerald', 'amber']);

		const boxes = ['A', 'B', 'C', 'D'].map((id, i) => `class:${id} "${id}" at (${i % 2 ? 460 : 160}, ${i < 2 ? 120 : 400}) #slate`);
		const connectors = ['A.right -> B.left #slate [ortho association]', 'C.right -> D.left #emerald [ortho association]', 'C.right -> D.left #blue [ortho dependency]'];
		expect(painted(boxes, connectors, mode)).toEqual(['slate', 'blue', 'emerald']);
	});

	test('two kinds of connector between the same sides keep their lanes whichever line comes first', () => {
		const parts = ['class:C "C" at (160, 300) #slate', 'class:D "D" at (460, 120) #slate'];
		const all = orders(['C.right -> D.left #blue [ortho composition]', 'C.right -> D.left #blue [ortho association]', 'C.right -> D.left #blue [ortho dependency]']).map((wires) => seen(parts, wires));
		expect(new Set(all[0])).toHaveProperty('size', 3);
		for (const drawn of all) expect(drawn).toEqual(all[0]);
	});

	test.each(['full', 'embedded-css', 'default'] as const)('a crossing junction inherits the top painted wire color in every line order (%s mode)', (mode) => {
		const crossParts = [
			'resistor:A at (100, 250) #amber',
			'resistor:B at (600, 250) #amber',
			'resistor:C at (350, 90) #amber [orientation=down]',
			'resistor:D at (350, 450) #amber [orientation=down]'
		];
		for (const [vColor, expected] of [['amber', 'emerald'], ['slate', 'slate']] as const) {
			const wires = [
				`C.out -> D.in #${vColor} [ortho net=N]`,
				'A.out -> B.in #blue [ortho net=N]',
				'A.out -> B.in #emerald [ortho net=N]'
			];
			for (const order of orders(wires)) {
				const { svg } = compileSchematic([...crossParts, ...order].join('\n'), { bounds: { width: 700, height: 600 }, title: 'cross', mode });
				if (mode === 'full') {
					const dots = [...svg.matchAll(/schematic-token--(\w+) schematic-node-fill schematic-junction"[^>]*cx="350" cy="250"/g)].map((m) => m[1]);
					expect(dots).toEqual([expected]);
				} else {
					const dots = [...svg.matchAll(/schematic-token--(\w+) schematic-node-fill"[^>]*d="[^"]*M 347 250 a 3 3/g)].map((m) => m[1]);
					expect(dots).toEqual([expected]);
				}
			}
		}
	});

	test('a crossing takes its color from the two wires that cross there, wherever the loop of the net is', () => {
		const parts = [
			'resistor:A at (100, 250) #amber',
			'resistor:B at (600, 250) #amber',
			'resistor:C at (350, 90) #amber [orientation=down]',
			'resistor:D at (350, 400) #amber [orientation=down]',
			'resistor:E at (100, 550) #amber',
			'resistor:F at (600, 550) #amber'
		];
		const wires = ['A.out -> B.in #amber [ortho net=N]', 'C.out -> D.in #blue [ortho net=N]', 'E.out -> F.in #cyan [ortho net=N]', 'E.out -> F.in #slate [ortho net=N]'];
		for (const order of orders(wires)) {
			const { svg } = compileSchematic([...parts, ...order].join('\n'), { bounds: { width: 700, height: 600 }, title: 'cross', mode: 'full' });
			expect([...svg.matchAll(/schematic-token--(\w+) schematic-node-fill schematic-junction"[^>]*cx="350" cy="250"/g)].map((m) => m[1])).toEqual(['blue']);
		}
	});
});

describe('test points', () => {
	const traces = (svg: string) => [...svg.matchAll(/schematic-trace[^"]*" d="([^"]*)"/g)].map((match) => match[1]!);
	const draw = (lines: readonly string[], bounds = { width: 700, height: 480 }) => compileSchematic(lines.join('\n'), { bounds, title: 'test point', mode: 'full' });
	/* The parts around X1, one on each side, and a wire from each. */
	const PARTS = {
		left: 'resistor:RA "a" at (160, 220) #amber', right: 'resistor:RB "b" at (520, 220) #amber',
		above: 'resistor:RC "c" at (340, 80) #amber [orientation=down]', below: 'resistor:RD "d" at (340, 380) #amber [orientation=down]'
	};
	const WIRES = { left: 'RA.out -> X1.node #amber [ortho]', right: 'X1.node -> RB.in #amber [ortho]', above: 'RC.out -> X1.node #amber [ortho]', below: 'X1.node -> RD.in #amber [ortho]' };
	const STRAIGHT = { left: 'M 202 220 H 340', right: 'M 340 220 H 478', above: 'M 340 122 V 220', below: 'M 340 220 V 338' };
	type Side = keyof typeof PARTS;
	const star = (sides: readonly Side[], point = 'testpoint:X1 at (340, 220) #slate [labels=none]') => draw([point, ...sides.map((side) => PARTS[side]), ...sides.map((side) => WIRES[side])]);

	test('a chain through a test point routes, straight on both sides', () => {
		/* Both wires had to leave by the left of the circle, so the one to C1
		   turned back over the one from R1 and the document failed (#49). */
		const result = compileSchematic(
			`resistor:R1 at (80, 60) #amber
testpoint:X1 at (180, 60) #slate
capacitor:C1 at (280, 60) #cyan
R1.out -> X1.node #amber [ortho]
X1.node -> C1.in #slate [ortho]`,
			{ bounds: { width: 360, height: 120 }, title: 'chain', mode: 'full' }
		);
		expect(traces(result.svg)).toEqual(['M 122 60 H 180', 'M 180 60 H 238']);
		expect(result.svg).not.toContain('schematic-junction');
	});

	test.each(['left', 'right', 'above', 'below'] as const)('one wire reaches a test point straight, from %s', (side) => {
		expect(traces(star([side]).svg)).toEqual([STRAIGHT[side]]);
	});

	test.each<[string, Side[]]>([
		['left, right and above', ['left', 'right', 'above']], ['left, right and below', ['left', 'right', 'below']], ['left, above and below', ['left', 'above', 'below']],
		['right, above and below', ['right', 'above', 'below']], ['all four sides', ['left', 'right', 'above', 'below']]
	])('every wire meets at the test point, from %s', (_, sides) => {
		/* Only one of them reached it; the others tapped that one elsewhere. */
		const result = star(sides);
		expect(traces(result.svg)).toEqual(sides.map((side) => STRAIGHT[side]));
		expect(result.svg).not.toContain('schematic-junction');
		expect(traces(star(sides, 'junction:X1 at (340, 220) #slate [labels=none]').svg)).toEqual(traces(result.svg));
	});

	test('a fifth wire joins its net beside a test point, as it does at a junction', () => {
		const lines = ['testpoint:X1 at (340, 220) #slate [labels=none]', ...Object.values(PARTS), 'resistor:RE "e" at (520, 350) #amber', ...Object.values(WIRES), 'X1.node -> RE.in #amber [ortho]'];
		const result = draw(lines);
		expect(traces(result.svg)).toEqual([...Object.values(STRAIGHT), 'M 444 220 V 350 H 478']);
		expect(result.svg.match(/schematic-junction/g)).toHaveLength(1);
	});

	test('four wires with an arrowhead each reach a test point, and a fifth has no side left, as at a junction', () => {
		/* An arrowhead never lands on another wire, so such a wire cannot join its net beside the point. */
		const arrows = ['RA.out', 'RB.in', 'RC.out', 'RD.in', 'RE.in'].map((pin) => `${pin} -> X1.node #amber [ortho arrow]`);
		for (const kind of ['testpoint', 'junction']) {
			const lines = [`${kind}:X1 at (340, 220) #slate [labels=none]`, ...Object.values(PARTS), 'resistor:RE "e" at (520, 350) #amber'];
			expect(traces(draw([...lines, ...arrows.slice(0, 4)]).svg)).toEqual(['M 202 220 H 340', 'M 478 220 H 340', 'M 340 122 V 220', 'M 340 338 V 220']);
			expect(() => draw([...lines, ...arrows])).toThrow('Line 11: No orthogonal route from RE.in to X1.node clears every component and earlier trace');
		}
	});

	test('a fifth wire with an arrowhead takes a side, and a plain one gives it up', () => {
		/* The four plain wires took the sides first, though each can join its net beside the point; whichever is written first. */
		const lines = ['testpoint:X1 at (340, 220) #slate [labels=none]', ...Object.values(PARTS), 'resistor:RE "e" at (520, 350) #amber'];
		const wires = [...Object.values(WIRES), 'RE.in -> X1.node #amber [ortho arrow]'];
		const drawn = traces(draw([...lines, ...wires]).svg);
		expect(drawn).toHaveLength(5);
		expect(drawn[4]).toMatch(/^M 478 350 .*(H 340|V 220)$/);
		expect(traces(draw([...lines, ...wires.reverse()]).svg).sort()).toEqual([...drawn].sort());
	});

	test('a test point that nothing is wired to moves no wire', () => {
		/* Found by the layout search: the lines through its centre are for its own net, and this one took them. */
		const result = compileSchematic(
			`flipflop:C0 "Microcontroller" at (780, 220) #slate [type=d orientation=down]
testpoint:C2 "1 k\\Omega" at (880, 280) #cyan
amplifier:C6 "x" at (700, 340) #blue [type=opamp]
C0.clock -> C6.out #blue [ortho label="bus"]`,
			{ bounds: { width: 1000, height: 550 }, title: 'loose', mode: 'full' }
		);
		expect(traces(result.svg)).toEqual(['M 730 220 H 640 V 408 H 760 V 340 H 748']);
	});

	test('an arrowhead changes the order of no net that has a route without it', () => {
		/* All found by the layout search, and all drawn as in 1.10.1: three wires at a junction, five at a pin, which has one side, and five at a junction. */
		const three = compileSchematic(
			`junction:C0 "x" at (700, 100) #blue
transistor:C1 "R" at (280, 240) #slate [type=nmos orientation=left]
mux:C2 "R" at (840, 80) #amber [inputs=4 orientation=up]
C2.in1 -> C0.node #blue [ortho]
C2.in4 -> C0.node #blue [ortho net=N0 arrow]
C1.gate -> C0.node #blue [bezier]`,
			{ bounds: { width: 1200, height: 400 }, title: 'three', mode: 'full' }
		);
		expect(traces(three.svg).slice(0, 2)).toEqual(['M 814.8 138 V 150 H 700 V 100', 'M 865.2 138 V 168 H 695 V 100 H 700']);
		const five = compileSchematic(
			`not:C0 "Microcontroller" at (840, 360) #amber [orientation=left]
not:C1 "Q" at (380, 180) #amber [orientation=up]
cnot:C2 "Q" at (540, 240) #blue [orientation=down]
C0.in1 -> C1.in1 #blue [ortho label="bus"]
C2.in1 -> C1.in1 #blue [ortho net=N0]
C0.in1 -> C1.in1 #blue [ortho arrow]
C2.in1 -> C1.in1 #blue [ortho]
C1.in1 -> C2.target #blue [ortho]`,
			{ bounds: { width: 1000, height: 700 }, title: 'five', mode: 'full' }
		);
		expect(traces(five.svg)[4]).toBe('M 380 228 V 256 H 396 V 240 H 531');
		const crowded = draw([
			'junction:X at (400, 300) #slate', 'resistor:R0 at (490, 460) #amber [orientation=up]', 'resistor:R1 at (650, 310) #amber [orientation=left]', 'resistor:R2 at (690, 80) #amber [orientation=left]', 'resistor:R3 at (130, 110) #amber', 'resistor:R4 at (250, 100) #amber [orientation=left]',
			'R0.in -> X.node #amber [ortho]', 'R1.out -> X.node #amber [ortho arrow]', 'R2.in -> X.node #amber [ortho]', 'R3.out -> X.node #amber [ortho]', 'R4.in -> X.node #amber [ortho]'
		], { width: 800, height: 600 });
		expect(traces(crowded.svg)).toEqual(['M 490 502 V 514 H 400 V 300', 'M 608 310 H 405 V 300 H 400', 'M 732 80 H 744 V 110 H 400', 'M 172 110 H 196 V 300 H 400', 'M 292 100 H 400 V 300']);
	});

	test.each([-11, -6, -1, 1, 6, 11])('a wire of its own net passes a test point %s units off its centre outside the circle', (offset) => {
		/* It cut through the circle, and the wire of X joined it outside. */
		const result = draw(['resistor:A at (100, 200) #blue', 'resistor:B at (500, 200) #blue', `testpoint:X at (300, ${200 + offset}) #slate`, 'A.out -> B.in #blue [ortho]', 'X.node -> B.in #blue [ortho]']);
		const y = 200 + offset;
		for (const [x0, y0, x1, y1] of traces(result.svg).flatMap(segmentsOf)) {
			const outside = Math.max(x0, x1) <= 288 || Math.min(x0, x1) >= 312 || Math.max(y0, y1) <= y - 12 || Math.min(y0, y1) >= y + 12;
			expect(outside || (x0 === 300 && x1 === 300) || (y0 === y && y1 === y), `${x0},${y0} to ${x1},${y1}`).toBe(true);
		}
	});

	test.each([4, 11, 12, 13])('an open marker at a test point %s units off the wire is entered from its back', (offset) => {
		/* The last run was no longer than the marker, so nothing of it was left and the wire entered the diamond from its side. */
		const [route] = traces(draw(['resistor:A at (100, 200) #blue', `testpoint:X at (300, ${200 + offset}) #slate`, 'A.out -> X.node #blue [ortho marker-end=diamond]']).svg);
		const [x0, y0, x1, y1] = segmentsOf(route!).at(-1)!;
		expect(Math.abs(x1 - x0) + Math.abs(y1 - y0), route).toBeGreaterThan(0);
		expect([[288, 200 + offset], [300, 188 + offset], [300, 212 + offset], [312, 200 + offset]], route).toContainEqual([x1, y1]);
		/* It runs on towards the centre. */
		expect(x0 === x1 ? x1 === 300 : y1 === 200 + offset, route).toBe(true);
	});

	test.each(['', ' arrow', ' marker-end=open-arrow'])('a wire whose options end in "ortho%s" may turn 12 units from a test point', (marker) => {
		/* Only a triangle and a diamond are that long. */
		const [route] = traces(draw(['resistor:A at (100, 200) #blue', 'testpoint:X at (300, 212) #slate', `A.out -> X.node #blue [ortho${marker}]`]).svg);
		expect(route).toMatch(/^M 142 200 H 300 V /);
	});

	/** Whether the last run of a trace, or its first one, ends at the back of a 12-unit marker at (x, y), on a line through the point. */
	const entersBack = (route: string, x: number, y: number, end: 'start' | 'end' = 'end'): boolean => {
		const runs = segmentsOf(route);
		const [a, b, c, d] = end === 'end' ? runs.at(-1)! : runs[0]!;
		const [x0, y0, x1, y1] = end === 'end' ? [a, b, c, d] : [c, d, a, b];
		return Math.abs(x1 - x0) + Math.abs(y1 - y0) > 0 && (x0 === x1 ? x1 === x && Math.abs(y1 - y) === 12 : y1 === y && Math.abs(x1 - x) === 12);
	};

	test.each(['', ' [label-pos=top]', ' [label-pos=right]', ' [label-pos=left]'])('open markers on up to three of four wires take no lane from the others, at "testpoint:X%s"', (place) => {
		/* Room kept at the circle for one marker closed the lane under the name to all four wires; and with the name on one side,
		   the plain wires took the other three before the marked one. 1.10.1 draws the same 14. */
		const STAR = [`testpoint:X at (340, 220) #slate${place}`, 'resistor:RA at (160, 220) #amber', 'resistor:RB at (520, 220) #amber', 'resistor:RC at (340, 80) #amber [orientation=down]', 'resistor:RD at (340, 380) #amber [orientation=down]'];
		const pins = ['RA.out', 'RB.in', 'RC.out', 'RD.in'];
		for (let marked = 0; marked < 14; marked += 1) {
			const open = pins.map((_, side) => ((marked >> side) & 1) === 1);
			const drawn = traces(draw([...STAR, ...pins.map((pin, side) => `${pin} -> X.node #amber [ortho${open[side] ? ' marker-end=diamond' : ''}]`)]).svg);
			for (const [side, route] of drawn.entries()) if (open[side]) expect(entersBack(route, 340, 220), `${marked}: ${route}`).toBe(true);
			expect(drawn).toHaveLength(4);
		}
	});

	test.each(['diamond', 'triangle', 'open-arrow', 'arrow'])('a part close to a test point reaches it with a %s', (marker) => {
		/* Its wire starts 12 units off the pin, beside the circle. */
		const [route] = traces(draw(['resistor:A at (367, 204) #blue', 'testpoint:X at (300, 200) #slate', `A.in -> X.node #blue [ortho marker-end=${marker}]`]).svg);
		if (marker === 'diamond' || marker === 'triangle') expect(entersBack(route!, 300, 200), route).toBe(true);
		else expect(route).toMatch(/^M 325 204 /);
	});

	test.each([
		...['', ' [label-pos=top]'].flatMap((place): [string, number, number, string][] => [['', 354, 228, place], ['', 354, 252, place], [' [orientation=down]', 312, 308, place], [' [orientation=up]', 312, 186, place]]), ['', 356, 228, ' [label-pos=left]'], ['', 356, 252, ' [label-pos=left]']
	])('a pin at the corner of the circle%s, from (%s, %s), still leads round to the back of a diamond, at "testpoint:X%s"', (turn, x, y, place) => {
		/* The lead of the pin ends on a line through the centre, 12 units from it: turning in there leaves no run. */
		const [route] = traces(draw([`resistor:A at (${x}, ${y}) #blue${turn}`, `testpoint:X at (300, 240) #slate${place}`, 'A.in -> X.node #blue [ortho marker-end=diamond]']).svg);
		expect(entersBack(route!, 300, 240), route).toBe(true);
	});

	test('a line of another part inside the circle gives a wire no shorter way to the side of a diamond', () => {
		/* The search takes the last two runs in one step from a line at x = 291, which B brings. */
		const [route] = traces(draw(['resistor:A at (312, 174) #blue [orientation=down]', 'resistor:B at (291, 400) #blue [orientation=down]', 'testpoint:X at (300, 240) #slate', 'A.out -> X.node #blue [ortho marker-end=diamond]']).svg);
		expect(entersBack(route!, 300, 240), route).toBe(true);
	});

	test.each(['ortho', 'line'])('an open marker on a wire that is %s takes no lane from another net', (curve) => {
		const result = draw([
			'resistor:A at (100, 200) #blue', 'testpoint:X at (300, 200) #slate', 'resistor:B at (366, 204) #blue', 'resistor:C at (300, 360) #blue [orientation=down]',
			`A.out -> X.node #blue [${curve} marker-end=diamond]`, 'B.in -> C.in #blue [ortho]'
		]);
		expect(traces(result.svg)[1]).toBe('M 324 204 H 312 V 212 H 300 V 318');
	});

	test.each(['right', 'left'])('four open markers with the name on the %s of the point have no route, as in 1.10.1', (place) => {
		/* The name takes one of the four sides, and no diamond is entered from its side instead. */
		const lines = [`testpoint:X at (340, 220) #slate [label-pos=${place}]`, 'resistor:RA at (160, 220) #amber', 'resistor:RB at (520, 220) #amber', 'resistor:RC at (340, 80) #amber [orientation=down]', 'resistor:RD at (340, 380) #amber [orientation=down]'];
		expect(() => draw([...lines, ...['RA.out', 'RB.in', 'RC.out', 'RD.in'].map((pin) => `${pin} -> X.node #amber [ortho marker-end=diamond]`)])).toThrow('No orthogonal route from');
	});

	test.each([['before', false], ['after', true]])('a connection written twice is entered from the back of its diamond, with the marked one %s the plain one', (_, last) => {
		/* The second wire of a pair follows the first, and the plain one turned 12 units from the point. */
		const pair = ['A.out -> X.node #blue [ortho marker-end=diamond]', 'A.out -> X.node #blue [ortho]'];
		const drawn = traces(draw(['resistor:A at (100, 200) #blue', 'testpoint:X at (300, 212) #slate', ...(last ? pair.reverse() : pair)]).svg);
		expect(entersBack(drawn[last ? 1 : 0]!, 300, 212), drawn.join(' | ')).toBe(true);
	});

	test('a wire that passes through a test point leaves room for the diamond of one that follows it', () => {
		/* The wire of R5 is drawn first, through the centre of T1, and turned 12 units from it. */
		const drawn = traces(
			draw([
				'testpoint:T1 at (225, 286) #slate [label-pos=top]', 'resistor:R3 at (606, 279) #amber [orientation=right]', 'resistor:R2 at (254, 468) #amber [orientation=down]', 'resistor:R5 at (214, 369) #amber [orientation=up]',
				'T1.node -> R3.in #blue [ortho marker-start=diamond]', 'R5.in -> R3.in #cyan [ortho]'
			], { width: 800, height: 600 }).svg
		);
		expect(entersBack(drawn[0]!, 225, 286, 'start'), drawn.join(' | ')).toBe(true);
	});

	test('known limit: a wire that follows another through a gap of 12 units enters its diamond from the side', () => {
		/* Not the drawing to aim for. Found by a search over nets with loops: between the names of T0 and J, only the left of T0
		   is free, 12 units wide. The first wire turns there, and the third has to follow it, so nothing is left of its last run
		   and it enters the diamond of T0 from the side. Alone, the third wire has no route. 1.10.1 enters that diamond from its
		   back, but draws the wire through the name T0. If a change of the router corrects this end, change this test with it. */
		const drawn = traces(
			draw([
				'testpoint:T0 at (440, 220) #slate [label-pos=left]', 'testpoint:T2 at (580, 80) #slate [labels=none]', 'junction:J at (440, 240) #slate', 'resistor:R0 at (180, 120) #amber [orientation=down]', 'resistor:R1 at (80, 360) #amber [orientation=left]',
				'T0.node -> T2.node #blue [ortho marker-end=triangle]', 'R0.in -> T0.node #blue [ortho]', 'T2.node -> T0.node #blue [ortho marker-start=diamond marker-end=diamond]', 'R1.out -> R0.in #blue [ortho]'
			], { width: 800, height: 600 }).svg
		);
		expect(drawn).toHaveLength(4);
		expect(drawn[0]).toMatch(/^M 440 220 H 428 V /);
		expect(drawn[2]).toMatch(/ V 220 H 428$/);
		expect([entersBack(drawn[2]!, 580, 80, 'start'), entersBack(drawn[2]!, 440, 220)], drawn[2]).toEqual([true, false]);
	});

	test('a net without a route is drawn again with its arrowheads first, though only four wires meet', () => {
		/* Found by a search round a test point: R1 took the side that the arrowhead of R3 needs. 1.10.1 draws it. */
		const drawn = traces(
			draw([
				'testpoint:X at (400, 300) #slate [label-pos=top]', 'resistor:R0 at (250, 460) #amber [orientation=left]', 'resistor:R1 at (270, 140) #amber [orientation=down]', 'resistor:R2 at (420, 360) #amber [orientation=up]', 'resistor:R3 at (490, 90) #amber [orientation=up]',
				'R0.out -> X.node #amber [ortho arrow]', 'R1.out -> X.node #amber [ortho]', 'R3.out -> X.node #amber [ortho arrow]'
			], { width: 800, height: 600 }).svg
		);
		expect(drawn).toHaveLength(3);
		for (const route of [drawn[0]!, drawn[2]!]) expect(segmentsOf(route).at(-1)!.slice(2), route).toEqual([400, 300]);
	});

	test('a net that has no route with its open markers first is drawn in the order of its parts', () => {
		/* Found by a search over nets with loops: the diamonds of T0 and T2 left no way for the wire of R1. */
		const drawn = traces(
			draw([
				'testpoint:T0 at (320, 500) #slate [label-pos=right]', 'testpoint:T2 at (320, 360) #slate [label-pos=top]', 'resistor:R0 at (300, 400) #amber [orientation=right]', 'resistor:R1 at (560, 260) #amber [orientation=right]', 'resistor:R3 at (300, 120) #amber [orientation=left]',
				'T2.node -> R1.in #blue [ortho]', 'T2.node -> R1.in #blue [ortho marker-start=triangle]', 'T0.node -> T2.node #blue [ortho marker-start=diamond marker-end=diamond]', 'R3.out -> T2.node #blue [ortho]'
			], { width: 800, height: 600 }).svg
		);
		expect(drawn).toHaveLength(4);
		expect([entersBack(drawn[1]!, 320, 360, 'start'), entersBack(drawn[2]!, 320, 500, 'start'), entersBack(drawn[2]!, 320, 360)], drawn.join(' | ')).toEqual([true, true, true]);
	});

	const MIXED = ['resistor:RA at (160, 220) #amber', 'resistor:RB at (520, 220) #amber', 'resistor:RC at (340, 80) #amber [orientation=down]', 'resistor:RD at (340, 380) #amber [orientation=down]', 'resistor:RE at (520, 350) #amber'];
	const MIXED_PINS = ['RA.out', 'RB.in', 'RC.out', 'RD.in', 'RE.in'];
	/** Four or five wires to one test point, with a marker 12 units long on one of them and a shorter one on another. */
	const mixed = (count: number, place: string, long: readonly [number, string], short: readonly [number, string]): string[] =>
		traces(
			draw([
				`testpoint:X at (340, 220) #slate${place}`, ...MIXED.slice(0, count),
				...MIXED_PINS.slice(0, count).map((pin, wire) => `${pin} -> X.node #amber [ortho${wire === long[0] ? ` marker-end=${long[1]}` : wire === short[0] ? ` marker-end=${short[1]}` : ''}]`)
			]).svg
		);

	describe.each([['diamond', 'arrow'], ['diamond', 'open-arrow'], ['triangle', 'arrow'], ['triangle', 'open-arrow']])('a %s and an %s at one test point', (long, short) => {
		test('have a route where five wires meet', () => {
			/* The second try put the arrowhead first and left the diamond without a side. 1.10.1 draws it. */
			const drawn = mixed(5, '', [1, long], [4, short]);
			expect(drawn).toHaveLength(5);
			expect(entersBack(drawn[1]!, 340, 220), drawn[1]).toBe(true);
		});

		test('have a route where four wires meet and the name takes the right', () => {
			const drawn = mixed(4, ' [label-pos=right]', [1, long], [3, short]);
			expect(drawn).toHaveLength(4);
			expect(entersBack(drawn[1]!, 340, 220), drawn[1]).toBe(true);
		});
	});

	test.each([[4, ''], [4, ' [label-pos=top]'], [4, ' [label-pos=right]'], [4, ' [label-pos=left]'], [5, ''], [5, ' [label-pos=top]'], [5, ' [label-pos=right]'], [5, ' [label-pos=left]']])('%s wires with a diamond on one and an arrow on another have a route, whichever they are, at "testpoint:X%s"', (count, place) => {
		for (let far = 0; far < count; far += 1) {
			for (let near = 0; near < count; near += 1) {
				if (far === near) continue;
				const drawn = mixed(count, place, [far, 'diamond'], [near, 'arrow']);
				expect(entersBack(drawn[far]!, 340, 220), `${far}, ${near}: ${drawn[far]}`).toBe(true);
				/* The arrow has a side of its own too, and ends at the centre. */
				expect(segmentsOf(drawn[near]!).at(-1)!.slice(2), `${far}, ${near}: ${drawn[near]}`).toEqual([340, 220]);
			}
		}
	});

	test('a net with both kinds of marker is still drawn with its diamonds in the order of its parts', () => {
		/* Found by a search over nets with loops. With every marker first there is no route here, so that is the last try, not the second. */
		const drawn = traces(
			draw([
				'testpoint:T0 at (640, 180) #slate [label-pos=left]', 'testpoint:T1 at (500, 460) #slate [label-pos=top]', 'resistor:R0 at (620, 220) #amber [orientation=right]', 'resistor:R1 at (120, 220) #amber [orientation=right]', 'resistor:R3 at (540, 300) #amber [orientation=left]',
				'T0.node -> R3.in #blue [ortho marker-start=open-arrow]', 'T0.node -> T1.node #blue [ortho marker-start=diamond marker-end=diamond]', 'T0.node -> R1.out #blue [ortho]', 'T0.node -> T1.node #blue [ortho marker-end=arrow]'
			], { width: 800, height: 600 }).svg
		);
		expect(drawn).toHaveLength(4);
		expect([entersBack(drawn[1]!, 640, 180, 'start'), entersBack(drawn[1]!, 500, 460)], drawn[1]).toEqual([true, true]);
	});

	test('a diamond is entered from its back wherever its test point lies on the sheet', () => {
		/* The marked ends are looked up by position, in cells of 128 units. */
		for (let shift = 0; shift < 128; shift += 4) {
			for (const [x, y] of [[300 + shift, 212], [300, 212 + shift]] as const) {
				const [route] = traces(draw([`resistor:A at (${x - 200}, ${y - 12}) #blue`, `testpoint:X at (${x}, ${y}) #slate`, 'A.out -> X.node #blue [ortho marker-end=diamond]']).svg);
				expect(entersBack(route!, x, y), `${x}, ${y}: ${route}`).toBe(true);
			}
		}
	});

	test.each<[string, Side[]]>([
		['left, right and above', ['left', 'right', 'above']], ['above and below', ['above', 'below']], ['all four sides', ['left', 'right', 'above', 'below']]
	])('the name of a test point leaves every side free, from %s', (_, sides) => {
		/* The name stood above the circle and the value below, so a wire from there had to go round it. */
		for (const point of ['testpoint:X1 "T" at (340, 220) #slate', 'testpoint:X1 at (340, 220) #slate', 'testpoint:X1 "T" at (340, 220) #slate [labels=value]']) {
			expect(traces(star(sides, point).svg), point).toEqual(sides.map((side) => STRAIGHT[side]));
		}
	});

	test('the name of a test point stands where the name of a junction does', () => {
		const text = (kind: string) => [...star(['left'], `${kind}:X1 "T" at (340, 220) #slate`).svg.matchAll(/<text class="schematic-(?:designator|label)"[^>]*>(?:X1|T)<\/text>/g)].map((match) => match[0]);
		expect(text('testpoint')).toHaveLength(2);
		expect(text('testpoint')).toEqual(text('junction'));
	});

	test.each(['', ' "WWWWWWWWWW"'])('the text of a test point%s stays on the sheet', (label) => {
		/* The text is on one side only, so it reaches twice as far as centred text of the same length. */
		const at = (x: number, options = '') => () => draw([`testpoint:WWWWWWWWWW${label} at (${x}, 60) #slate${options}`], { width: 400, height: 120 });
		expect(at(310)).toThrow(/exceeds the declared 400x120 bounds/);
		expect(at(260)).not.toThrow();
		expect(at(386, ' [labels=none]')).not.toThrow();
	});

	test('a part placed beside a test point keeps the gap from its text, and one beside a junction stays where it was', () => {
		const placed = (kind: string, relation: string) => parseSchematic(`${kind}:X "OUTPUT VOLTAGE" at (300, 300) #slate\nresistor:R ${relation} X by 20 #amber`, { bounds: { width: 700, height: 600 }, title: 'placed' }).components.map((part) => ({ x: part.x, box: componentRectangle(part) }));
		const [point, right] = placed('testpoint', 'right-of');
		expect(point!.box.maxX).toBeCloseTo(423.56);
		expect(right!.box.minX).toBeCloseTo(point!.box.maxX + 20);
		const [above, part] = placed('testpoint', 'above');
		expect(part!.box.maxY).toBeCloseTo(above!.box.minY - 20);
		expect(placed('junction', 'right-of')[1]!.x).toBeCloseTo(424.78);
	});

	test('the position in a message about the bounds is one that fits', () => {
		const at = (x: number, y: number) => () => draw([`testpoint:TP1 at (${x}, ${y}) #slate`], { width: 700, height: 600 });
		expect(at(670, 100)).toThrow(/extends 7 past x=700; move TP1 to x <= 663\./);
		expect(at(664, 100)).toThrow(/extends 1 past x=700; move TP1 to x <= 663\./);
		expect(at(663, 100)).not.toThrow();
		expect(at(11.7, 100)).toThrow(/extends 1 left of x=0; move TP1 to x >= 12\./);
		expect(at(12, 100)).not.toThrow();
	});

	test.each([[230, 200], [170, 200], [200, 210], [200, 190]])('the position in the message about an overlap at (%s, %s) is one that fits', (x, y) => {
		const parts = { R1: { x: 200.4, y: 200.4 }, R2: { x, y } };
		const compile = () => draw(Object.entries(parts).map(([id, at]) => `resistor:${id} at (${at.x}, ${at.y}) #amber`), { width: 700, height: 600 });
		let advice: RegExpExecArray | null = null;
		try {
			compile();
		} catch (error) {
			advice = /move (R[12]) to ([xy]) [<>]= (\d+)/.exec((error as Error).message);
		}
		parts[advice![1] as 'R1' | 'R2'][advice![2] as 'x' | 'y'] = Number(advice![3]);
		expect(compile).not.toThrow();
	});

	test('a wire from above goes round the text of a test point that is set there, and still ends at its centre', () => {
		const point = 'testpoint:X1 "T" at (340, 220) #slate [label-pos=top]';
		const [route] = traces(star(['above'], point).svg);
		expect(route).not.toBe(STRAIGHT.above);
		expect(route).toMatch(/^M 340 122 .*(H 340|V 220)$/);
		const [left, right, above] = traces(star(['left', 'right', 'above'], point).svg);
		expect(left).toBe(STRAIGHT.left);
		expect(right).toMatch(/^M 340 220 .* H 478$/);
		expect(above).toMatch(/^M 340 122 .*(H 340|V 220)$/);
	});

	test.each([
		[420, 140, 420, 380], [420, 141, 420, 380], [420, 150, 420, 380], [420, 154, 420, 380], [420, 156, 420, 380],
		[420, 80, 420, 270], [294, 185, 550, 185], [120, 185, 414, 185]
	])('a lead turns before test-point text from (%i,%i) to (%i,%i)', (x, y, u, v) => {
		const turn = x === u ? 'orientation=down ' : '';
		const parts = [
			`testpoint:X ${turn ? '"OUTPUT VOLTAGE" ' : ''}at (340,220) #slate`,
			`resistor:A at (${x},${y}) #amber [${turn}labels=none]`,
			`resistor:B at (${u},${v}) #amber [${turn}labels=none]`
		];
		for (const wire of ['A.out -> B.in', 'B.in -> A.out']) {
			const result = draw([...parts, wire + ' #amber [ortho]']);
			expect(checkLabelOverlaps(result.document)).toEqual([]);
		}
	});

	test('another net keeps clear of the circle of a test point', () => {
		/* It would run straight through X1, which is wired to RB. */
		const lines = ['testpoint:X1 at (340, 220) #slate [labels=none]', PARTS.right, PARTS.above, PARTS.below, WIRES.right, 'RC.out -> RD.in #blue [ortho]'];
		const foreign = segmentsOf(traces(draw(lines).svg)[1]!);
		expect(foreign.length).toBeGreaterThan(1);
		for (const [x0, y0, x1, y1] of foreign) {
			expect(Math.max(x0, x1) <= 328 || Math.min(x0, x1) >= 352 || Math.max(y0, y1) <= 208 || Math.min(y0, y1) >= 232, `${x0},${y0} to ${x1},${y1}`).toBe(true);
		}
	});
});

describe('junction parts', () => {
	const traces = (svg: string) => [...svg.matchAll(/schematic-trace[^"]*" d="([^"]*)"/g)].map((match) => match[1]!);

	test('wires written to a junction meet at it, straight, from any side', () => {
		/* A junction's node was a pin with a lead pointing left and a no-branch
		   ring around it, so only one wire reached it and the rest tapped that
		   one nearby, with dots of their own. */
		const result = compileSchematic(
			`resistor:R1 "a" at (200, 160) #amber
junction:N1 "N" at (360, 160) #amber
resistor:R2 "b" at (520, 160) #amber
capacitor:C1 "c" at (360, 280) #cyan [orientation=down]
R1.out -> N1.node #amber [ortho]
N1.node -> R2.in #amber [ortho]
N1.node -> C1.in #amber [ortho]`,
			{ bounds: { width: 700, height: 400 }, title: 'tee', mode: 'full' }
		);
		expect(traces(result.svg)).toEqual(['M 242 160 H 360', 'M 360 160 H 478', 'M 360 160 V 238']);
		expect(result.svg).not.toContain('schematic-junction');
	});

	test('a junction with every side taken still joins, at its net\'s copper', () => {
		/* Five wires and four sides: the fifth taps RB's wire rather than failing,
		   which made a shipped buck-converter lab unroutable. */
		const result = compileSchematic(
			`resistor:RA "a" at (160, 220) #amber
resistor:RB "b" at (520, 220) #amber
resistor:RC "c" at (340, 80) #amber [orientation=down]
resistor:RD "d" at (340, 380) #amber [orientation=down]
resistor:RE "e" at (520, 350) #amber
junction:J "J" at (340, 220) #amber
RA.out -> J.node #amber [ortho]
J.node -> RB.in #amber [ortho]
RC.out -> J.node #amber [ortho]
J.node -> RD.in #amber [ortho]
J.node -> RE.in #amber [ortho]`,
			{ bounds: { width: 700, height: 480 }, title: 'five', mode: 'full' }
		);
		expect(traces(result.svg)).toEqual(['M 202 220 H 340', 'M 340 220 H 478', 'M 340 122 V 220', 'M 340 220 V 338', 'M 444 220 V 350 H 478']);
		expect(result.svg.match(/schematic-junction/g)).toHaveLength(1);
	});

	test('what is placed against a junction lands where it always did', () => {
		/* Placement measures from the junction's centred rows, not the text it
		   now draws beside the dot; measured from there, ADC overran the fence. */
		const result = compileSchematic(
			`source:BRIDGE "V_{sense}" at (80, 140) #blue [type=voltage-dc]
amplifier:A1 "INA, G = 100" right-of BRIDGE by 120 #cyan [type=instrumentation]
resistor:RF "2.2 k\\Omega" right-of A1 by 120 #amber
junction:NODE "f_c" right-of RF by 110 #cyan
capacitor:CF "4.7 nF" below NODE by 60 aligned-x with NODE #cyan [orientation=down]
ground:GND "AGND" below RF by 90 aligned-x with RF #slate
port:ADC "to ADC" right-of NODE by 150 #emerald
BRIDGE.positive -> A1.in #blue [ortho]
BRIDGE.negative -> GND.in #slate [ortho]
A1.out -> RF.in #cyan [line]
RF.out -> NODE.node #amber [line]
NODE.node -> CF.in #cyan [ortho]
CF.out -> GND.in #cyan [ortho]
NODE.node -> ADC.in #emerald [line marker-end=arrow]`,
			{ bounds: { width: 980, height: 420 }, title: 'front end' }
		);
		const at = (id: string) => result.document.components.find((component) => component.id === id)!;
		expect([at('ADC').x, at('ADC').y, at('CF').x, at('CF').y]).toEqual([910.68, 140, 693.34, 293]);
	});

	test('a junction sets its text beside the dot, clear of all four exits', () => {
		const source = 'junction:N1 "V_{x}" at (300, 200) #amber';
		const [component] = parseSchematic(source, fence).components;
		expect(componentTextAnchors(component!)).toMatchObject({ designatorY: -27, labelY: -10, textX: 10 });
		for (const mode of ['full', 'default'] as const) {
			const svg = compileSchematic(source, { ...fence, mode }).svg;
			expect(svg).toContain('<text class="schematic-designator" x="10" y="-27" text-anchor="start">N1</text>');
			expect(svg).toMatch(/<text class="schematic-label" x="10" y="-10" text-anchor="start">/);
		}
		/* The text counts against the fence on the side it now sits. */
		expect(() => parseSchematic('junction:N1 "V_{out}" at (980, 200) #amber', fence)).toThrow(
			'Line 1: N1 geometry exceeds the declared 1000x700 bounds: extends 14 past x=1000; move N1 to x <= 966.'
		);
		/* Other parts keep their centred rows. */
		expect(compileSchematic('resistor:R1 "r" at (300, 200) #amber', fence).svg).toContain('<text class="schematic-designator" x="0" y="-28">R1</text>');
	});

	test('another net never runs through a junction\'s dot', () => {
		/* The junction's clearance ring gives way to C0.source, whose exit sits
		   inside it; the dot itself still keeps the wire out. */
		const result = compileSchematic(
			`transistor:C0 "Q" at (220, 280) #cyan [type=nmos]
junction:C2 "V_{out}" at (280, 300) #blue
switch:C3 "S" at (460, 380) #blue [type=spdt]
C3.normally-closed -> C0.source #blue [ortho]`,
			{ bounds: { width: 800, height: 550 }, title: 'dot', mode: 'full' }
		);
		expect(traces(result.svg)).toEqual(['M 502 392 H 514 V 305 H 275 V 302 H 262']);
	});

	test('an amplifier with a feedback divider through junctions routes', () => {
		/* Unroutable before: every wire at FB had to leave it leftwards through
		   its own text. */
		const result = compileSchematic(
			`source:VIN "V_{in}" at (100, 230) #blue [type=voltage-ac orientation=up]
resistor:R1 "10 k\\Omega" at (240, 160) #amber
junction:N1 "V_{c}" at (360, 160) #amber
capacitor:C1 "1 nF" at (360, 260) #cyan [orientation=down]
amplifier:U1 "OPA" at (560, 173) #purple [type=opamp]
junction:FB "V_{fb}" at (460, 290) #purple
resistor:RF "100 k\\Omega" at (620, 290) #amber
resistor:RG "10 k\\Omega" at (460, 360) #amber [orientation=down]
junction:VOUT "V_{out}" at (740, 173) #emerald
ground:G "0 V" at (360, 460) #slate
VIN.positive -> R1.in #blue [ortho]
R1.out -> N1.node #amber [ortho]
N1.node -> U1.positive #amber [ortho]
N1.node -> C1.in #cyan [ortho]
U1.negative -> FB.node #purple [ortho]
FB.node -> RF.in #purple [ortho]
RF.out -> VOUT.node #emerald [ortho]
U1.out -> VOUT.node #emerald [ortho]
FB.node -> RG.in #purple [ortho]
RG.out -> G.in #slate [ortho]
C1.out -> G.in #slate [ortho]
VIN.negative -> G.in #slate [ortho]`,
			{ bounds: { width: 840, height: 540 }, title: 'filter', mode: 'full' }
		);
		expect(traces(result.svg).slice(2, 9)).toEqual(['M 360 160 H 512', 'M 360 160 V 218', 'M 512 186 H 460 V 290', 'M 460 290 H 578', 'M 662 290 H 740 V 173', 'M 608 173 H 740', 'M 460 290 V 318']);
	});

	test('a connection to a junction that copper already runs through follows that copper', () => {
		/* Found by the layout fuzzer. C0 to C2 passes straight through C1's dot,
		   so C1 is on the tree before any wire is written to it; the repeated
		   C1-to-C0 connection was grown toward that point anyway and drew a
		   4-unit detour loop beside the dot. Joined ends add no ink. */
		const result = compileSchematic(
			`port:C0 "x" at (220, 160) #blue [orientation=left]
junction:C1 "J" at (80, 280) #blue
not:C2 "N" at (80, 200) #amber [orientation=down]
switch:C3 "S" at (460, 100) #blue [type=spdt orientation=down]
C1.node -> C3.normally-closed #blue [ortho]
C0.out -> C2.out1 #blue [ortho]
C1.node -> C0.out #blue [ortho]
C1.node -> C0.out #blue [ortho]`,
			{ bounds: { width: 600, height: 400 }, title: 'junction on copper', mode: 'full' }
		);
		const paths = traces(result.svg);
		/* C0 to C2 runs through the dot; both repeats retrace exactly that copper. */
		expect(paths[1]).toBe('M 178 160 H 116 V 280 H 80 V 248');
		expect(paths[2]).toBe('M 80 280 H 116 V 160 H 178');
		expect(paths[3]).toBe(paths[2]);
	});

	test('a repeated connection between junction ends retraces copper rather than crashing', () => {
		/* Found by the 1.1 layout search over 3,000 dense seeds: the repeated
		   C0-C1 connections end at junction C0, whose dot lies partway along the
		   net's copper rather than at the end of a piece, so the path finder had
		   no node for it and threw a TypeError — a valid document breaking the
		   promise that only SchematicSyntaxError escapes. */
		const result = compileSchematic(
			`junction:C0 "R" at (360, 120) #slate
testpoint:C1 "T" at (80, 500) #cyan [label-pos=top]
source:C2 "V" at (220, 540) #slate [type=voltage-dc orientation=up]
junction:C4 "x" at (220, 400) #cyan
C1.node -> C0.node #blue [ortho]
C4.node -> C2.positive #blue [ortho]
C2.negative -> C0.node #blue [ortho]
C0.node -> C1.node #blue [ortho]
C0.node -> C2.positive #blue [ortho]`,
			{ bounds: { width: 600, height: 650 }, title: 'junction loop', mode: 'full' }
		);
		const paths = traces(result.svg);
		/* The repeat is drawn along the first connection's copper, in reverse. */
		expect(paths).toContain('M 80 500 H 174 V 120 H 360');
		expect(paths).toContain('M 360 120 H 174 V 500 H 80');
	});

	test('keeps orthogonal routes within a tight crossing budget without dropping perpendicular states', () => {
		/* Dropping perpendicular states at equal cost + bend alters tie-breaking
		   and forces extra crossings on later wires; the baseline layout completes
		   within 3 crossings along these exact traces. */
		const source = `resistor:A0 "a" at (800,80) #blue [orientation=left]
resistor:A1 "a" at (320,680) #blue
junction:A3 "a" at (560,80) #blue
junction:A4 "a" at (680,440) #blue
junction:A5 "a" at (920,200) #blue
resistor:A8 "a" at (560,320) #blue [orientation=up]
resistor:A9 "a" at (800,440) #blue [orientation=left]
resistor:A10 "a" at (680,320) #blue
resistor:A11 "a" at (80,80) #blue
A0.out -> A1.in #blue [ortho]
A4.out -> A5.in #blue [ortho]
A8.out -> A9.in #blue [ortho]
A10.out -> A11.in #blue [ortho]`;
		const options = {
			title: 'x',
			labels: 'none' as const,
			bounds: { width: 1000, height: 800 },
			limits: { wireCrossings: 3 }
		};
		expect(compileSchematic(source, options).document.connections).toHaveLength(4);
		const full = compileSchematic(source, { ...options, mode: 'full' });
		expect(traces(full.svg)).toEqual([
			'M 758 80 H 577 V 97 H 266 V 105 A 5 5 0 0 0 266 115 V 680 H 278',
			'M 680 440 V 350 H 920 V 200',
			'M 560 278 V 266 H 854 V 345 A 5 5 0 0 0 854 355 V 440 H 842',
			'M 722 320 H 734 V 271 A 5 5 0 0 1 734 261 V 110 H 26 V 80 H 38'
		]);
	});

	test('reports the first overlap in geometry order even when bucket traversal finds it last', () => {
		/* Seven unrelated bodies keep the query above the full-scan threshold.
		   N1 spans the y=128 boundary and encounters R1 in the upper cell first.
		   R2 has the smaller minX, so geometry order must report R2. */
		const padding = Array.from({ length: 7 }, (_, i) => `junction:J${i} "j" at (32,${32 + 32 * i}) #blue`).join('\n');
		const source = `${padding}
resistor:R2 "b" at (190,150) #blue
resistor:R1 "a" at (200,110) #blue
note:N1 "c" at (220,130) #blue [width=40 height=60]`;
		expect(() =>
			compileSchematic(source, {
				title: 'stack overlap',
				labels: 'none',
				bounds: { width: 400, height: 400 }
			})
		).toThrow(/^Line 10: N1 overlaps R2 /);
	});

	test('detours a facing wire around intervening crossings instead of overlapping a shared-destination trace', () => {
		/* Independently colored wires share B.in while A.out faces B.in across
		   one or two intervening crossings. The facing shortcut must defer to
		   search so the amber wire detours along x=348 rather than running down
		   x=340 on top of the rose wire and its bridge(s). */
		const allTraces = (svg: string) => [...svg.matchAll(/<path[^>]*schematic-trace[^>]* d="([^"]*)"/g)].map((m) => m[1]!);
		const oneCrossing = `resistor:A at (340,80) #amber [orientation=down]
resistor:B at (340,380) #blue [orientation=down]
resistor:C at (220,80) #rose [orientation=down]
resistor:X1 at (140,220) #cyan
resistor:X2 at (540,220) #cyan
X1.out -> X2.in #cyan [ortho]
C.out -> B.in #rose [ortho]
A.out -> B.in #amber [ortho marker-end=arrow]`;
		const oneSvg = compileSchematic(oneCrossing, { title: 'one crossing', mode: 'full' }).svg;
		expect(allTraces(oneSvg)).toEqual([
			'M 182 220 H 498',
			'M 220 122 V 144 H 340 V 215 A 5 5 0 0 0 340 225 V 338',
			'M 340 122 V 134 H 348 V 215 A 5 5 0 0 0 348 225 V 312 H 340 V 338'
		]);

		const twoCrossings = `resistor:A at (340,80) #amber [orientation=down]
resistor:B at (340,440) #blue [orientation=down]
resistor:C at (220,80) #rose [orientation=down]
resistor:X1 at (140,220) #cyan
resistor:X2 at (540,220) #cyan
resistor:Y1 at (140,280) #emerald
resistor:Y2 at (540,280) #emerald
X1.out -> X2.in #cyan [ortho]
Y1.out -> Y2.in #emerald [ortho]
C.out -> B.in #rose [ortho]
A.out -> B.in #amber [ortho marker-end=arrow]`;
		const twoSvg = compileSchematic(twoCrossings, { title: 'two crossings', mode: 'full' }).svg;
		expect(allTraces(twoSvg)).toEqual([
			'M 182 220 H 498',
			'M 182 280 H 498',
			'M 220 122 V 144 H 340 V 215 A 5 5 0 0 0 340 225 V 275 A 5 5 0 0 0 340 285 V 398',
			'M 340 122 V 134 H 348 V 215 A 5 5 0 0 0 348 225 V 275 A 5 5 0 0 0 348 285 V 372 H 340 V 398'
		]);
	});

	test('preserves the minimum span on single-wire unfitted delay and barrier quantum symbols', () => {
		const delaySingle = compileSchematic('delay:A at (150,150) #amber [wires=1]', { title: 'single delay' }).svg;
		expect(delaySingle).toContain('x="-12" y="-15" width="24" height="30" rx="2"');

		const barrierSingle = compileSchematic('barrier:A at (150,150) #amber [wires=1]', { title: 'single barrier' }).svg;
		expect(barrierSingle).toContain('stroke-dasharray="4 3" d="M 0 -16 V 16"');

		const delayDouble = compileSchematic('delay:A at (150,150) #amber [wires=2]', { title: 'double delay' }).svg;
		expect(delayDouble).toContain('x="-12" y="-16" width="24" height="32" rx="2"');

		const barrierDouble = compileSchematic('barrier:A at (150,150) #amber [wires=2]', { title: 'double barrier' }).svg;
		expect(barrierDouble).toContain('stroke-dasharray="4 3" d="M 0 -17 V 17"');

		const fittedDelay = compileSchematic(
			`prepare:Q0 at (60,100) #blue
prepare:Q1 at (60,220) #blue
delay:D at (220,160) #amber [wires=2 fit=wires]
Q0.out -> D.in1 #blue [ortho]
Q1.out -> D.in2 #blue [ortho]`,
			{ title: 'fitted delay' }
		).svg;
		expect(fittedDelay).toContain('x="-12" y="-67" width="24" height="134" rx="2"');

		const fittedBarrier = compileSchematic(
			`prepare:Q0 at (60,100) #blue
prepare:Q1 at (60,220) #blue
barrier:B at (220,160) #amber [wires=2 fit=wires]
Q0.out -> B.in1 #blue [ortho]
Q1.out -> B.in2 #blue [ortho]`,
			{ title: 'fitted barrier' }
		).svg;
		expect(fittedBarrier).toContain('stroke-dasharray="4 3" d="M 0 -68 V 68"');
	});

	test('keeps default ieee standard and both label mode even if exported enum arrays are reordered', () => {
		const source = 'resistor:R1 "1 k" at (100,100) #amber';
		const baseline = compileSchematic(source, { title: 'defaults' }).svg;
		const origStandards = [...SCHEMATIC_STANDARDS];
		const origLabelModes = [...SCHEMATIC_LABEL_MODES];
		const standards = SCHEMATIC_STANDARDS as unknown as string[];
		const labelModes = SCHEMATIC_LABEL_MODES as unknown as string[];
		try {
			standards.sort();
			labelModes.reverse();
			expect(compileSchematic(source, { title: 'defaults' }).svg).toBe(baseline);
		} finally {
			standards.splice(0, standards.length, ...origStandards);
			labelModes.splice(0, labelModes.length, ...origLabelModes);
		}
	});
});
