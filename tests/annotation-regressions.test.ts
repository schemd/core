import { expect, test } from 'vitest';
import { compileSchematic, parseSchematic, renderSchematic, schematicSourceMap, validateSchematicGeometry } from '../src/index.js';
import { parseSchematicSvg } from '../src/decompile.js';
import { describeSchematic } from '../src/describe.js';
import { formatSchematicDocument, patchSchematicSource } from '../src/format.js';

const options = { title: 'T' };
const part = 'resistor:R1 "a" at (100,100) #amber';

test.each(['line', 'bezier'])('a marker query cannot hide an unrelated pin on a %s route', (curve) => {
	const parts = part + '\nresistor:R2 "b" at (500,100) #amber\nresistor:R3 "c" at (300,142) #amber [orientation=down]';
	expect(() => parseSchematic(`${parts}\nR1.out -> R2.in #amber [${curve} marker-end=arrow]`, options)).toThrow(/passes through R3.in/);
});

// Goldens from f30ea8e, with generated IDs and all formatting intact.
test.each([
	['default', '1540c6d3915afabb8b32703b2d2fce6f090c602bc02f0d679ef04348e26f2790'],
	['embedded-css', '5d06062df851955d5b5a659fadbc6f5523fc69d0ae4906985104a5d9cbd40d71'],
	['full', 'd47e653b2e676117f64d3349d88c84eab3801e88987636c815e98a4faa17e98b']
] as const)('matches the unannotated 1.9.0 %s SVG byte for byte', async (mode, digest) => {
	const { svg } = compileSchematic('qgate:A "R_y" at (100,100) #purple [parameter="x" orientation=down]', { ...options, mode });
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(svg));
	expect(Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')).toBe(digest);
});

test('position, optional text, polarity and source identity survive both writers', () => {
	const source = part + '\ncurrent "I" along R1.in -> R1.out [pos=before]\ncurrent along R1.in -> R1.out [pos=mid]\nvoltage across R1.out -> R1.in [style=signs]';
	const { document, sourceMap, svg } = compileSchematic(source, { ...options, mode: 'full' });
	expect(sourceMap).toEqual(schematicSourceMap(document));
	expect(sourceMap.annotations?.[1]).toEqual({ index: 1, line: 3, quantity: 'current', from: 'R1.in', to: 'R1.out' });
	expect(svg).toContain('data-annotation-index="1"');
	expect(svg.match(/schematic-annotation-label/g)).toHaveLength(1);
	expect(describeSchematic(document).text).toContain('Voltage is positive at R1.out and negative at R1.in.');
	for (const text of [formatSchematicDocument(document), parseSchematicSvg(svg).source]) {
		expect(text).toContain('current along R1.in -> R1.out');
		expect(parseSchematic(text, options).annotations?.map(a => a.pos)).toEqual(['before', 'mid', undefined]);
	}
	const sub = 'subcircuit arm {\n resistor:R at (0,0) #amber\n voltage across R.in -> R.out\n}\narm:A at (200,160)';
	expect(compileSchematic(sub, { ...options, render: false }).sourceMap.annotations?.[0]).toMatchObject({ line: 3, from: 'A_R.in' });
});

test('surgical removal respects scopes, current direction and independent voltages', () => {
	const block = 'subcircuit arm {\n resistor:R1 at (0,0) #amber\n voltage across R1.in -> R1.out\n}\narm:A at (450,160)';
	const source = block + '\n' + part + '\nvoltage across R1.in -> R1.out';
	expect(patchSchematicSource(source, [{op: 'remove-component', id: 'R1'}])).toBe(block);
	const connected = source + '\nresistor:R2 at (300,100) #blue\nR1.out -> R2.in #amber [line]\nvoltage across R1.out -> R2.in';
	for (const pair of ['R1.out -> R2.in', 'R2.in -> R1.out']) {
		const text = patchSchematicSource(connected + '\ncurrent along ' + pair, [{op: 'remove-connection', from: 'R1.out', to: 'R2.in'}]);
		expect(text).not.toContain('current along');
		expect(parseSchematic(text, options).annotations).toHaveLength(3);
	}
});

test('zero spans and clipped references fail even in validation-only mode', () => {
	const bounds = { width: 200, height: 145 };
	for (const render of [false, true]) {
		for (const style of ['arrow', 'signs']) {
			const src = part + '\nresistor:R2 at (184,100) #blue\nvoltage across R1.out -> R2.in [style=' + style + ']';
			expect(() => compileSchematic(src, { ...options, render })).toThrow(/Line 3: Annotation terminals coincide/);
		}
		for (const [side, x, y] of [['bottom',100,100], ['top',100,43], ['left',51,80], ['right',149,80]] as const) {
			const src = part.replace('100,100', `${x},${y}`) + `\nvoltage "V" across R1.in -> R1.out [side=${side}]`;
			expect(() => compileSchematic(src, { ...options, bounds, render })).toThrow(/Line 2: Annotation exceeds/);
		}
	}
	const document = parseSchematic(part + '\nvoltage across R1.in -> R1.out [side=top]', options);
	expect(renderSchematic(document, { ...options, bounds })).toContain('<svg');
});

test('physical slots are independent of spelling and endpoint order', () => {
	const src = part + '\ncurrent "I" along R1.in -> R1.out [pos=before]';
	expect(() => parseSchematic(src + '\ncurrent "J" along R1.out -> R1.in [pos=after]', options)).toThrow(/duplicates line 2/);
	for (const other of ['current "J" along R1.out -> R1.in [side=bottom]', 'voltage "V" across R1.in -> R1.out']) {
		const doc = parseSchematic(part + '\ncurrent "I" along R1.in -> R1.out\n' + other, options);
		const [a, b] = validateSchematicGeometry(doc, options).marks!;
		expect(a!.rect.maxY < b!.rect.minY || b!.rect.maxY < a!.rect.minY).toBe(true);
	}
});

test('a current follows the actual cubic, including reversed references', () => {
	const source = part + '\nresistor:R2 at (500,400) #blue\nR1.out -> R2.in #blue [bezier]';
	const sample = (pair: string, pos: string) => {
		const doc = parseSchematic(`${source}\ncurrent along ${pair} [pos=${pos}]`, options);
		return validateSchematicGeometry(doc, options).marks![0]!;
	};
	const f = sample('R1.out -> R2.in', 'before');
	const r = sample('R2.in -> R1.out', 'after');
	expect(f.p0).toEqual(r.p1);
	expect(f.p1).toEqual(r.p0);
	// Cubic M142,100 C300,100 300,400 458,400 crosses its midpoint at (300,250).
	const mid = sample('R1.out -> R2.in', 'mid');
	expect((mid.p0.y + mid.p1.y) / 2000).toBeCloseTo(250, 1);
	expect(f.p1.x).toBeLessThan(280_000);
	expect(f.p1.y).toBeGreaterThan(f.p0.y);
});

test('bounded placement reports exhausted sides and duplicate branch counts', () => {
	const parts = Array.from({ length: 6 }, (_, i) => `resistor:R${i} at (${100 + i * 140},100) #blue`).join('\n');
	const refs = [1, 2, 3, 4, 5].map(i => `voltage across R0.out -> R${i}.in [side=top]`).join('\n');
	expect(() => parseSchematic(parts + '\n' + refs, options)).toThrow(/Line 11: Annotation overlaps line 10/);
	expect(() => parseSchematic(parts + '\nR0.out -> R1.in #blue'.repeat(3) + '\ncurrent along R0.out -> R1.in', options)).toThrow(/3 connections/);
});
