import { expect, test } from 'vitest';
import { compileSchematic, diagnoseSchematic, parseSchematic, renderSchematic, schematicSourceMap, validateSchematicGeometry } from '../src/index.js';
import { parseSchematicSvg } from '../src/decompile.js';
import { describeSchematic } from '../src/describe.js';
import { auditSchematic, checkLabelOverlaps } from '../src/diagnostics.js';
import { formatSchematicDocument, patchSchematicSource } from '../src/format.js';
import { overlaps, segmentEntersRect } from '../src/geom.js';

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
		for (const [side, x, y] of [['bottom',100,100], ['top',100,43], ['left',35,72], ['right',165,72]] as const) {
			const turned = x === 100 ? '' : ' [orientation=down]';
			const src = part.replace('100,100', `${x},${y}`) + turned + `\nvoltage "V" across R1.in -> R1.out [side=${side}]`;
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
	const parts = Array.from({ length: 9 }, (_, i) => `resistor:R${i} at (${100 + i * 140},100) #blue`).join('\n');
	const refs = [1, 2, 3, 4, 5, 6, 7, 8].map(i => `voltage across R0.out -> R${i}.in [side=top]`).join('\n');
	expect(() => parseSchematic(parts + '\n' + refs, options)).toThrow('Line 17: Annotation overlaps line 15. Change side or position.');
	expect(() => parseSchematic(parts + '\nR0.out -> R1.in #blue'.repeat(3) + '\ncurrent along R0.out -> R1.in', options)).toThrow(/3 connections/);
});

test('annotation overlap diagnostics preserve v1.11.0 bucket conflict selection across offsets', () => {
	const cellStraddling = (dx: number) =>
		[
			`junction:R1 at (${160 + dx},114) #blue [labels=none]`,
			`junction:R2 at (${210 + dx},114) #blue [labels=none]`,
			`junction:L0 at (${60 + dx},204) #blue [labels=none]`,
			`junction:L1 at (${78 + dx},204) #blue [labels=none]`,
			`junction:L2 at (${90 + dx},204) #blue [labels=none]`,
			`junction:L3 at (${102 + dx},204) #blue [labels=none]`,
			`junction:L4 at (${114 + dx},204) #blue [labels=none]`,
			`junction:L5 at (${126 + dx},204) #blue [labels=none]`,
			`junction:L6 at (${138 + dx},204) #blue [labels=none]`,
			`junction:L7 at (${150 + dx},204) #blue [labels=none]`,
			`junction:L8 at (${220 + dx},204) #blue [labels=none]`,
			'voltage across R1.node -> R2.node [side=top]',
			'voltage across L0.node -> L1.node [side=top]',
			'voltage across L0.node -> L2.node [side=top]',
			'voltage across L0.node -> L3.node [side=top]',
			'voltage across L0.node -> L4.node [side=top]',
			'voltage across L0.node -> L5.node [side=top]',
			'voltage across L0.node -> L6.node [side=top]',
			'voltage across L0.node -> L7.node [side=top]',
			'voltage across L0.node -> L8.node [side=top]'
		].join('\n');

	for (const [dx, expectedLine] of [
		[0, 12],
		[64, 12],
		[128, 12],
		[200, 19]
	] as const) {
		const src = cellStraddling(dx);
		expect(() => parseSchematic(src, options)).toThrow(
			`Line 20: Annotation overlaps line ${expectedLine}. Change side or position.`
		);
		expect(diagnoseSchematic(src, options)).toEqual([
			expect.objectContaining({
				code: 'geometry',
				line: 20,
				message: `Annotation overlaps line ${expectedLine}. Change side or position.`
			})
		]);
	}
});

const marksOf = (source: string) => validateSchematicGeometry(parseSchematic(source, options), options).marks!;
const collisions = (source: string) => checkLabelOverlaps(parseSchematic(source, options)).filter((o) => o.subject.role === 'annotation');
const bridge = [
	'junction:A at (100,300) #cyan',
	'junction:B at (500,100) #cyan',
	'junction:C at (500,500) #cyan',
	'resistor:R1 "1 k" at (300,200) #amber',
	'resistor:R2 "1 k" at (300,400) #amber',
	'A.node -> R1.in #blue [ortho]',
	'R1.out -> B.node #blue [ortho]',
	'A.node -> R2.in #blue [ortho]',
	'R2.out -> C.node #blue [ortho]'
].join('\n');

test('a reference stays with its own part and clears every other part, label and wire', () => {
	const source = bridge + '\nvoltage "V_{AB}" across A.node -> B.node\nvoltage "V_1" across R1.in -> R1.out\ncurrent "I_1" along A.node -> R1.in';
	expect(collisions(source)).toEqual([]);
	const v1 = marksOf(source)[1]!;
	expect(v1.p0.y).toBe(252_000);
	// The empty corner of a diagonal arrow is not occupied.
	expect(v1).toEqual(marksOf(bridge + '\nvoltage "V_1" across R1.in -> R1.out')[0]);
	for (const drop of [
		'source:V1 "9 V" at (120,100) #blue [type=voltage-dc]\nresistor:R1 "1 k" at (320,100) #amber\nV1.positive -> R1.in #blue\nvoltage "V_T" across V1.negative -> R1.out',
		'resistor:R1 "1 k" at (200,100) #amber\nresistor:R2 "2 k" at (200,176) #blue\nvoltage "V_1" across R1.in -> R1.out\nvoltage "V_2" across R2.in -> R2.out',
		'resistor:R1 "a" at (100,100) #amber\nresistor:R2 "b" at (400,100) #amber\nR1.out -> R2.in #blue [label="net"]\ncurrent "I" along R1.out -> R2.in',
		'package:P "P" at (300,200) #slate [width=500 height=300]\ncomponent:C "C" at (300,200) #blue\nvoltage "V" across C.left -> C.right'
	]) expect(collisions(drop), drop).toEqual([]);
});

test('a boxed-in reference keeps to its own part and the audit names what it hits', () => {
	const stack = [100, 176, 252].map((y, i) => `resistor:R${i} "1 k" at (200,${y}) #amber`).join('\n') + '\nvoltage "V" across R1.in -> R1.out';
	const mark = marksOf(stack)[0]!;
	expect(mark.p0.y).toBeGreaterThan(100_000);
	expect(mark.p0.y).toBeLessThan(252_000);
	const audit = auditSchematic(stack, options);
	const found = audit.labelOverlaps.filter((o) => o.subject.role === 'annotation');
	expect(found).toEqual(collisions(stack));
	expect(found[0]).toMatchObject({ kind: 'label-label', subject: { owner: 'R1.in->R1.out', line: 4 }, target: { owner: 'R2', role: 'designator', line: 3 } });
	expect(found.some((o) => o.kind === 'label-component' && o.target.owner === 'R2')).toBe(true);
	expect(new Set(found.map((o) => o.target.role + o.target.owner)).size).toBe(found.length);
	// A document assembled by a host carries no cached geometry.
	expect(checkLabelOverlaps(structuredClone(parseSchematic(stack, options))).filter((o) => o.subject.role === 'annotation')).toEqual(found);
	const crossed = 'resistor:R1 at (300,200) #amber\njunction:L at (200,150) #blue [labels=none]\njunction:M at (400,150) #blue [labels=none]\nL.node -> M.node #blue [line]\nvoltage across R1.in -> R1.out [side=top]';
	expect(collisions(crossed).map((o) => o.kind)).toContain('label-wire');
	// A long diagonal crosses one symbol in many places and is reported once.
	const across = 'junction:A at (60,60) #blue [labels=none]\njunction:B at (540,540) #blue [labels=none]\nclass:C "C" at (300,300) #slate [width=400]\nvoltage across A.node -> B.node';
	expect(collisions(across).map((o) => [o.kind, o.target.owner])).toEqual([['label-component', 'C']]);
});

test('an automatic side turns away from a fixed edge', () => {
	const bounds = { width: 200, height: 145 };
	const { marks } = validateSchematicGeometry(parseSchematic(part + '\nvoltage "V" across R1.in -> R1.out', { ...options, bounds }), { ...options, bounds });
	expect(marks![0]!.side).toBe('top');
});

test('a label never touches its own arrow or signs', () => {
	const wide = 'V_{R1,max} = 12.5 V';
	const pairs = [[400, 100], [400, 300], [300, 400], [100, 400]].flatMap(([x, y]) => ['', ' [side=top]', ' [side=left]', ' [style=signs]'].map((o) =>
		[`junction:A at (100,100) #cyan\njunction:B at (${x},${y}) #cyan`, 'A.node -> B.node', o] as const));
	const cases = [...pairs, [part, 'R1.in -> R1.out', ' [style=signs]'], [part + ' [orientation=down]', 'R1.in -> R1.out', ' [style=signs side=left]']] as const;
	for (const [parts, pair, tail] of cases) {
		const source = `${parts}\nvoltage "${wide}" across ${pair}${tail}`;
		let mark;
		try {
			[mark] = marksOf(source);
		} catch (error) {
			expect((error as Error).message).toMatch(/runs along this annotation/);
			continue;
		}
		const { boxes, p0, p1 } = mark!;
		const text = boxes[boxes.length - 1]!;
		if (tail.includes('signs')) for (const sign of boxes.slice(0, 2)) expect(overlaps(sign, text), source).toBe(false);
		else expect(segmentEntersRect(p0, p1, text), source).toBe(false);
	}
	// A short label still sits between the signs.
	const [short] = marksOf(part + '\nvoltage "V" across R1.in -> R1.out [style=signs]');
	expect(short!.labelPt.y - short!.p0.y).toBe(4_000);
});

test('a side along the reference is refused with the sides that work', () => {
	expect(() => parseSchematic(part + '\nvoltage "V" across R1.in -> R1.out [side=left]', options)).toThrow('Line 2: side=left runs along this annotation. Use top or bottom.');
	expect(() => parseSchematic(part + ' [orientation=down]\ncurrent "I" along R1.in -> R1.out [side=top]', options)).toThrow(/side=top runs along this annotation\. Use left or right/);
});

test('a labelled diagonal keeps the 1.9.0 midpoint to the last thousandth', () => {
	const source = 'resistor:R1 "a" at (259.034,372.388) #amber\nresistor:R2 "b" at (783.619,247.937) #blue\nR1.out -> R2.in #rose [line label="n"]';
	expect(compileSchematic(source, options).svg).toContain('x="521.327" y="303.162"');
});

test('removing a wire also removes currents that name it through an alias or an exposed terminal', () => {
	const wired = part + '\nresistor:R2 at (300,100) #blue\nR1.out -> R2.in #amber';
	const remove = (source: string, from: string, to: string) => patchSchematicSource(source, [{ op: 'remove-connection', from, to }]);
	expect(remove(wired + '\ncurrent along R1.right -> R2.left\ncurrent along R1.in -> R1.out', 'R1.out', 'R2.in')).toBe(
		part + '\nresistor:R2 at (300,100) #blue\ncurrent along R1.in -> R1.out'
	);
	const block = 'subcircuit arm {\n resistor:R at (0,0) #amber\n expose b = R.out\n}\narm:A at (100,100)\nresistor:R2 at (300,100) #blue';
	expect(remove(block + '\nA.b -> R2.in #amber\ncurrent along A.b -> R2.left', 'A.b', 'R2.in')).toBe(block);
	// While the source does not compile, endpoints are compared as written.
	const broken = wired + '\nresistor:R3 at (300,100) #blue\ncurrent along R2.in -> R1.out';
	expect(remove(broken, 'R1.out', 'R2.in')).not.toContain('current');
});

test('a current along a zero-length direct wire is rejected and unlabelled aria-labels carry single spaces', () => {
	const touching = 'resistor:R1 "a" at (100,100) #amber\nresistor:R2 "b" at (184,100) #blue';
	for (const curve of ['line', 'bezier']) {
		const source = `${touching}\nR1.out -> R2.in #amber [${curve}]\ncurrent "I" along R1.out -> R2.in`;
		expect(() => compileSchematic(source, options), curve).toThrow(
			expect.objectContaining({ code: 'geometry', line: 4, message: 'Line 4: Annotation terminals coincide. Move the parts apart.' })
		);
	}
	const { svg } = compileSchematic(
		part + '\nvoltage across R1.in -> R1.out [style=signs]\ncurrent along R1.in -> R1.out [pos=before]',
		{ ...options, mode: 'full' }
	);
	expect(svg).toContain('aria-label="voltage positive at R1.in, negative at R1.out"');
	expect(svg).toContain('aria-label="current from R1.in to R1.out"');
});

/* The baseline of a label from the stroke. An arrowhead is 4 units high on each side. */
test.each([
	// Scripts that point away from the stroke, and labels without scripts, stay where they were.
	['I', 'top', -7], ['I', 'bottom', 15], ['I^2', 'top', -7], ['I_1', 'bottom', 15],
	// The others move out, further when a script has a script of its own.
	['I_1', 'top', -11.9], ['I_{a_b}', 'top', -15.33], ['I^2', 'bottom', 18.85], ['x^{a^b}', 'bottom', 21.545], ['I_1^2', 'top', -11.9]
] as const)('the scripts of "%s" clear the arrow on the %s side', (label, side, baseline) => {
	const source = 'resistor:R1 at (100,200) #amber\nresistor:R2 at (400,200) #amber\nR1.out -> R2.in #slate [line]\n';
	for (const mark of ['current "L" along', 'voltage "L" across']) {
		const text = `${source}${mark.replace('L', label)} R1.out -> R2.in [side=${side}]`;
		const [g] = validateSchematicGeometry(parseSchematic(text, options), options).marks!;
		expect(g!.labelPt.y - g!.p0.y).toBe(baseline * 1000);
	}
	// Beside a vertical stroke the text does not reach the arrow.
	const turned = 'resistor:R1 at (200,100) #amber [orientation=down]\nresistor:R2 at (200,400) #amber [orientation=down]\nR1.out -> R2.in #slate [line]\n';
	const [g] = validateSchematicGeometry(parseSchematic(`${turned}current "${label}" along R1.out -> R2.in [side=right]`, options), options).marks!;
	expect(g!.labelPt.x - g!.p0.x).toBe(8_000);
	expect(g!.labelPt.y - (g!.p0.y + g!.p1.y) / 2).toBe(4_000);
});

test.each([
	['I_1', 'top', 181], ['I_{a_b}', 'top', 178], ['I^2', 'bottom', 219], ['x^{a^b}', 'bottom', 222]
] as const)('a wire between the text of "%s" and its arrow on the %s side is noticed', (label, side, y) => {
	const source = `resistor:R1 at (100,200) #amber\nresistor:R2 at (600,200) #amber\njunction:J1 at (250,${y}) #slate\njunction:J2 at (450,${y}) #slate\n`
		+ `R1.out -> R2.in #slate [line]\nJ1.node -> J2.node #slate [line]\ncurrent "${label}" along R1.out -> R2.in`;
	expect(collisions(`${source} [side=${side}]`).map((o) => [o.kind, o.target.owner])).toEqual([['label-wire', 'J1.node->J2.node']]);
	// An automatic side takes the free one.
	expect(marksOf(source)[0]!.side).toBe(side === 'top' ? 'bottom' : 'top');
	expect(collisions(source)).toEqual([]);
});
