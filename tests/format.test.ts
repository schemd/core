import { describe, expect, it } from 'vitest';

import { compileSchematic } from '../src/compiler.js';
import {
	formatComponentDeclaration,
	formatConnectionDeclaration,
	formatSchematicColor,
	formatSchematicDocument,
	formatSchematicNumber,
	materializePlacements,
	patchSchematicSource
} from '../src/format.js';
import { buildNetlist } from '../src/netlist.js';
import { parseSchematic } from '../src/parser.js';

describe('@schemd/core/format', () => {
	it('formats numbers and colors canonically', () => {
		expect(formatSchematicNumber(-0)).toBe('0');
		expect(formatSchematicNumber(0)).toBe('0');
		expect(formatSchematicNumber(12.3456)).toBe('12.346');
		expect(formatSchematicColor({ kind: 'token', value: 'amber' })).toBe('#amber');
		expect(formatSchematicColor({ kind: 'css', value: '#ff00aa' })).toBe('#ff00aa');
		expect(formatSchematicColor({ kind: 'alias', value: 'brand-ink' })).toBe('#brand-ink');
	});

	it('round-trips every component family and connection option cleanly', () => {
		const source = [
			'resistor:R1 "1 k\\Omega" at (80, 80) #amber [type=variable orientation=down labels=value label-pos=right]',
			'diode:D1 at (200, 80) #blue [type=led]',
			'transistor:Q1 "2N2222" at (320, 80) #cyan [type=nmos]',
			'port:P1 "BUS" at (440, 80) #slate [width=8]',
			'ground:G1 at (560, 80) #emerald [style=earth]',
			'source:V1 "5V" at (680, 80) #blue [type=battery]',
			'junction:J1 at (780, 80) #slate',
			'and:A1 "G" at (80, 240) #blue [inputs=3 outputs=2 standard=iec]',
			'mux:M1 "M" at (240, 240) #cyan [type=demux inputs=1 outputs=3]',
			'logic:L1 "1" at (380, 240) #emerald [type=high]',
			'clock:CLK "1M" at (480, 240) #purple',
			'register:REG "R" at (620, 240) #amber [width=16 inputs=4]',
			'bus:BUS1 "B" at (780, 240) #slate [type=joiner inputs=2 outputs=1 width=8]',
			'ic:U1 "CPU" at (120, 420) #purple [left="a,b" right="y" top="vdd" bottom="gnd"]',
			'rx:RX1 "Rx" at (300, 420) #purple [parameter="\\theta" phase="\\pi/2" matrix="U"]',
			'cnot:CX1 at (440, 420) #purple',
			'controlled:CU1 "U" at (580, 420) #purple [control=negative operator="Z" controls=2 targets=1]',
			'barrier:BAR1 at (720, 420) #slate [wires=3]',
			'classical-register:CR1 "c" at (860, 420) #cyan [width=4]',
			'class:CL1 "User" at (160, 620) #blue [stereotype="entity" attributes="id: int; name: str" operations="save()" width=180]',
			'state:ST1 "Idle" at (380, 620) #cyan [details="entry / init" width=140]',
			'history:H1 at (520, 760) #slate [type=deep]',
			'note:N1 "hi" at (660, 620) #amber [width=120 height=70]',
			'actor:ACT1 "Dev" at (800, 620) #emerald',
			'port:P2 "B2" at (440, 160) #slate [width=8]',
			'hadamard:HQ1 at (980, 420) #purple',
			'hadamard:HQ2 at (980, 500) #purple',
			'ic:U2 "FIT" at (1140, 460) #purple [left="i1,i2" fit=wires]',
			'cnot:CX2 at (1300, 460) #purple [fit=wires]',
			'barrier:BAR2 at (1460, 460) #slate [wires=2 fit=wires]',
			'decoder:DEC1 "D" at (1620, 460) #amber [fit=wires]',
			'class:CL2 "Empty" at (160, 800) #blue',
			'',
			'V1.positive -> J1.node #blue [ortho signal=electrical net=VIN label="main rail" marker-start=dot marker-end=arrow]',
			'J1.node -> R1.in #amber [ortho trunk]',
			'P1.out -> P2.in #slate [ortho width=8]',
			'CL1.right -> ST1.left #blue [bezier dependency solid]',
			'ST1.right -> N1.left #cyan [line dashed relation=association]',
			'HQ1.out -> U2.i1 #purple [line quantum]',
			'HQ2.out -> U2.i2 #purple [line quantum]'
		].join('\n');

		const fence = { bounds: 'auto' as const, title: 'All' };
		const doc = parseSchematic(source, fence);
		const formatted = formatSchematicDocument(doc);
		expect(formatted.endsWith('\n')).toBe(true);
		const reparsed = parseSchematic(formatted, fence);
		expect(buildNetlist(reparsed).nets.map((n) => n.terminals)).toEqual(buildNetlist(doc).nets.map((n) => n.terminals));
		expect(formatSchematicDocument({ components: [], connections: [] })).toBe('');
		expect(formatComponentDeclaration(doc.components[0]!)).toContain('labels=value');
		expect(formatConnectionDeclaration(doc.connections[0]!)).toContain('label="main rail"');
		expect(formatComponentDeclaration(doc.components.find((c) => c.id === 'U2')!)).toContain('fit=wires');
		expect(formatComponentDeclaration(doc.components.find((c) => c.id === 'CX2')!)).toContain('fit=wires');
		expect(formatComponentDeclaration(doc.components.find((c) => c.id === 'BAR2')!)).toContain('fit=wires');
		expect(formatComponentDeclaration(doc.components.find((c) => c.id === 'DEC1')!)).toContain('fit=wires');
		expect(formatConnectionDeclaration(doc.connections.find((c) => c.relation === 'dependency')!)).toContain('solid');
		expect(formatConnectionDeclaration(doc.connections.find((c) => c.dashed === true)!)).toContain('dashed');
	});

	it('covers empty option formatting and omits defaults on digital blocks', () => {
		const doc = parseSchematic('qgate:Q1 "U" at (100, 100) #purple [parameter=""]\nadder:AD1 "A" at (260, 100) #amber [type=full]', {
			bounds: 'auto',
			title: 'Defaults'
		});
		expect(formatComponentDeclaration(doc.components[0]!)).toContain('parameter=""');
		expect(formatComponentDeclaration(doc.components[1]!)).toBe('adder:AD1 "A" at (260, 100) #amber [type=full]');
		const bareConn = parseSchematic('resistor:R1 at (80, 80) #amber\nresistor:R2 at (260, 80) #amber\nR1.out -> R2.in #amber', {
			bounds: 'auto',
			title: 'Bare'
		});
		expect(formatConnectionDeclaration(bareConn.connections[0]!)).toBe('R1.out -> R2.in #amber');
	});

	it('materializes drafted placements and optionally freezes relative placements', () => {
		const source = [
			'// header comment',
			'subcircuit blk {',
			'  resistor:R1 "1 k" at (0, 0) #amber',
			'  expose a = R1.in',
			'}',
			'blk:B1 at (400, 300)',
			'resistor:R1 "1 k" #amber',
			'resistor:R2 right-of R1 by 120 #blue',
			'  resistor:R3 at (600, 100) #cyan',
			'R1.out -> R2.in #amber [ortho]'
		].join('\n');
		const compiled = compileSchematic(source, { bounds: 'auto', title: 'Draft' });
		expect(materializePlacements(source, [])).toBe(source);

		const draftedOnly = materializePlacements(source, compiled.placements);
		expect(draftedOnly).toContain('resistor:R1 "1 k" at (');
		expect(draftedOnly).toContain('resistor:R2 right-of R1 by 120 #blue');
		expect(draftedOnly).toContain('  resistor:R1 "1 k" at (0, 0) #amber');

		const allFrozen = materializePlacements(source, compiled.placements, { includeRelative: true });
		expect(allFrozen).toContain('resistor:R2 at (');

		// Placement list missing an unplaced component leaves that line untouched, and subcircuit unplaced lines stay untouched.
		expect(materializePlacements('resistor:U1 #amber', [{ id: 'OTHER', resolved: { x: 10, y: 20 }, line: 1, relations: [] }])).toBe('resistor:U1 #amber');
		expect(
			materializePlacements('subcircuit s {\n  resistor:R1 #amber\n}\nresistor:R1 #amber', [{ id: 'R1', resolved: { x: 80, y: 80 }, line: 4, relations: [] }])
		).toBe('subcircuit s {\n  resistor:R1 #amber\n}\nresistor:R1 at (80, 80) #amber');
	});

	it('patches source deterministically and rejects missing or duplicate targets', () => {
		const start = [
			'subcircuit s {',
			'  resistor:INNER at (0, 0) #amber',
			'  expose a = INNER.in',
			'}',
			'resistor:R1 "1 k" at (80, 80) #amber [type=fixed]',
			'resistor:R2 at (260, 80) #blue',
			'',
			'R1.out -> R2.in #amber [ortho]'
		].join('\n') + '\n';

		const patched = patchSchematicSource(start, [
			{ op: 'add-component', kind: 'capacitor', id: 'C1', label: '10 nF', at: { x: 440, y: 80 }, color: '#cyan', options: { orientation: 'down' } },
			{ op: 'add-component', kind: 'ground', id: 'G1', color: '#emerald' },
			{ op: 'move-component', id: 'R1', x: 100, y: 120 },
			{ op: 'move-component', id: 'R2', x: 300, y: 120 },
			{ op: 'set-label', id: 'R1', label: '2 k' },
			{ op: 'set-label', id: 'R2', label: 'added' },
			{ op: 'set-label', id: 'R2' },
			{ op: 'set-option', id: 'R1', key: 'label-pos', value: 'top' },
			{ op: 'set-option', id: 'R1', key: 'type' },
			{ op: 'set-option', id: 'R2', key: 'orientation', value: 'down' },
			{ op: 'set-option', id: 'R2', key: 'orientation' },
			{ op: 'add-connection', from: 'R2.out', to: 'C1.in', color: '#cyan', options: ['ortho'] },
			{ op: 'add-connection', from: 'C1.out', to: 'G1.in', color: '#emerald' },
			{ op: 'remove-connection', from: 'R1.out', to: 'R2.in' },
			{ op: 'remove-component', id: 'C1' },
			{ op: 'remove-component', id: 'G1', removeConnections: false }
		]);

		expect(patched).toContain('resistor:R1 "2 k" at (100, 120) #amber [label-pos=top]');
		expect(patched).toContain('resistor:R2 at (300, 120) #blue');
		expect(patched).not.toContain('capacitor:C1');
		expect(patched).not.toContain('C1.in');
		expect(patched).not.toContain('R1.out -> R2.in');
		expect(patched.endsWith('\n')).toBe(true);

		// Insert before connection without blank line, and empty-source addition/removal.
		expect(patchSchematicSource('resistor:R1 #amber\nR1.out -> R1.in #amber', [{ op: 'add-component', kind: 'resistor', id: 'R2', color: '#blue' }])).toBe(
			'resistor:R1 #amber\nresistor:R2 #blue\nR1.out -> R1.in #amber'
		);
		expect(patchSchematicSource('subcircuit s {\n  resistor:A #amber\n}\nresistor:R1 #amber', [{ op: 'add-component', kind: 'resistor', id: 'R2', color: '#blue' }])).toContain('resistor:R2 #blue');
		const added = patchSchematicSource('', [{ op: 'add-component', kind: 'resistor', id: 'R1', color: '#amber', options: {} }]);
		expect(added).toBe('resistor:R1 #amber');
		expect(patchSchematicSource(added, [{ op: 'remove-component', id: 'R1' }])).toBe('');

		// Error cases
		expect(() => patchSchematicSource('resistor:R1 #amber', [{ op: 'add-component', kind: 'resistor', id: 'R1', color: '#blue' }])).toThrow('Duplicate component ID R1.');
		expect(() => patchSchematicSource('resistor:R1 #amber', [{ op: 'remove-component', id: 'NOPE' }])).toThrow('Unknown component NOPE.');
		expect(() => patchSchematicSource('resistor:R1 #amber', [{ op: 'move-component', id: 'NOPE', x: 0, y: 0 }])).toThrow('Unknown component NOPE.');
		expect(() => patchSchematicSource('resistor:R1 #amber', [{ op: 'set-label', id: 'NOPE', label: 'x' }])).toThrow('Unknown component NOPE.');
		expect(() => patchSchematicSource('resistor:R1 #amber', [{ op: 'set-option', id: 'NOPE', key: 'type', value: 'x' }])).toThrow('Unknown component NOPE.');
		expect(() => patchSchematicSource('resistor:R1 #amber', [{ op: 'remove-connection', from: 'R1.out', to: 'R2.in' }])).toThrow('Unknown connection R1.out -> R2.in.');
	});
});
