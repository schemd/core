import { describe, expect, test } from 'vitest';

import { parseSchematicSvg } from '../src/decompile.js';
import { formatComponentDeclaration, formatSchematicDocument } from '../src/format.js';
import {
	AMPLIFIER_TYPES,
	buildNetlist,
	canonicalPortName,
	compileSchematic,
	enumerateComponentPorts,
	parseSchematic,
	TRANSISTOR_TYPES
} from '../src/index.js';
import { describeComponentPorts, SCHEMATIC_COMPONENT_SCHEMAS } from '../src/schema.js';
import { snapshotSchematic } from '../src/snapshot.js';

const TURNS = [['right', 1, 0], ['down', 0, 1], ['left', -1, 0], ['up', 0, -1]] as const;
/* The pins as drawn without an option: name, x, y and the way its wire leaves. Written out, so
   the table does not come from the code under test. */
const AMPLIFIER = [['positive', -48, -13, -1, 0], ['negative', -48, 13, -1, 0], ['out', 48, 0, 1, 0], ['v+', 0, -36, 0, -1], ['v-', 0, 36, 0, 1]] as const;
const transistor = (a: string, b: string, c: string) => [[a, -42, 0, -1, 0], [b, 42, -22, 1, 0], [c, 42, 22, 1, 0]] as const;
const PARTS = [
	...TRANSISTOR_TYPES.map((type) => ['transistor', type, type === 'npn' || type === 'pnp' ? transistor('base', 'collector', 'emitter') : transistor('gate', 'drain', 'source')] as const),
	...AMPLIFIER_TYPES.map((type) => ['amplifier', type, AMPLIFIER] as const)
];
const fence = { title: 'Mirror', mode: 'full' } as const;
const compile = (source: string) => compileSchematic(source, fence);
const nets = (source: string) => buildNetlist(parseSchematic(source, fence)).nets.map((net) => net.terminals.map((t) => `${t.componentId}.${t.port}`).sort().join(' ')).sort();
const pinsOf = (source: string) => Object.fromEntries(enumerateComponentPorts(parseSchematic(source, fence).components[0]!).map((p) => [p.id, p]));

/** Every point where a stroke of the symbol starts, turns or ends, in its own coordinates. */
function corners(art: string): string[] {
	const points: string[] = [];
	for (const [, d] of art.matchAll(/ d="([^"]+)"/g)) {
		let x = 0, y = 0;
		for (const [, command, rest] of d!.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
			const values = (rest!.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
			const relative = command === command!.toLowerCase();
			const step = /[hv]/i.test(command!) ? 1 : 2;
			for (let i = 0; i < values.length; i += step) {
				if (/h/i.test(command!)) x = relative ? x + values[i]! : values[i]!;
				else if (/v/i.test(command!)) y = relative ? y + values[i]! : values[i]!;
				else [x, y] = relative ? [x + values[i]!, y + values[i + 1]!] : [values[i]!, values[i + 1]!];
				points.push(`${x},${y}`);
			}
		}
	}
	return points;
}

/** Apply an SVG transform list the way a browser does: the last function acts first. */
function apply(transform: string, x: number, y: number): [number, number] {
	for (const [, name, args] of [...transform.matchAll(/(\w+)\(([^)]*)\)/g)].reverse()) {
		const [a, b] = args!.split(' ').map(Number) as [number, number];
		if (name === 'scale') [x, y] = [x * a, y * b];
		else if (name === 'rotate') for (let t = a; t > 0; t -= 90) [x, y] = [-y, x];
		else throw new Error(`Unexpected ${name}`);
	}
	return [x + 0, y + 0];
}

/** The artwork of the only component of a sheet, as its strokes land around its centre. */
function drawn(svg: string) {
	const transform = /<use [^>]*class="[^"]*schematic-component-vector"[^>]*?(?: transform="([^"]*)")? \/>/.exec(svg)![1] ?? '';
	const art = svg.split('<defs>')[1]!.split('</defs>')[0]!.split('-symbol-')[1]!.split('</g>')[0]!;
	return { transform, at: (x: number, y: number) => apply(transform, x, y), points: corners(art).map((p) => apply(transform, ...(p.split(',').map(Number) as [number, number])).join()) };
}

describe.each(PARTS)('a mirrored %s of type %s', (kind, type, pins) => {
	const part = (options: string) => `${kind}:X "10 k" at (200,200) #blue [type=${type}${options}]`;

	test.each(TURNS)('turns its reflected pins, normals, hotspots and artwork %s', (orientation, dx, dy) => {
		const turn = (x: number, y: number) => ({ x: dx * x - dy * y + 0, y: dy * x + dx * y + 0 });
		const expected = pins.map(([id, x, y, nx, ny]) => {
			const offset = turn(x, -y);
			return { id, point: { x: 200 + offset.x, y: 200 + offset.y }, normal: turn(nx, -ny) };
		});
		const { document, svg } = compile(part(` orientation=${orientation} mirror=true`));
		expect(enumerateComponentPorts(document.components[0]!)).toEqual(expected);

		const spots = [...svg.matchAll(/<circle [^>]*schematic-port-hotspot[^>]* cx="([^"]+)" cy="([^"]+)"[^>]* data-port-id="([^"]+)"/g)];
		expect(spots.map(([, x, y, id]) => ({ id, x: Number(x) + 200, y: Number(y) + 200 }))).toEqual(expected.map(({ id, point }) => ({ id, ...point })));

		const { points } = drawn(svg);
		for (const { id, point } of expected) expect(points, id).toContain(`${point.x - 200},${point.y - 200}`);
	});

	test('keeps its text where it was and upright', () => {
		const texts = (options: string) => compile(part(options)).svg.match(/<text [^>]*>.*?<\/text>/g)!;
		for (const [orientation] of TURNS) {
			const mirrored = texts(` orientation=${orientation} mirror=true`);
			expect(mirrored).toEqual(texts(` orientation=${orientation}`));
			expect(mirrored).toHaveLength(2);
			expect(mirrored.join()).not.toContain('transform');
		}
	});

	test('keeps its names, aliases and nets', () => {
		const names = kind === 'transistor' ? 'base gate b g collector drain c d emitter source e s' : 'positive negative out in v+ v-';
		const wired = (options: string) => [part(options).replace('(200,200)', '(400,400)'), ...pins.map(([, x, y, nx, ny], i) => {
			const side = options ? -1 : 1;
			const reach = 60 + 40 * i;
			return `testpoint:T${i} at (${400 + x + nx * reach},${400 + side * (y + ny * reach)}) #blue [labels=none]`;
		}), ...pins.map(([id], i) => `X.${id} -> T${i}.node #blue [line]`)].join('\n');
		const plain = parseSchematic(part(''), fence).components[0]!;
		const mirrored = parseSchematic(part(' mirror=true'), fence).components[0]!;
		for (const name of names.split(' ')) expect(canonicalPortName(mirrored, name), name).toBe(canonicalPortName(plain, name));
		expect(nets(wired(' mirror=true'))).toEqual(nets(wired('')));
		expect(nets(wired(''))).toEqual(pins.map(([id], i) => `T${i}.node X.${id}`).sort());
		expect(describeComponentPorts(kind, { type, mirror: 'true' })).toEqual(pins.map(([id]) => id));
	});

	test('mirror=false is the same as no option, and only mirror=true is written back', () => {
		for (const [orientation] of TURNS) {
			const turned = orientation === 'right' ? '' : ` orientation=${orientation}`;
			const plain = compile(part(turned));
			const explicit = compile(part(`${turned} mirror=false`));
			expect(explicit.document).toEqual(plain.document);
			expect(explicit.svg).toBe(plain.svg);
			expect(explicit.svg).not.toMatch(/mirror|scale\(/);
			expect(formatComponentDeclaration(explicit.document.components[0]!)).not.toContain('mirror');

			const mirrored = compile(part(`${turned} mirror=true`));
			expect(mirrored.svg).not.toBe(plain.svg);
			const written = formatSchematicDocument(mirrored.document);
			expect(written).toContain('mirror=true');
			expect(compile(written).svg).toBe(mirrored.svg);
			expect(formatSchematicDocument(compile(written).document)).toBe(written);
		}
		/* A document built by hand can say false as well. */
		const byHand = { ...parseSchematic(part(''), fence).components[0]!, mirror: false } as Parameters<typeof formatComponentDeclaration>[0];
		expect(formatComponentDeclaration(byHand)).toBe(formatComponentDeclaration(parseSchematic(part(''), fence).components[0]!));
	});
});

test('a mirrored PNP facing down has its emitter to the right of its collector and both leads down', () => {
	const { base, collector, emitter } = pinsOf('transistor:Q at (200,200) #blue [type=pnp orientation=down mirror=true]');
	expect(base).toEqual({ id: 'base', point: { x: 200, y: 158 }, normal: { x: 0, y: -1 } });
	expect(emitter).toEqual({ id: 'emitter', point: { x: 222, y: 242 }, normal: { x: 0, y: 1 } });
	expect(collector).toEqual({ id: 'collector', point: { x: 178, y: 242 }, normal: { x: 0, y: 1 } });
});

test('a mirrored amplifier moves both inputs, their signs and both supplies', () => {
	const pins = pinsOf('amplifier:A at (200,200) #blue [mirror=true]');
	expect(pins.negative!.point).toEqual({ x: 152, y: 187 });
	expect(pins.positive!.point).toEqual({ x: 152, y: 213 });
	expect(pins.out!.point).toEqual({ x: 248, y: 200 });
	expect(pins['v+']).toEqual({ id: 'v+', point: { x: 200, y: 236 }, normal: { x: 0, y: 1 } });
	expect(pins['v-']).toEqual({ id: 'v-', point: { x: 200, y: 164 }, normal: { x: 0, y: -1 } });
	/* The plus is a horizontal and a vertical bar, the minus a horizontal one. */
	const { at, points } = drawn(compile('amplifier:A at (200,200) #blue [mirror=true]').svg);
	expect(points).toEqual(expect.arrayContaining([at(-25, -17).join(), at(-21, -21).join(), at(-25, 13).join()]));
	expect(at(-21, -17)[1]).toBeGreaterThan(0);
	expect(at(-21, 13)[1]).toBeLessThan(0);
});

describe('a PNP fed from above', () => {
	const sheet = (options: string) => `power:VCC at (380,60) #rose [type=vcc orientation=up]
transistor:Q1 "BC557" at (300,180) #blue [type=pnp${options}]
resistor:RB "10 k" at (160,180) #amber
resistor:RC "1 k" at (380,300) #amber [orientation=down]
VCC.in -> Q1.emitter #rose [ortho]
RB.out -> Q1.base #blue [ortho]
Q1.collector -> RC.in #blue [ortho]`;

	test('the supply reaches the emitter and the load the collector without passing each other', () => {
		const { document, routing, svg } = compile(sheet(' mirror=true'));
		expect(routing).toMatchObject({ attempts: 0 });
		const wires = [...svg.matchAll(/schematic-trace[^>]* d="([^"]+)"/g)].map((m) => m[1]!);
		expect(wires).toEqual(['M 380 92 V 158 H 342', 'M 202 180 H 258', 'M 342 202 H 380 V 258']);
		expect(nets(sheet(' mirror=true'))).toEqual(nets(sheet('')));
		expect(document.components[1]).toMatchObject({ transistorType: 'pnp', mirror: true });
		/* Without it the same two wires have to cross. */
		expect(compile(sheet('')).svg).not.toContain('M 380 92 V 158 H 342');
	});

	test('a relation measures from the reflected pin', () => {
		const at = (options: string) => compile(`transistor:Q at (200,200) #blue [type=pnp${options}]
resistor:R right-of Q by 80 aligned-y with Q.emitter at in #amber
Q.emitter -> R.in #blue [ortho]`).document.components[1]!.y;
		expect(at('')).toBe(222);
		expect(at(' mirror=true')).toBe(178);
	});

	test('reads back from its own SVG with the same pins and wires', () => {
		const { document, svg } = compile(sheet(' orientation=right mirror=true'));
		const recovered = parseSchematicSvg(svg);
		expect(recovered.components[1]).toMatchObject({ id: 'Q1', orientation: 'right', mirror: true });
		expect(recovered.components[0]).not.toHaveProperty('mirror');
		expect(recovered.source).toContain('transistor:Q1 "BC557" at (300, 180) #blue [orientation=right mirror=true]');
		const again = compile(recovered.source).document;
		expect(enumerateComponentPorts(again.components[1]!)).toEqual(enumerateComponentPorts(document.components[1]!));
		expect(parseSchematicSvg(compile(sheet(' mirror=true')).svg).source).toContain('#blue [mirror=true]');
	});

	test('the geometry digest states the reflection, and only that', () => {
		const digest = (options: string) => snapshotSchematic(parseSchematic(sheet(options), fence), fence).split('\n').find((line) => line.startsWith('component Q1'))!;
		expect(digest(' mirror=true')).toBe(digest('').replace(' color=', ' mirror=true color='));
		expect(digest(' mirror=false')).toBe(digest(''));
	});
});

test('mirrored and plain parts of one sheet share their artwork', () => {
	const source = ['', ' mirror=true', ' enclosure=none', ' enclosure=none mirror=true'].map((o, i) => `transistor:Q${i} at (${100 + 140 * i},120) #blue [type=pmos${o}]`).join('\n');
	const { svg } = compile(source);
	expect(svg.match(/<g id="[^"]*-symbol-/g)).toHaveLength(2);
	expect([...svg.matchAll(/<use id="[^"]*-vector"[^>]* href="#[^"]*-symbol-([^"]+)"(?: transform="([^"]*)")? \/>/g)].map((m) => [m[1], m[2]])).toEqual([
		['transistor-pmos', undefined],
		['transistor-pmos', 'rotate(0) scale(1 -1)'],
		['transistor-pmos-none', undefined],
		['transistor-pmos-none', 'rotate(0) scale(1 -1)']
	]);
});

test('only transistors and amplifiers take the option, with its two values', () => {
	const offers = Object.values(SCHEMATIC_COMPONENT_SCHEMAS).filter((schema) => schema.options.some((option) => option.name === 'mirror'));
	expect(offers.map((schema) => schema.kind)).toEqual(['transistor', 'amplifier']);
	for (const schema of offers) {
		expect(schema.options.find((option) => option.name === 'mirror')).toEqual({ name: 'mirror', type: 'enum', values: ['false', 'true'], default: 'false' });
		for (const value of ['1', 'yes', 'TRUE']) {
			expect(() => compile(`${schema.kind}:X at (200,200) #blue [mirror=${value}]`)).toThrow('Line 1: Option mirror must be one of: false, true.');
			expect(() => describeComponentPorts(schema.kind, { mirror: value })).toThrow('Option mirror must be one of: false, true.');
		}
	}
	for (const part of ['and:X', 'transformer:X', 'diode:X', 'switch:X', 'junction:X', 'source:X', 'ic:X', 'class:X']) {
		expect(() => compile(`${part} at (200,200) #blue [${part === 'ic:X' ? 'left="a" ' : ''}mirror=true]`), part).toThrow('Option mirror is not supported.');
	}
});
