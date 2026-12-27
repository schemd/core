import { describe, expect, test } from 'vitest';

import {
	ANNOTATION_POSITIONS,
	ANNOTATION_QUANTITIES,
	ANNOTATION_SIDES,
	ANNOTATION_STYLES,
	MAX_SCHEMATIC_ANNOTATIONS,
	buildNetlist,
	compileSchematic,
	diagnoseSchematic,
	parseSchematic,
	resolvePortPoint,
	routeConnections,
	SchematicSyntaxError,
	type SchematicFence,
	type SchematicOrientation
} from '../src/index.js';
import { parseSchematicSvg } from '../src/decompile.js';
import { describeSchematic } from '../src/describe.js';
import { classifyDiagnostic, diagnoseSchematicStructured } from '../src/diagnostics.js';
import { formatAnnotationDeclaration, formatSchematicDocument, patchSchematicSource } from '../src/format.js';
import {
	buildSchemdEbnf,
	buildSchemdGbnf,
	buildSchemdJsonSchema,
	SCHEMATIC_ANNOTATION_SCHEMA,
	SCHEMATIC_LANGUAGE_DESCRIPTOR
} from '../src/grammar.js';
import { resolveAnnotationGeometry, validateSchematicGeometry } from '../src/layout.js';
import { SCHEMATIC_ANNOTATION_SCHEMA as SCHEMA_ENTRY_ANNOTATION } from '../src/schema.js';

const AUTO: SchematicFence = { bounds: 'auto', title: 'Annotations test' };

describe('directed voltage and current annotations (#38)', () => {
	test('parses voltage and current annotations with defaults, colors, options, and frozen AST', () => {
		const source = [
			'source:V1 "5 V" at (100, 160) #blue [type=voltage-dc]',
			'resistor:R1 "1 k\\Omega" at (300, 160) #amber',
			'resistor:R2 "2 k\\Omega" at (500, 160) #amber',
			'ground:G1 at (500, 320) #slate',
			'V1.positive -> R1.in #blue [ortho]',
			'R1.out -> R2.in #amber [ortho]',
			'R2.out -> G1.in #slate [ortho]',
			'voltage "V_R" across R1.in -> R1.out',
			'voltage "V_{out}" across R2.in -> G1.in #emerald [side=right style=signs]',
			'current "I_1" along R1.in -> R1.out #cyan [side=top pos=before]',
			'current "I_L" along V1.positive -> R1.in #ff6600 [pos=after]'
		].join('\n');

		const doc = parseSchematic(source, AUTO);
		expect(doc.annotations).toHaveLength(4);
		expect(Object.isFrozen(doc.annotations)).toBe(true);
		for (const anno of doc.annotations!) {
			expect(Object.isFrozen(anno)).toBe(true);
			expect(Object.isFrozen(anno.from)).toBe(true);
			expect(Object.isFrozen(anno.to)).toBe(true);
			expect(Object.isFrozen(anno.color)).toBe(true);
		}
		expect(doc.annotations![0]).toEqual({
			quantity: 'voltage',
			label: 'V_R',
			from: { componentId: 'R1', port: 'in' },
			to: { componentId: 'R1', port: 'out' },
			color: { kind: 'token', value: 'slate' },
			side: 'auto',
			style: 'arrow',
			line: 8
		});
		expect(doc.annotations![1]).toMatchObject({
			quantity: 'voltage',
			label: 'V_{out}',
			from: { componentId: 'R2', port: 'in' },
			to: { componentId: 'G1', port: 'in' },
			color: { kind: 'token', value: 'emerald' },
			side: 'right',
			style: 'signs',
			line: 9
		});
		expect(doc.annotations![2]).toMatchObject({
			quantity: 'current',
			label: 'I_1',
			side: 'top',
			pos: 'before',
			line: 10
		});
		expect(doc.annotations![3]).toMatchObject({
			quantity: 'current',
			label: 'I_L',
			color: { kind: 'css', value: '#ff6600' },
			side: 'auto',
			pos: 'after',
			line: 11
		});
		expect(ANNOTATION_QUANTITIES).toEqual(['voltage', 'current']);
		expect(ANNOTATION_SIDES).toEqual(['auto', 'top', 'bottom', 'left', 'right']);
		expect(ANNOTATION_STYLES).toEqual(['arrow', 'signs']);
		expect(ANNOTATION_POSITIONS).toEqual(['before', 'mid', 'after']);
		expect(MAX_SCHEMATIC_ANNOTATIONS).toBe(512);
	});

	test('keeps unannotated documents unchanged (omitted field, zero SVG diff across modes)', () => {
		const source = [
			'resistor:R1 "1 k" at (120, 120) #amber',
			'resistor:R2 "2 k" at (320, 120) #blue',
			'R1.out -> R2.in #amber [ortho]'
		].join('\n');
		const doc = parseSchematic(source, AUTO);
		expect('annotations' in doc).toBe(false);
		expect(doc.annotations).toBeUndefined();
		for (const mode of ['default', 'embedded-css', 'full'] as const) {
			const res = compileSchematic(source, { ...AUTO, mode, idPrefix: 'stable' });
			expect(res.svg).not.toContain('schematic-annotation');
			expect(res.svg).not.toContain('marker-arrow');
		}
	});

	test('reversing only annotation endpoints leaves netlist, polarity, and routed wires unchanged', () => {
		const base = [
			'source:V1 "12 V" at (100, 180) #blue [type=voltage-dc orientation=left]',
			'resistor:R1 "1 k\\Omega" at (320, 180) #amber',
			'ground:G1 at (520, 300) #slate',
			'V1.negative -> R1.in #blue [ortho net=TOP]',
			'R1.out -> G1.in #slate [ortho net=GND]'
		].join('\n');

		const forwardSource = [
			base,
			'voltage "V_R" across R1.in -> R1.out #amber [side=top style=arrow]',
			'voltage "V_S" across V1.positive -> V1.negative #blue [side=bottom style=signs]',
			'current "I_R" along R1.in -> R1.out #cyan [side=bottom pos=mid]',
			'current "I_W" along V1.negative -> R1.in #purple [side=top pos=mid]'
		].join('\n');

		const reversedSource = [
			base,
			'voltage "V_R" across R1.out -> R1.in #amber [side=top style=arrow]',
			'voltage "V_S" across V1.negative -> V1.positive #blue [side=bottom style=signs]',
			'current "I_R" along R1.out -> R1.in #cyan [side=bottom pos=mid]',
			'current "I_W" along R1.in -> V1.negative #purple [side=top pos=mid]'
		].join('\n');

		const fwd = compileSchematic(forwardSource, { ...AUTO, idPrefix: 'rev', mode: 'full' });
		const rev = compileSchematic(reversedSource, { ...AUTO, idPrefix: 'rev', mode: 'full' });

		// Netlist and component polarity stay identical.
		expect(buildNetlist(rev.document)).toEqual(buildNetlist(fwd.document));
		expect(rev.document.components).toEqual(fwd.document.components);
		expect(rev.document.connections).toEqual(fwd.document.connections);
		expect(rev.sheet).toEqual(fwd.sheet);

		// Routed wire paths stay identical.
		const fwdMap = new Map(fwd.document.components.map((c) => [c.id, c]));
		const revMap = new Map(rev.document.components.map((c) => [c.id, c]));
		const fwdRoutes = routeConnections(fwd.document.connections, fwdMap);
		const revRoutes = routeConnections(rev.document.connections, revMap);
		expect(revRoutes).toEqual(fwdRoutes);

		// Each annotation's endpoints p0 <-> p1 swap strictly when reversed.
		for (let i = 0; i < fwd.document.annotations!.length; i += 1) {
			const gf = resolveAnnotationGeometry(fwd.document.annotations![i]!, fwdMap, fwd.document.connections, fwdRoutes);
			const gr = resolveAnnotationGeometry(rev.document.annotations![i]!, revMap, rev.document.connections, revRoutes);
			expect(gr.p0).toEqual(gf.p1);
			expect(gr.p1).toEqual(gf.p0);
			expect(gr.side).toBe(gf.side);
			expect(gr.rect).toEqual(gf.rect);
		}
	});

	test.each(['right', 'down', 'left', 'up'] as const)(
		'resolves voltage (arrow & signs) and current annotations across orientation=%s on passive parts and inverted sources',
		(orientation: SchematicOrientation) => {
			for (const labelMode of ['both', 'value', 'id', 'none'] as const) {
				const source = [
					`resistor:R1 "4.7 k\\Omega" at (200, 200) #amber [orientation=${orientation} labels=${labelMode}]`,
					`source:V1 "9 V" at (440, 200) #blue [type=voltage-dc orientation=${orientation} labels=${labelMode}]`,
					'voltage "V_R" across R1.in -> R1.out #amber [style=arrow]',
					'voltage "V_S" across V1.negative -> V1.positive #blue [style=signs]',
					'current "I_1" along R1.in -> R1.out #cyan [pos=before]',
					'current "I_2" along R1.in -> R1.out #emerald [pos=after]'
				].join('\n');

				const compiled = compileSchematic(source, { ...AUTO, idPrefix: `o-${orientation}-${labelMode}`, mode: 'full' });
				expect(compiled.document.annotations).toHaveLength(4);
				expect(compiled.svg).toContain('marker-end="url(#o-');
				expect(compiled.svg).toContain('schematic-annotation--voltage');
				expect(compiled.svg).toContain('schematic-annotation--current');

				const byId = new Map(compiled.document.components.map((c) => [c.id, c]));
				const r1 = byId.get('R1')!;
				const rIn = resolvePortPoint(r1, 'in');
				const rOut = resolvePortPoint(r1, 'out');
				const gArrow = resolveAnnotationGeometry(compiled.document.annotations![0]!, byId, [], [], 'both');
				// Voltage arrow points from `to` (R1.out) toward `from` (R1.in).
				const dxPorts = rIn.x - rOut.x;
				const dyPorts = rIn.y - rOut.y;
				const dxArrow = gArrow.p1.x - gArrow.p0.x;
				const dyArrow = gArrow.p1.y - gArrow.p0.y;
				expect(Math.sign(dxArrow)).toBe(Math.sign(dxPorts));
				expect(Math.sign(dyArrow)).toBe(Math.sign(dyPorts));

				// Voltage signs on source place `+` (p0) at `from` (V1.negative) regardless of source polarity!
				const v1 = byId.get('V1')!;
				const vNeg = resolvePortPoint(v1, 'negative');
				const vPos = resolvePortPoint(v1, 'positive');
				const gSigns = resolveAnnotationGeometry(compiled.document.annotations![1]!, byId, [], [], 'both');
				const distPlusToFrom = Math.hypot(gSigns.p0.x / 1000 - vNeg.x, gSigns.p0.y / 1000 - vNeg.y);
				const distPlusToTo = Math.hypot(gSigns.p0.x / 1000 - vPos.x, gSigns.p0.y / 1000 - vPos.y);
				expect(distPlusToFrom).toBeLessThan(distPlusToTo);

				// Current arrow points from `from` (R1.in) toward `to` (R1.out).
				const gCur = resolveAnnotationGeometry(compiled.document.annotations![2]!, byId, [], [], 'both');
				expect(Math.sign(gCur.p1.x - gCur.p0.x)).toBe(Math.sign(rOut.x - rIn.x));
				expect(Math.sign(gCur.p1.y - gCur.p0.y)).toBe(Math.sign(rOut.y - rIn.y));
			}
		}
	);

	test('side=auto clears component labels and bounds="auto" grows to fit annotations', () => {
		const topLabeled = parseSchematic(
			'resistor:R1 "1k" at (200, 200) #amber [label-pos=top]\nvoltage "V_R" across R1.in -> R1.out',
			AUTO
		);
		const botLabeled = parseSchematic(
			'resistor:R1 "1k" at (200, 200) #amber [label-pos=bottom]\nvoltage "V_R" across R1.in -> R1.out',
			AUTO
		);
		const vertRight = parseSchematic(
			'resistor:R1 "1k" at (200, 200) #amber [orientation=down label-pos=right]\nvoltage "V_R" across R1.in -> R1.out',
			AUTO
		);
		expect(resolveAnnotationGeometry(topLabeled.annotations![0]!, new Map([['R1', topLabeled.components[0]!]]), [], []).side).toBe('bottom');
		expect(resolveAnnotationGeometry(botLabeled.annotations![0]!, new Map([['R1', botLabeled.components[0]!]]), [], []).side).toBe('top');
		expect(resolveAnnotationGeometry(vertRight.annotations![0]!, new Map([['R1', vertRight.components[0]!]]), [], []).side).toBe('left');

		// bounds="auto" grows to fit an annotation with a wide math label on the right.
		const plain = compileSchematic('resistor:R1 "1k" at (200, 200) #amber', AUTO);
		const annotated = compileSchematic(
			'resistor:R1 "1k" at (200, 200) #amber [orientation=down]\nvoltage "V_{\\text{very-wide-reference-voltage}}" across R1.in -> R1.out [side=right]',
			AUTO
		);
		expect(annotated.sheet.width).toBeGreaterThan(plain.sheet.width);
	});

	test('supports annotations inside subcircuits and referencing exposed subcircuit terminals', () => {
		const source = [
			'subcircuit arm [val="1 k"] {',
			'  resistor:R "{{val}}" at (0, 0) #amber',
			'  voltage "V_R" across R.in -> R.out #amber [side=top]',
			'  expose a = R.in',
			'  expose b = R.out',
			'}',
			'arm:A1 at (200, 160) [val="2.2 k"]',
			'current "I_A" along A1.a -> A1.b #blue [side=bottom]'
		].join('\n');

		const doc = parseSchematic(source, AUTO);
		expect(doc.annotations).toHaveLength(2);
		expect(doc.annotations![0]!.from).toEqual({ componentId: 'A1_R', port: 'in' });
		expect(doc.annotations![1]!.from).toEqual({ componentId: 'A1_R', port: 'in' });
		expect(doc.annotations![1]!.to).toEqual({ componentId: 'A1_R', port: 'out' });
	});

	test('rejects invalid syntax, prepositions, options, endpoints, self-pairs, missing/ambiguous branches, duplicates, and limits', () => {
		const parts = [
			'resistor:R1 "1k" at (120, 160) #amber',
			'resistor:R2 "2k" at (360, 160) #blue',
			'R1.out -> R2.in #amber [ortho]'
		].join('\n');

		// Malformed annotation syntax & poisoned-component recovery
		expect(() => parseSchematic(`${parts}\nvoltage unquoted`, AUTO)).toThrow(
			expect.objectContaining({ code: 'syntax', line: 4 })
		);
		const poisonedDiag = diagnoseSchematic(
			'resistor:R1 at (100, 100) #amber [type=bogus]\nresistor:R2 at (300, 100) #amber\nvoltage "V" across R1.in -> R2.out',
			AUTO
		);
		expect(poisonedDiag).toHaveLength(1);
		expect(poisonedDiag[0]).toMatchObject({ code: 'option', line: 1 });

		// Wrong prepositions
		expect(() => parseSchematic(`${parts}\nvoltage "V" along R1.in -> R1.out`, AUTO)).toThrow(
			expect.objectContaining({ code: 'syntax', line: 4 })
		);
		expect(() => parseSchematic(`${parts}\ncurrent "I" across R1.in -> R1.out`, AUTO)).toThrow(
			expect.objectContaining({ code: 'syntax', line: 4 })
		);

		// Empty / too-long label
		expect(() => parseSchematic(`${parts}\nvoltage "" across R1.in -> R1.out`, AUTO)).toThrow(
			expect.objectContaining({ code: 'option', line: 4 })
		);
		expect(() => parseSchematic(`${parts}\nvoltage "${'x'.repeat(257)}" across R1.in -> R1.out`, AUTO)).toThrow(
			expect.objectContaining({ code: 'option', line: 4 })
		);

		// Mismatched / unknown options
		expect(() => parseSchematic(`${parts}\nvoltage "V" across R1.in -> R1.out [pos=mid]`, AUTO)).toThrow(
			expect.objectContaining({ code: 'option', line: 4 })
		);
		expect(() => parseSchematic(`${parts}\ncurrent "I" along R1.in -> R1.out [style=signs]`, AUTO)).toThrow(
			expect.objectContaining({ code: 'option', line: 4 })
		);
		expect(() => parseSchematic(`${parts}\nvoltage "V" across R1.in -> R1.out [side=diagonal]`, AUTO)).toThrow(
			expect.objectContaining({ code: 'option', line: 4 })
		);

		// Unknown component & invalid port with exact column spans
		const badRef = diagnoseSchematicStructured(`${parts}\nvoltage "V" across NOPE.in -> R1.out\nvoltage "V2" across R1.bogus -> R1.out`, AUTO);
		expect(badRef).toHaveLength(2);
		expect(badRef[0]).toMatchObject({ code: 'reference', subcode: 'unknown-component', line: 4, column: 20, endColumn: 24 });
		expect(badRef[1]).toMatchObject({ code: 'reference', subcode: 'invalid-port', line: 5, column: 24, endColumn: 29 });

		// Self-pair (direct and via alias)
		const selfDiag = diagnoseSchematicStructured(`${parts}\nvoltage "V" across R1.in -> R1.left`, AUTO);
		expect(selfDiag[0]).toMatchObject({ code: 'reference', subcode: 'self-annotation', line: 4 });

		// Missing cross-component branch for current
		const missingBranch = diagnoseSchematicStructured(`${parts}\ncurrent "I" along R1.in -> R2.out`, AUTO);
		expect(missingBranch[0]).toMatchObject({ code: 'reference', subcode: 'missing-current-branch', line: 4 });

		// Ambiguous cross-component branch for current (duplicate direct wire)
		const ambiguous = diagnoseSchematicStructured(
			`${parts}\nR1.out -> R2.in #blue [line]\ncurrent "I" along R1.out -> R2.in`,
			AUTO
		);
		expect(ambiguous.find((d) => d.subcode === 'ambiguous-current-branch')).toMatchObject({
			code: 'topology',
			subcode: 'ambiguous-current-branch',
			line: 5
		});

		// Competing duplicate annotations (including reversed direction on the same unordered pair & side)
		const competingV = diagnoseSchematicStructured(
			`${parts}\nvoltage "V1" across R1.in -> R1.out [side=top]\nvoltage "V2" across R1.out -> R1.in [side=top]`,
			AUTO
		);
		expect(competingV[0]).toMatchObject({ code: 'topology', subcode: 'competing-annotation', line: 5 });

		const competingI = diagnoseSchematicStructured(
			`${parts}\ncurrent "I1" along R1.in -> R1.out [side=top pos=mid]\ncurrent "I2" along R1.out -> R1.in [side=top pos=mid]`,
			AUTO
		);
		expect(competingI[0]).toMatchObject({ code: 'topology', subcode: 'competing-annotation', line: 5 });

		// Non-competing: different side / different pos / different quantity all allowed together
		const nonCompeting = parseSchematic(
			[
				parts,
				'voltage "V1" across R1.in -> R1.out [side=top]',
				'voltage "V2" across R1.out -> R1.in [side=bottom]',
				'current "I1" along R1.in -> R1.out [side=top pos=before]',
				'current "I2" along R1.in -> R1.out [side=top pos=after]'
			].join('\n'),
			AUTO
		);
		expect(nonCompeting.annotations).toHaveLength(4);

		// maxAnnotations limit
		const limited = diagnoseSchematic(
			[
				parts,
				'voltage "V1" across R1.in -> R1.out [side=top]',
				'voltage "V2" across R1.in -> R1.out [side=bottom]',
				'voltage "V3" across R2.in -> R2.out [side=top]'
			].join('\n'),
			{ ...AUTO, limits: { maxAnnotations: 2 } }
		);
		expect(limited).toHaveLength(1);
		expect(classifyDiagnostic(limited[0]!)).toMatchObject({ code: 'limit', subcode: 'annotation-limit', line: 6 });
		expect(() => parseSchematic(parts, { ...AUTO, limits: { maxAnnotations: 0 } })).toThrow(SchematicSyntaxError);
	});

	test('preserves annotations across format, describe, decompile (full mode), schema, and grammar', () => {
		const source = [
			'source:V1 "5 V" at (100, 160) #blue [type=voltage-dc]',
			'resistor:R1 "1 k\\Omega" at (320, 160) #amber',
			'V1.positive -> R1.in #blue [ortho label="wire"]',
			'voltage "V_R" across R1.in -> R1.out',
			'voltage "V_{in}" across V1.positive -> V1.negative #blue [side=bottom style=signs]',
			'current "I_1" along V1.positive -> R1.in #emerald [side=bottom pos=before]'
		].join('\n');

		const compiled = compileSchematic(source, { ...AUTO, mode: 'full', idPrefix: 'rt' });
		const doc = compiled.document;

		// format
		expect(formatAnnotationDeclaration(doc.annotations![0]!)).toBe('voltage "V_R" across R1.in -> R1.out');
		expect(formatAnnotationDeclaration(doc.annotations![1]!)).toBe(
			'voltage "V_{in}" across V1.positive -> V1.negative #blue [side=bottom style=signs]'
		);
		const formatted = formatSchematicDocument(doc);
		const reparsed = parseSchematic(formatted, AUTO);
		expect(reparsed.annotations?.map(({ line: _, ...rest }) => rest)).toEqual(
			doc.annotations?.map(({ line: _, ...rest }) => rest)
		);

		// patchSchematicSource cleans up annotations referencing removed component
		const patched = patchSchematicSource(formatted, [{ op: 'remove-component', id: 'R1' }]);
		expect(patched).not.toContain('R1.in');
		expect(patched).toContain('voltage "V_{in}" across V1.positive -> V1.negative');

		// describe
		const desc = describeSchematic(doc);
		expect(desc.annotations).toEqual([
			'Voltage VR is positive at R1.in and negative at R1.out.',
			'Voltage Vin is positive at V1.positive and negative at V1.negative.',
			'Current I1 points from V1.positive to R1.in.'
		]);
		expect(desc.text).toContain('Voltage VR is positive at R1.in and negative at R1.out.');
		expect(describeSchematic(parseSchematic('resistor:R1 at (100, 100) #amber', AUTO)).annotations).toBeUndefined();

		// decompile (full mode)
		const recovered = parseSchematicSvg(compiled.svg);
		expect(recovered.annotations).toHaveLength(3);
		expect(recovered.annotations![0]).toMatchObject({
			quantity: 'voltage',
			label: 'V_R',
			from: 'R1.in',
			to: 'R1.out',
			side: 'auto',
			style: 'arrow',
			color: { kind: 'token', value: 'slate' }
		});
		expect(recovered.annotations![2]).toMatchObject({
			quantity: 'current',
			label: 'I_1',
			from: 'V1.positive',
			to: 'R1.in',
			side: 'bottom',
			pos: 'before',
			color: { kind: 'token', value: 'emerald' }
		});
		const recompiled = parseSchematic(recovered.source, AUTO);
		expect(recompiled.annotations).toHaveLength(3);
		expect(parseSchematicSvg(compileSchematic('resistor:R1 at (100, 100) #amber', { ...AUTO, mode: 'full' }).svg).annotations).toBeUndefined();
		// Malformed annotation group skipped and omitted data-annotation-side falls back to auto
		const tweaked = compiled.svg
			.replace('<g class="schematic-annotation"', '<g class="schematic-annotation"></g><g class="schematic-annotation"')
			.replace(' data-annotation-side="auto"', '');
		expect(parseSchematicSvg(tweaked).annotations).toHaveLength(3);

		// Direct validateSchematicGeometry call without prebuilt byId map
		expect(validateSchematicGeometry(doc, AUTO).sheet).toEqual(compiled.sheet);

		// schema & grammar
		expect(SCHEMA_ENTRY_ANNOTATION).toBe(SCHEMATIC_ANNOTATION_SCHEMA);
		expect(SCHEMATIC_LANGUAGE_DESCRIPTOR.annotation).toBe(SCHEMATIC_ANNOTATION_SCHEMA);
		expect(buildSchemdEbnf()).toContain('annotation      = "voltage"');
		expect(buildSchemdGbnf()).toContain('annotation ::=');
		const jsonSchema = buildSchemdJsonSchema() as { $defs: Record<string, { required: string[] }> };
		expect(jsonSchema.$defs.annotation).toMatchObject({ oneOf: ['voltage', 'current'].map((q) => ({ properties: { quantity: { const: q } }, required: ['quantity', 'from', 'to'] })) });
	});
});
