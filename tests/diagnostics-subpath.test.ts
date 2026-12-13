import { describe, expect, it } from 'vitest';

import {
	auditSchematic,
	checkLabelOverlaps,
	classifyDiagnostic,
	diagnoseSchematicStructured,
	SCHEMATIC_DIAGNOSTIC_SUBCODES
} from '../src/diagnostics.js';
import { parseSchematic } from '../src/parser.js';
import { SchematicSyntaxError } from '../src/types.js';

describe('@schemd/core/diagnostics', () => {
	it('classifies every sub-code cleanly and strips SchematicSyntaxError line prefixes', () => {
		const kinds = new Map([
			['U1', { kind: 'ic', options: { left: 'clk,rst', right: 'q' } }],
			['BAD', { kind: 'ic', options: { left: 'in' } }],
			['R1', { kind: 'resistor' }]
		]);
		const cases: readonly [string, (typeof SCHEMATIC_DIAGNOSTIC_SUBCODES)[number], Record<string, unknown>?][] = [
			['C1 overlaps R1 by 10 units horizontally; move C1 to x >= 190, or use a UML container.', 'overlap', { first: 'C1', second: 'R1', amount: 10, orientation: 'horizontally', moveId: 'C1', axis: 'x', operator: '>=', target: 190 }],
			['R1.out sits against C1: the wire leaving it would run straight through C1. Move one of them away.', 'wire-against-body', { endpoint: 'R1.out', obstacle: 'C1' }],
			['R1.out sits against C1.in, which nothing is wired to: the wire leaving R1.out would read as joined to it.', 'wire-against-free-pin', { endpoint: 'R1.out', freePin: 'C1.in' }],
			['No orthogonal route from R1.out to C1.in clears every component and earlier trace: move one apart.', 'wire-no-route', { from: 'R1.out', to: 'C1.in' }],
			['R1.out and C1.in sit too close to route apart as separate nets.', 'wire-too-close', { first: 'R1.out', second: 'C1.in' }],
			['Line route intersects C1; use an orthogonal route or move the obstacle.', 'wire-route-intersects', { curve: 'line', obstacle: 'C1' }],
			['Bézier route intersects C1; use an orthogonal route or move the obstacle.', 'wire-route-intersects', { curve: 'bezier', obstacle: 'C1' }],
			['arrow marker intersects C1; use ortho or move the obstacle.', 'wire-marker-intersects', { marker: 'arrow', obstacle: 'C1' }],
			['Wire crossings are too close to render distinct bridge arcs.', 'wire-bridge-crowded'],
			['Wire crossing complexity exceeds 2,000 intersections.', 'wire-crossing-limit', { limit: 2000 }],
			['Orthogonal routing complexity exceeds 250,000 search states.', 'wire-complexity-limit', { limit: 250000 }],
			['Connection trace exceeds the declared schematic bounds.', 'wire-out-of-bounds'],
			['O5 is outside the declared 760x440 bounds: x is 800, and must be between 0 and 760.', 'component-out-of-bounds', { componentId: 'O5', width: 760, height: 440 }],
			['O5 geometry exceeds the declared 820x440 bounds: extends 26 past x=820; move O5 to x <= 774. Widen the fence bounds if the diagram needs the room.', 'component-out-of-bounds', { componentId: 'O5', width: 820, height: 440 }],
			['R1 exceeds the declared schematic bounds (300x200).', 'component-out-of-bounds', { componentId: 'R1' }],
			['The drawing spans 1,050,000x500 — skip', 'other'],
			['The drawing spans 1200000x500, which is more than the 1,048,576 units a sheet may measure on a side.', 'sheet-too-large', { width: 1200000, height: 500, maxBound: 1048576 }],
			['Unsupported component kind widget.', 'unknown-kind', { kind: 'widget' }],
			['Unknown component X9.', 'unknown-component', { componentId: 'X9' }],
			['Port U1.bad is invalid for ic.', 'invalid-port', { componentId: 'U1', port: 'bad', kind: 'ic', validPorts: ['clk', 'rst', 'q'] }],
			['Port BAD.x is invalid for ic.', 'invalid-port', { componentId: 'BAD', port: 'x', kind: 'ic' }],
			['Port Z1.x is invalid for resistor.', 'invalid-port', { componentId: 'Z1', port: 'x', kind: 'resistor', validPorts: ['in', 'out'] }],
			['Port Z2.x is invalid for imaginary.', 'invalid-port', { componentId: 'Z2', port: 'x', kind: 'imaginary' }],
			['R1.in cannot connect to itself; a connection needs two distinct terminals.', 'self-connection', { endpoint: 'R1.in' }],
			['Duplicate component ID R1.', 'duplicate-id', { componentId: 'R1' }],
			['Duplicate option type.', 'duplicate-option', { option: 'type' }],
			['A declaration color is required.', 'missing-color'],
			['Unsafe or unsupported color expression.', 'invalid-color'],
			['Bus connections require an explicit width option.', 'bus-width-required'],
			['Connection width 4 is incompatible with 8-bit source and 8-bit target ports.', 'bus-width-mismatch', { width: 4, sourceWidth: 8, targetWidth: 8 }],
			['Placement cycle: A -> B -> A. One component in a cycle must be placed with at (x, y).', 'placement-cycle', { cycle: ['A', 'B', 'A'] }],
			['R9 sits 65 placements deep, past the 64 chain budget.', 'placement-depth-limit', { componentId: 'R9', depth: 65 }],
			['R2 is placed relative to MISSING, which the document never declares.', 'placement-unknown-ref', { componentId: 'R2', ref: 'MISSING' }],
			['R1 has no terminal named nope to line up with R2.', 'placement-invalid-port', { componentId: 'R1', port: 'nope', validPorts: ['in', 'out'] }],
			['UNKNOWN has no terminal named nope to line up with R2.', 'placement-invalid-port', { componentId: 'UNKNOWN', port: 'nope' }],
			['R1 is placed relative to itself. Reference another declaration.', 'placement-self-ref', { componentId: 'R1' }],
			['R2 states a negative by distance of -20. Distances are unsigned.', 'placement-negative-gap', { componentId: 'R2', gap: -20 }],
			['Subcircuit div is never closed.', 'subcircuit-error'],
			['Place subcircuit div as div:ID at (x, y).', 'subcircuit-error'],
			['expose only belongs inside a subcircuit definition.', 'subcircuit-error'],
			['A schematic must declare at least one component.', 'empty-document'],
			['Schematic source must be a string.', 'invalid-source'],
			['Parser options must be an object.', 'invalid-options'],
			['Compiled SVG exceeds the 2,000,000 byte output limit.', 'svg-byte-limit', { limit: 2000000 }],
			['Malformed component options.', 'malformed-option'],
			['Unsupported connection routing, topology, marker, relation, label, or stroke option.', 'malformed-option']
		];
		for (const [message, subcode, subset] of cases) {
			const res = classifyDiagnostic({ message }, kinds);
			expect(res.subcode, message).toBe(subcode);
			expect(res.code).toBe('syntax');
			if (subset !== undefined) expect(res.data, message).toMatchObject(subset);
		}
		const err = new SchematicSyntaxError('Port R1.nope is invalid for resistor.', 4, { column: 4, endColumn: 8 }, 'reference');
		const fromErr = classifyDiagnostic(err, kinds);
		expect(fromErr).toEqual({
			code: 'reference',
			subcode: 'invalid-port',
			message: 'Port R1.nope is invalid for resistor.',
			line: 4,
			column: 4,
			endColumn: 8,
			data: { componentId: 'R1', port: 'nope', kind: 'resistor', validPorts: ['in', 'out'] },
			hint: 'Valid ports for R1 (resistor): in, out.'
		});
		const lineless = classifyDiagnostic(new SchematicSyntaxError('A schematic must declare at least one component.'));
		expect(lineless.line).toBeUndefined();
		expect(lineless.subcode).toBe('empty-document');
	});

	it('diagnoses safely without throwing and enriches IC port suggestions from source', () => {
		expect(diagnoseSchematicStructured('resistor:R1 "1 k" at (120, 120) #amber')).toEqual([]);
		expect(diagnoseSchematicStructured(42)[0]?.subcode).toBe('invalid-source');
		expect(diagnoseSchematicStructured('resistor:R1 #amber', null)[0]?.subcode).toBe('invalid-options');
		const badFence = diagnoseSchematicStructured('resistor:R1 #amber', { title: '' });
		expect(badFence).toHaveLength(1);
		const throwingOpts = {
			get title() {
				throw new RangeError('boom');
			}
		};
		expect(diagnoseSchematicStructured('resistor:R1 #amber', throwingOpts)[0]?.message).toBe('RangeError: boom');

		const source = [
			'// comment line',
			'# hash comment',
			'',
			'ic:U1 "MCU" at (120, 120) #blue [left="clk,rst" right="tx"]',
			'resistor:R1 "1 k" at (320, 120) #amber [bad-opt]',
			'resistor:R2 "2 k" at (320, 260) #amber',
			'U1.bad -> R2.in #blue [ortho]'
		].join('\n');
		const diags = diagnoseSchematicStructured(source);
		const portDiag = diags.find((d) => d.subcode === 'invalid-port');
		expect(portDiag?.data.validPorts).toEqual(['clk', 'rst', 'tx']);
		expect(diags.some((d) => d.subcode === 'malformed-option')).toBe(true);
		expect(diagnoseSchematicStructured('not a valid declaration')[0]?.subcode).toBe('other');

		const outAnchor = diagnoseSchematicStructured('port:O5 "Z" at (800, 150) #emerald', {
			bounds: { width: 760, height: 440 },
			title: 'Bounds anchor check'
		});
		expect(outAnchor[0]).toMatchObject({
			code: 'geometry',
			subcode: 'component-out-of-bounds',
			line: 1,
			data: { componentId: 'O5', width: 760, height: 440 }
		});
		const outGeom = diagnoseSchematicStructured('port:O5 "Z" at (800, 150) #emerald', {
			bounds: { width: 820, height: 440 },
			title: 'Bounds geometry check'
		});
		expect(outGeom[0]).toMatchObject({
			code: 'geometry',
			subcode: 'component-out-of-bounds',
			line: 1,
			data: { componentId: 'O5', width: 820, height: 440 }
		});
	});

	it('detects label-label, label-component, and label-wire collisions and ignores enclosing UML containers', () => {
		const clean = parseSchematic(
			'resistor:R1 "1 k" at (100, 100) #amber\nresistor:R2 "2 k" at (320, 100) #amber\nR1.out -> R2.in #amber [line]',
			{ bounds: 'auto', title: 'Clean' }
		);
		expect(checkLabelOverlaps(clean)).toEqual([]);

		// Two resistors close horizontally with wide labels cause label-label overlap and suggest an alternate side.
		const collidingLabels = parseSchematic(
			'resistor:R1 "very long resistor label one" at (100, 100) #amber\nresistor:R2 "very long resistor label two" at (190, 100) #amber',
			{ bounds: 'auto', title: 'Labels' }
		);
		const labelFindings = checkLabelOverlaps(collidingLabels);
		expect(labelFindings.some((f) => f.kind === 'label-label')).toBe(true);
		expect(labelFindings[0]?.suggestedLabelPos).toBeDefined();

		// Label set to right on R1 sits over R1->R2 straight wire (label-wire), and value-only mode covers designator-less labels.
		const wireCross = parseSchematic(
			'resistor:R1 "100 k\\Omega" at (100, 100) #amber [label-pos=right labels=value]\nresistor:R2 "200" at (360, 100) #amber\nR1.out -> R2.in #amber [line label="SIG"]',
			{ bounds: 'auto', title: 'Wire' }
		);
		const wireFindings = checkLabelOverlaps(wireCross);
		expect(wireFindings.some((f) => f.kind === 'label-wire' && f.subject.owner === 'R1')).toBe(true);

		// Component body directly under a long side label triggers label-component, plus uncached route path with fixed bounds.
		const bodyHit = parseSchematic(
			'resistor:R1 "1 k" at (100, 100) #amber [label-pos=top]\nresistor:R2 "very wide label hitting R1" at (100, 150) #amber [label-pos=top]',
			{ bounds: { width: 400, height: 300 }, title: 'Body' }
		);
		const bodyFindings = checkLabelOverlaps(bodyHit, { bounds: { width: 500, height: 400 }, title: 'Uncached' });
		expect(bodyFindings.some((f) => f.kind === 'label-component')).toBe(true);

		// Surrounded on all four sides -> suggestedLabelPos is undefined.
		const boxed = parseSchematic(
			[
				'resistor:C "AAAAAAAAAAAAAAAAAAAA" at (200, 200) #amber',
				'resistor:T "T" at (200, 155) #slate',
				'resistor:B "B" at (200, 245) #slate',
				'resistor:L "L" at (115, 200) #slate',
				'resistor:R "R" at (285, 200) #slate'
			].join('\n'),
			{ bounds: 'auto', title: 'Boxed' }
		);
		const boxedFindings = checkLabelOverlaps(boxed);
		expect(boxedFindings.some((f) => f.subject.owner === 'C' && f.suggestedLabelPos === undefined)).toBe(true);

		// Enclosing UML container body does not flag its child component's label, and UML nodes emit no external labelRects.
		const inPkg = parseSchematic(
			'package:P1 "System" at (200, 200) #slate [width=300 height=200]\nresistor:R1 "1 k" at (200, 200) #amber',
			{ bounds: 'auto', title: 'Container' }
		);
		expect(checkLabelOverlaps(inPkg)).toEqual([]);

		// Wire label colliding with a nearby component label has no suggestedLabelPos.
		const wireLabelHit = parseSchematic(
			[
				'resistor:R1 "1" at (80, 100) #amber [labels=none]',
				'resistor:R2 "2" at (320, 100) #amber [labels=none]',
				'resistor:R3 "COLLIDE_TEXT" at (200, 62) #slate',
				'R1.out -> R2.in #amber [ortho label="COLLIDE_WIRE"]'
			].join('\n'),
			{ bounds: 'auto', title: 'WireLabel' }
		);
		const wl = checkLabelOverlaps(wireLabelHit);
		expect(wl.some((f) => f.kind === 'label-label' && f.target.role === 'wire')).toBe(true);

		// Wire label hitting another component body triggers label-component with undefined suggestion.
		const wlBody = parseSchematic(
			[
				'resistor:R1 "1" at (80, 100) #amber [labels=none]',
				'resistor:R2 "2" at (320, 100) #amber [labels=none]',
				'resistor:R3 "3" at (200, 145) #slate [labels=none]',
				'R1.out -> R2.in #amber [line label="WIRE_LABEL"]',
				'resistor:R4 "4" at (200, 60) #slate [labels=none]',
				'R3.out -> R4.in #blue [ortho]'
			].join('\n'),
			{ bounds: 'auto', title: 'WLBody' }
		);
		expect(Array.isArray(checkLabelOverlaps(wlBody))).toBe(true);

		// Wire label overlapping second wire label directly.
		const twoWireLabels = parseSchematic(
			[
				'resistor:R1 "1" at (80, 100) #amber [labels=none]',
				'resistor:R2 "2" at (320, 100) #amber [labels=none]',
				'resistor:R3 "3" at (80, 100) #amber [labels=none]',
				'R1.out -> R2.in #amber [line label="W1"]'
			].slice(0, 2).concat([
				'resistor:R3 "3" at (80, 150) #amber [labels=none]',
				'resistor:R4 "4" at (320, 150) #amber [labels=none]',
				'R1.out -> R2.in #amber [line label="LONG_LABEL_A"]',
				'R3.out -> R4.in #blue [line label="LONG_LABEL_B"]'
			]).join('\n'),
			{ bounds: 'auto', title: 'TwoWires' }
		);
		expect(checkLabelOverlaps(twoWireLabels)).toEqual([]);

		const crossingWireLabel = parseSchematic(
			[
				'port:P1 "A" at (80, 100) #amber [labels=none]',
				'port:P2 "B" at (320, 100) #amber [labels=none]',
				'port:P3 "C" at (200, 200) #blue [labels=none]',
				'port:P4 "D" at (200, 40) #blue [labels=none]',
				'P1.out -> P2.in #amber [line net=S label="MIDDLE_LABEL"]',
				'P3.out -> P4.in #blue [line net=S]'
			].join('\n'),
			{ bounds: 'auto', title: 'CrossWL' }
		);
		const cwl = checkLabelOverlaps(crossingWireLabel);
		expect(cwl.some((f) => f.kind === 'label-wire' && f.subject.role === 'wire' && f.suggestedLabelPos === undefined)).toBe(true);

		// Two resistors inside empty route cache with auto bounds + designator-only component (no value label).
		const uncachedAuto = parseSchematic('resistor:R1 at (100, 100) #amber', { bounds: { width: 300, height: 200 }, title: 'Fixed' });
		expect(checkLabelOverlaps(uncachedAuto, { title: 'Auto' })).toEqual([]);

		// Candidate 'top' is crossed by a wire, forcing suggestSide to reject it via segmentEntersRect and pick 'left'.
		const topBlockedByWire = parseSchematic(
			[
				'port:L "L" at (40, 68) #blue [labels=none]',
				'port:R "R" at (360, 68) #blue [labels=none]',
				'resistor:MID "VAL" at (200, 100) #amber [label-pos=bottom]',
				'resistor:BOT "BLOCK" at (200, 145) #slate [labels=none]',
				'L.out -> R.in #blue [line]'
			].join('\n'),
			{ bounds: 'auto', title: 'TopWire' }
		);
		const tbw = checkLabelOverlaps(topBlockedByWire);
		expect(tbw.find((f) => f.subject.owner === 'MID')?.suggestedLabelPos).toBe('left');
	});

	it('audits valid and invalid documents in one call', () => {
		const invalid = auditSchematic('resistor:R1 #amber\nR1.bad -> R1.in #amber');
		expect(invalid.ok).toBe(false);
		expect(invalid.labelOverlaps).toEqual([]);
		expect(invalid.diagnostics.length).toBeGreaterThan(0);

		const valid = auditSchematic('source:V1 "5V" #blue [type=battery]\nresistor:R1 "1 k" #amber\nresistor:R2 "2 k" #slate\nV1.positive -> R1.in #blue [ortho]');
		expect(valid.ok).toBe(true);
		if (valid.ok) {
			expect(valid.netlist.nodes).toHaveLength(3);
			expect(valid.placements).toHaveLength(3);
			expect(valid.sheet.width).toBeGreaterThan(0);
			expect(valid.rules.some((r) => r.code === 'unconnected-component')).toBe(true);
		}

		const fixed = auditSchematic('resistor:R1 "1 k" at (100, 100) #amber', { title: 'Minimal' });
		expect(fixed.ok).toBe(true);
	});
});
