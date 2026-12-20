import { describe, expect, test } from 'vitest';

import {
	buildNetlist,
	COMPONENT_KINDS,
	compileSchematic,
	componentObstacleRectangle,
	componentRectangle,
	componentTextAnchors,
	parseSchematic,
	resolvePortPoint,
	routeConnections,
	TRANSFORMER_CORES,
	TRANSFORMER_DOTS,
	verifyNetlist
} from '../src/index.js';
import { describeSchematic } from '../src/describe.js';
import { checkLabelOverlaps } from '../src/diagnostics.js';
import { formatComponentDeclaration, formatSchematicDocument } from '../src/format.js';
import { buildSchemdEbnf, buildSchemdGbnf } from '../src/grammar.js';
import { describeComponentPorts, SCHEMATIC_COMPONENT_SCHEMAS } from '../src/schema.js';
import { snapshotSchematic } from '../src/snapshot.js';

const routesOf = (doc: ReturnType<typeof parseSchematic>) =>
	routeConnections(doc.connections, new Map(doc.components.map((c) => [c.id, c])));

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
			const ca = a.document.components[0]!;
			const cb = b.document.components[0]!;
			expect(resolvePortPoint(cb, 'in')).toEqual(resolvePortPoint(ca, 'in'));
			expect(resolvePortPoint(cb, 'out')).toEqual(resolvePortPoint(ca, 'out'));
			expect(componentRectangle(cb)).toEqual(componentRectangle(ca));
			expect(componentObstacleRectangle(cb)).toEqual(componentObstacleRectangle(ca));
			expect(componentTextAnchors(cb)).toEqual(componentTextAnchors(ca));
			expect(checkLabelOverlaps(b.document, { title: 'A', standard: 'iec' })).toEqual([]);
			expect(b.sheet).toEqual(a.sheet);
		}

		// Geometry digest and named nets stay identical between IEEE and IEC fixed inductors.
		const netSrc = [
			'source:VS "5 V" at (100, 160) #blue [type=voltage-dc]',
			'inductor:L1 "10 mH" at (300, 160) #purple',
			'resistor:R1 "1 k\\Omega" at (500, 160) #amber',
			'VS.positive -> L1.in #blue [ortho net=DRIVE]',
			'L1.out -> R1.in #purple [ortho net=CHOKE]',
			'R1.out -> VS.negative #slate [ortho net=RET]'
		].join('\n');
		const netIeee = compileSchematic(netSrc, { title: 'Nets', standard: 'ieee', idPrefix: 'n' });
		const netIec = compileSchematic(netSrc, { title: 'Nets', standard: 'iec', idPrefix: 'n' });
		expect(snapshotSchematic(netIec.document, { title: 'Nets', standard: 'iec' })).toBe(
			snapshotSchematic(netIeee.document, { title: 'Nets', standard: 'ieee' })
		);
		expect(buildNetlist(netIec.document)).toEqual(buildNetlist(netIeee.document));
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
		expect(ironNone.svg).toContain('aria-label="T1, transformer, 1:1, iron"');
		for (const portId of ['primary-in', 'primary-out', 'secondary-in', 'secondary-out']) {
			expect(ironNone.svg).toContain(`data-port-id="${portId}"`);
			expect(ironNone.svg).toContain(`aria-label="T1 port ${portId}"`);
		}

		expect(airNone.svg).not.toContain('M -2 -22 V 22 M 2 -22 V 22');
		expect(airNone.svg).toContain('id="t2-symbol-transformer-air-none"');
		expect(airNone.svg).toContain('aria-label="T1, transformer, 1:1, air"');

		expect(ironSame.svg).toContain('cx="-20" cy="-24" r="3"');
		expect(ironSame.svg).toContain('cx="20" cy="-24" r="3"');
		expect(ironSame.svg).toContain('id="t3-symbol-transformer-iron-same"');
		expect(ironSame.svg).toContain('aria-label="T1, transformer, 1:1, iron, same dots"');

		expect(airOpp.svg).toContain('cx="-20" cy="-24" r="3"');
		expect(airOpp.svg).toContain('cx="20" cy="24" r="3"');
		expect(airOpp.svg).toContain('id="t4-symbol-transformer-air-opposite"');
		expect(airOpp.svg).toContain('aria-label="T1, transformer, 1:1, air, opposite dots"');

		const reuse = compileSchematic(
			[
				'transformer:T1 at (160, 180) #purple [dots=same]',
				'transformer:T2 at (400, 180) #purple [dots=same]',
				'transformer:T3 at (640, 180) #blue [core=air dots=opposite]'
			].join('\n'),
			{ title: 'Reuse', mode: 'embedded-css', idPrefix: 'tr' }
		);
		expect(reuse.svg.match(/href="#tr-symbol-transformer-iron-same"/g)).toHaveLength(2);
		expect(reuse.svg.match(/href="#tr-symbol-transformer-air-opposite"/g)).toHaveLength(1);
	});

	test('routes all four ports across orientations, reversed polarity, and preserves legacy two-terminal inductors', () => {
		for (const orientation of ['right', 'down', 'left', 'up'] as const) {
			const src = [
				'port:P1 "P1" at (80, 120) #blue',
				'port:P2 "P2" at (80, 280) #blue',
				`transformer:T1 "10:1" at (320, 200) #purple [orientation=${orientation} dots=opposite]`,
				'port:S1 "S1" at (560, 120) #amber [orientation=left]',
				'port:S2 "S2" at (560, 280) #amber [orientation=left]',
				'P1.out -> T1.primary-in #blue [ortho net=PRI1]',
				'P2.out -> T1.primary-out #blue [ortho net=PRI2]',
				'T1.secondary-in -> S1.in #amber [ortho net=SEC1]',
				'T1.secondary-out -> S2.in #amber [ortho net=SEC2]'
			].join('\n');
			const compiled = compileSchematic(src, { title: `T ${orientation}` });
			const t1 = compiled.document.components[2]!;
			const routes = routesOf(compiled.document);
			expect(compiled.routing.attempts, orientation).toBe(0);
			expect(compiled.sheet.width, orientation).toBeGreaterThan(0);
			expect(compiled.sheet.height, orientation).toBeGreaterThan(0);
			expect(routes[0]!.points.at(-1)).toEqual(resolvePortPoint(t1, 'primary-in'));
			expect(routes[1]!.points.at(-1)).toEqual(resolvePortPoint(t1, 'primary-out'));
			expect(routes[2]!.points[0]).toEqual(resolvePortPoint(t1, 'secondary-in'));
			expect(routes[3]!.points[0]).toEqual(resolvePortPoint(t1, 'secondary-out'));
		}

		// Reversed polarity wiring (swapped primary and secondary leads with opposite dots).
		const reversed = compileSchematic(
			[
				'source:VS "120 V" at (100, 200) #blue [type=voltage-ac]',
				'transformer:T1 "1:1" at (320, 200) #purple [dots=opposite]',
				'resistor:RL "100 \\Omega" at (560, 200) #amber',
				'VS.positive -> T1.primary-out #blue [ortho net=PRI_POS]',
				'VS.negative -> T1.primary-in #slate [ortho net=PRI_NEG]',
				'T1.secondary-out -> RL.in #amber [ortho net=SEC_POS]',
				'T1.secondary-in -> RL.out #slate [ortho net=SEC_NEG]'
			].join('\n'),
			{ title: 'Reversed polarity' }
		);
		const tRev = reversed.document.components[1]!;
		const revRoutes = routesOf(reversed.document);
		expect(reversed.routing.attempts).toBe(0);
		expect(revRoutes[0]!.points.at(-1)).toEqual(resolvePortPoint(tRev, 'primary-out'));
		expect(revRoutes[2]!.points[0]).toEqual(resolvePortPoint(tRev, 'secondary-out'));
		expect(verifyNetlist(buildNetlist(reversed.document))).toEqual([]);

		// Legacy two-terminal inductor[type=coupled|transformer] remains unchanged.
		const legacy = compileSchematic(
			[
				'inductor:L1 "coupled" at (160, 140) #purple [type=coupled]',
				'inductor:L2 "legacy" at (380, 140) #purple [type=transformer]',
				'L1.out -> L2.in #purple [ortho net=LINK]'
			].join('\n'),
			{ title: 'Legacy inductors' }
		);
		const legacyNet = buildNetlist(legacy.document);
		const legacyRoutes = routesOf(legacy.document);
		expect(legacyNet.nodes.map((n) => ({ id: n.id, kind: n.kind, ports: n.ports }))).toEqual([
			{ id: 'L1', kind: 'inductor', ports: ['in', 'out'] },
			{ id: 'L2', kind: 'inductor', ports: ['in', 'out'] }
		]);
		expect(legacyRoutes[0]!.points[0]).toEqual(resolvePortPoint(legacy.document.components[0]!, 'out'));
		expect(legacyRoutes[0]!.points.at(-1)).toEqual(resolvePortPoint(legacy.document.components[1]!, 'in'));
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
		const loadedNetlist = buildNetlist(loaded.document);
		const nets = loadedNetlist.nets;
		const netOf = (pin: string) => nets.find((net) => net.terminals.some((t) => `${t.componentId}.${t.port}` === pin));
		expect(netOf('T1.primary-in')).toBeDefined();
		expect(netOf('T1.primary-in')).not.toBe(netOf('T1.secondary-in'));
		expect(netOf('T1.primary-out')).not.toBe(netOf('T1.secondary-out'));
		expect(netOf('T1.primary-out')).not.toBe(netOf('T1.primary-in'));
		expect(netOf('T1.secondary-out')).not.toBe(netOf('T1.secondary-in'));
		expect(verifyNetlist(loadedNetlist)).toEqual([]);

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
		const openNetlist = buildNetlist(openSec.document);
		const openNets = openNetlist.nets;
		expect(openNets.filter((net) => net.terminals.some((t) => t.componentId === 'T1' && t.port.startsWith('secondary-')))).toHaveLength(0);
		expect(verifyNetlist(openNetlist)).toEqual([]);
		const openRoutes = routesOf(openSec.document);
		expect(openRoutes[0]!.points.at(-1)).toEqual(resolvePortPoint(openSec.document.components[1]!, 'primary-in'));
		expect(openRoutes[1]!.points.at(-1)).toEqual(resolvePortPoint(openSec.document.components[1]!, 'primary-out'));
		expect(openSec.sheet.width).toBeGreaterThan(0);
		expect(openSec.sheet.height).toBeGreaterThan(0);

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
