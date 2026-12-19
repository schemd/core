import { describe, expect, test } from 'vitest';

import {
	buildNetlist,
	COMPONENT_KINDS,
	compileSchematic,
	parseSchematic,
	resolvePortPoint,
	TRANSFORMER_CORES,
	TRANSFORMER_DOTS
} from '../src/index.js';
import { describeSchematic } from '../src/describe.js';
import { formatComponentDeclaration, formatSchematicDocument } from '../src/format.js';
import { buildSchemdEbnf, buildSchemdGbnf } from '../src/grammar.js';
import { describeComponentPorts, SCHEMATIC_COMPONENT_SCHEMAS } from '../src/schema.js';

describe('1.9.0 IEC fixed inductors (#36)', () => {
	test('draws the IEC 60617 solid filled rectangle while keeping IEEE lead geometry and bounds', () => {
		const src = 'inductor:L1 "10 mH" at (140, 120) #purple';
		const ieee1 = compileSchematic(src, { title: 'IEEE', standard: 'ieee', idPrefix: 'l' });
		const iec = compileSchematic(src, { title: 'IEC', standard: 'iec', idPrefix: 'l' });
		const ieee2 = compileSchematic(src, { title: 'IEEE', standard: 'ieee', idPrefix: 'l' });

		expect(ieee1.svg).toContain('C -28 -16 -14 -16 -14 0');
		expect(ieee1.svg).toContain('id="l-symbol-inductor"');
		expect(iec.svg).toContain('M -42 0 H -26 M 26 0 H 42');
		expect(iec.svg).toContain('<rect ');
		expect(iec.svg).toContain('x="-26" y="-8" width="52" height="16"');
		expect(iec.svg).toContain('schematic-node-fill');
		expect(iec.svg).toContain('id="l-symbol-inductor-iec"');
		expect(iec.svg).not.toContain('C -28 -16 -14 -16 -14 0');
		expect(ieee2.svg).toBe(ieee1.svg);

		for (const orientation of ['right', 'down', 'left', 'up'] as const) {
			const s = `inductor:L1 "4.7 \\mu H" at (180, 180) #purple [orientation=${orientation}]`;
			const a = compileSchematic(s, { title: 'A', standard: 'ieee', idPrefix: 'o' });
			const b = compileSchematic(s, { title: 'A', standard: 'iec', idPrefix: 'o' });
			expect(resolvePortPoint(b.document.components[0]!, 'in')).toEqual(
				resolvePortPoint(a.document.components[0]!, 'in')
			);
			expect(resolvePortPoint(b.document.components[0]!, 'out')).toEqual(
				resolvePortPoint(a.document.components[0]!, 'out')
			);
			expect(b.sheet).toEqual(a.sheet);
		}
	});

	test('propagates fence standard=iec only to fixed inductors and rejects coupled/transformer IEC', () => {
		const mixedSrc = [
			'inductor:L1 "10 mH" at (120, 140) #purple',
			'inductor:L2 "22 mH" at (320, 140) #purple [standard=ieee]',
			'inductor:L3 "coupled" at (520, 140) #purple [type=coupled]',
			'inductor:L4 "legacy" at (720, 140) #purple [type=transformer]'
		].join('\n');
		const mixed = compileSchematic(mixedSrc, { title: 'Mixed L', standard: 'iec', idPrefix: 'ml' });
		expect(mixed.document.components[0]).toMatchObject({ id: 'L1', standard: 'iec' });
		expect(mixed.document.components[1]).toMatchObject({ id: 'L2', standard: 'ieee' });
		expect(mixed.document.components[2]).toMatchObject({ id: 'L3', passiveType: 'coupled' });
		expect((mixed.document.components[2] as { standard?: string }).standard).toBeUndefined();
		expect(mixed.document.components[3]).toMatchObject({ id: 'L4', passiveType: 'transformer' });
		expect((mixed.document.components[3] as { standard?: string }).standard).toBeUndefined();
		expect(mixed.svg).toContain('id="ml-symbol-inductor-iec"');
		expect(mixed.svg).toContain('id="ml-symbol-inductor"');
		expect(mixed.svg).toContain('id="ml-symbol-inductor-coupled"');
		expect(mixed.svg).toContain('id="ml-symbol-inductor-transformer"');

		// Repeat under IEEE fence to verify cache isolation for coupled/transformer and fixed parts.
		const ieeeAgain = compileSchematic(mixedSrc, { title: 'Mixed L', standard: 'ieee', idPrefix: 'ml' });
		expect((ieeeAgain.document.components[0] as { standard?: string }).standard).toBeUndefined();
		expect(ieeeAgain.svg).not.toContain('inductor-iec');

		// Explicit standard=ieee on coupled/transformer is valid; standard=iec is rejected.
		const explicitIeee = parseSchematic(
			[
				'inductor:L1 at (120, 140) #purple [type=coupled standard=ieee]',
				'inductor:L2 at (320, 140) #purple [type=transformer standard=ieee]'
			].join('\n'),
			{ title: 'Explicit IEEE', standard: 'iec' }
		);
		expect(explicitIeee.components[0]).toMatchObject({ passiveType: 'coupled', standard: 'ieee' });
		expect(explicitIeee.components[1]).toMatchObject({ passiveType: 'transformer', standard: 'ieee' });

		expect(() =>
			parseSchematic('inductor:L1 at (120, 140) #purple [type=coupled standard=iec]', { title: 'Bad' })
		).toThrow(/^Line 1: Option standard=iec is not supported for inductor type coupled; allowed values: ieee\.$/);
		expect(() =>
			parseSchematic('inductor:L1 at (120, 140) #purple [type=transformer standard=iec]', { title: 'Bad' })
		).toThrow(/^Line 1: Option standard=iec is not supported for inductor type transformer; allowed values: ieee\.$/);
		expect(() =>
			parseSchematic('inductor:L1 at (120, 140) #purple [type=coupled standard=din]', { title: 'Bad' })
		).toThrow(/^Line 1: Option standard must be one of: ieee, iec\.$/);
	});

	test('reuses inductor-iec symbol across all rendering modes and round-trips through formatter', () => {
		const src = 'inductor:L1 "10 mH" at (120, 120) #purple [standard=iec]\ninductor:L2 "22 mH" at (320, 120) #purple [standard=iec]';
		for (const opts of [
			{ mode: 'default' as const },
			{ mode: 'embedded-css' as const },
			{ mode: 'full' as const },
			{ mode: 'default' as const, standalone: true, palette: 'dark' as const },
			{ mode: 'full' as const, standalone: true, palette: 'light' as const }
		]) {
			const { svg } = compileSchematic(src, { title: 'Reuse', idPrefix: 'r', ...opts });
			expect(svg).toContain('id="r-symbol-inductor-iec"');
			expect(svg.match(/href="#r-symbol-inductor-iec"/g)).toHaveLength(2);
		}

		const mixedDoc = parseSchematic(
			[
				'inductor:L1 "10 mH" at (120, 120) #purple',
				'inductor:L2 "22 mH" at (320, 120) #purple [standard=ieee]',
				'inductor:L3 "c" at (520, 120) #purple [type=coupled standard=ieee]',
				'inductor:L4 "t" at (720, 120) #purple [type=transformer]'
			].join('\n'),
			{ title: 'Fmt', standard: 'iec' }
		);
		const formattedIec = formatSchematicDocument(structuredClone(mixedDoc));
		expect(formattedIec).toContain('inductor:L1 "10 mH" at (120, 120) #purple\n');
		expect(formattedIec).toContain('inductor:L2 "22 mH" at (320, 120) #purple [standard=ieee]');
		expect(formattedIec).toContain('inductor:L3 "c" at (520, 120) #purple [type=coupled]');
		expect(formattedIec).toContain('inductor:L4 "t" at (720, 120) #purple [type=transformer]');
		expect(formatComponentDeclaration(mixedDoc.components[0]!)).toContain('[standard=iec]');
		expect(formatComponentDeclaration(mixedDoc.components[2]!)).not.toContain('standard=');
		expect(formatComponentDeclaration(mixedDoc.components[3]!)).not.toContain('standard=');
	});
});

describe('1.9.0 two-winding transformers (#37)', () => {
	test('registers transformer exports, schema, grammar, and canonical port geometry across orientations', () => {
		expect(COMPONENT_KINDS).toContain('transformer');
		expect(TRANSFORMER_CORES).toEqual(['iron', 'air']);
		expect(TRANSFORMER_DOTS).toEqual(['none', 'same', 'opposite']);
		expect(SCHEMATIC_COMPONENT_SCHEMAS.transformer.family).toBe('electrical');
		expect(describeComponentPorts('transformer')).toEqual(['primary-in', 'primary-out', 'secondary-in', 'secondary-out']);
		expect(buildSchemdEbnf()).toContain('"transformer"');
		expect(buildSchemdGbnf()).toContain('"transformer"');

		const expectedPorts = {
			right: {
				'primary-in': { x: 158, y: 182 },
				'primary-out': { x: 158, y: 218 },
				'secondary-in': { x: 242, y: 182 },
				'secondary-out': { x: 242, y: 218 }
			},
			down: {
				'primary-in': { x: 218, y: 158 },
				'primary-out': { x: 182, y: 158 },
				'secondary-in': { x: 218, y: 242 },
				'secondary-out': { x: 182, y: 242 }
			},
			left: {
				'primary-in': { x: 242, y: 218 },
				'primary-out': { x: 242, y: 182 },
				'secondary-in': { x: 158, y: 218 },
				'secondary-out': { x: 158, y: 182 }
			},
			up: {
				'primary-in': { x: 182, y: 242 },
				'primary-out': { x: 218, y: 242 },
				'secondary-in': { x: 182, y: 158 },
				'secondary-out': { x: 218, y: 158 }
			}
		} as const;

		for (const orientation of ['right', 'down', 'left', 'up'] as const) {
			const doc = parseSchematic(`transformer:T1 "10:1" at (200, 200) #purple [orientation=${orientation}]`, { title: 'Rot' });
			const comp = doc.components[0]!;
			for (const [portName, coords] of Object.entries(expectedPorts[orientation])) {
				expect(resolvePortPoint(comp, portName), `${orientation}.${portName}`).toMatchObject(coords);
			}
		}
	});

	test('renders iron/air cores, polarity dots, symbol reuse, and full-mode metadata', () => {
		const ironNone = compileSchematic('transformer:T1 "1:1" at (200, 200) #purple', { title: 'T', mode: 'full', idPrefix: 't1' });
		const airNone = compileSchematic('transformer:T1 "1:1" at (200, 200) #purple [core=air]', { title: 'T', mode: 'full', idPrefix: 't2' });
		const ironSame = compileSchematic('transformer:T1 "1:1" at (200, 200) #purple [dots=same]', { title: 'T', mode: 'full', idPrefix: 't3' });
		const airOpp = compileSchematic('transformer:T1 "1:1" at (200, 200) #purple [core=air dots=opposite]', { title: 'T', mode: 'full', idPrefix: 't4' });

		expect(ironNone.svg).toContain('M -2 -22 V 22 M 2 -22 V 22');
		expect(ironNone.svg).not.toContain('r="3"');
		expect(ironNone.svg).toContain('id="t1-symbol-transformer-iron-none"');
		expect(ironNone.svg).toContain('iron');
		expect(ironNone.svg).not.toContain('dots');

		expect(airNone.svg).not.toContain('M -2 -22 V 22 M 2 -22 V 22');
		expect(airNone.svg).toContain('id="t2-symbol-transformer-air-none"');
		expect(airNone.svg).toContain('air');

		expect(ironSame.svg).toContain('cx="-20" cy="-24" r="3"');
		expect(ironSame.svg).toContain('cx="20" cy="-24" r="3"');
		expect(ironSame.svg).toContain('id="t3-symbol-transformer-iron-same"');
		expect(ironSame.svg).toContain('iron, same dots');

		expect(airOpp.svg).toContain('cx="-20" cy="-24" r="3"');
		expect(airOpp.svg).toContain('cx="20" cy="24" r="3"');
		expect(airOpp.svg).toContain('id="t4-symbol-transformer-air-opposite"');
		expect(airOpp.svg).toContain('air, opposite dots');

		const reuse = compileSchematic(
			'transformer:T1 at (160, 180) #purple [dots=same]\ntransformer:T2 at (400, 180) #purple [dots=same]',
			{ title: 'Reuse', mode: 'embedded-css', idPrefix: 'tr' }
		);
		expect(reuse.svg.match(/href="#tr-symbol-transformer-iron-same"/g)).toHaveLength(2);
	});

	test('keeps primary and secondary nets isolated, rejects legacy aliases, formats, and describes cleanly', () => {
		const loaded = compileSchematic(
			[
				'source:VS "120 V" at (100, 200) #blue [type=voltage-ac]',
				'ground:GP at (100, 320) #slate',
				'transformer:T1 "10:1" at (320, 200) #purple [dots=same]',
				'resistor:RL "100 \\Omega" at (560, 200) #amber',
				'ground:GS at (560, 320) #slate',
				'VS.positive -> T1.primary-in #blue [ortho net=PRI_HOT]',
				'VS.negative -> T1.primary-out #slate [ortho net=PRI_RET]',
				'VS.negative -> GP.in #slate [ortho]',
				'T1.secondary-in -> RL.in #amber [ortho net=SEC_HOT]',
				'T1.secondary-out -> RL.out #slate [ortho net=SEC_RET]',
				'RL.out -> GS.in #slate [ortho]'
			].join('\n'),
			{ title: 'Isolated transformer', render: false }
		);
		const nets = buildNetlist(loaded.document).nets;
		const netOf = (pin: string) => nets.find((net) => net.terminals.some((t) => `${t.componentId}.${t.port}` === pin));
		expect(netOf('T1.primary-in')).toBeDefined();
		expect(netOf('T1.primary-in')).not.toBe(netOf('T1.secondary-in'));
		expect(netOf('T1.primary-out')).not.toBe(netOf('T1.secondary-out'));
		expect(netOf('T1.primary-out')).not.toBe(netOf('T1.primary-in'));
		expect(netOf('T1.secondary-out')).not.toBe(netOf('T1.secondary-in'));

		const prose = describeSchematic(loaded.document);
		expect(prose.text).toContain('transformer');
		expect(prose.text).toContain('T1');

		const openSec = compileSchematic(
			[
				'source:VS at (100, 200) #blue [type=voltage-ac]',
				'transformer:T1 at (320, 200) #purple [core=air dots=opposite]',
				'VS.positive -> T1.primary-in #blue [ortho]',
				'VS.negative -> T1.primary-out #slate [ortho]'
			].join('\n'),
			{ title: 'Open secondary', render: false }
		);
		const openNets = buildNetlist(openSec.document).nets;
		expect(openNets.filter((net) => net.terminals.some((t) => t.componentId === 'T1' && t.port.startsWith('secondary-')))).toHaveLength(0);

		for (const badPort of ['in', 'out', 'tap', 'primary', 'secondary']) {
			expect(
				() =>
					parseSchematic(`source:VS at (100, 200) #blue\ntransformer:T1 at (320, 200) #purple\nVS.positive -> T1.${badPort} #blue`, {
						title: 'Bad port'
					}),
				badPort
			).toThrow();
		}
		expect(() => parseSchematic('transformer:T1 at (200, 200) #purple [type=iron]', { title: 'Bad opt' })).toThrow(/Option type is not supported/);
		expect(() => parseSchematic('transformer:T1 at (200, 200) #purple [standard=iec]', { title: 'Bad opt' })).toThrow(/Option standard is not supported/);
		expect(() => parseSchematic('transformer:T1 at (200, 200) #purple [core=ferrite]', { title: 'Bad opt' })).toThrow(/Option core must be one of: iron, air/);
		expect(() => parseSchematic('transformer:T1 at (200, 200) #purple [dots=both]', { title: 'Bad opt' })).toThrow(/Option dots must be one of: none, same, opposite/);

		const fmtDoc = parseSchematic(
			[
				'transformer:T1 "1:1" at (140, 140) #purple',
				'transformer:T2 "2:1" at (380, 140) #purple [core=air dots=opposite]'
			].join('\n'),
			{ title: 'Fmt T' }
		);
		const formatted = formatSchematicDocument(fmtDoc);
		expect(formatted).toContain('transformer:T1 "1:1" at (140, 140) #purple\n');
		expect(formatted).toContain('transformer:T2 "2:1" at (380, 140) #purple [core=air dots=opposite]');
	});
});
