/** Exercise the advertised vocabulary through the public parser, outside the runtime bundle. */
import assert from 'node:assert/strict';
import {
	parseSchematic, parseSchematicColor, parseSchematicFence, SCHEMATIC_LIMITS, SchematicSyntaxError
} from '../dist/index.js';

const options = { title: 'Contract', bounds: 'auto' };
const first = 'resistor:A at (500,500) #amber';
const pair = first + '\nresistor:B at (900,500) #blue';
const wire = (attrs = '') => parseSchematic(pair + '\nA.out -> B.in #blue' + attrs, options).connections[0];

export function verifyLanguage({ limits, fence, placement, connection, annotation, colors }) {
	for (const [key, value] of Object.entries(SCHEMATIC_LIMITS)) {
		assert.equal(limits[key], value === Infinity ? 'unbounded' : value, key);
	}
	const parse = (attrs) => parseSchematicFence(fence.keyword + ' ' + attrs);
	const { bounds, labels, standard, title } = fence.attributes;
	assert.equal(parse('').bounds, bounds.default);
	for (const size of [limits.minimumBound, limits.maximumBound]) {
		assert.deepEqual(parse('bounds="' + size + 'x' + size + '"').bounds, { width: size, height: size });
	}
	for (const size of [bounds.minBound - 1, bounds.maxBound + 1]) {
		assert.throws(() => parse('bounds="' + size + 'x' + size + '"'), SchematicSyntaxError);
	}
	for (const [name, spec] of Object.entries({ labels, standard })) {
		for (const value of spec.values) assert.equal(parse(name + '="' + value + '"')[name], value);
	}
	const longest = 'a'.repeat(title.maxLength);
	assert.equal(parse('title="' + longest + '"').title, longest);
	assert.throws(() => parse('title="' + longest + 'b"'), SchematicSyntaxError);

	for (const name of colors.semantic) {
		assert.deepEqual(parseSchematicColor('#' + name), { kind: 'token', value: name });
	}
	const samples = {
		'#<semantic>': '#blue', '#rgb': '#abc', '#rgba': '#abcd', '#rrggbb': '#112233', '#rrggbbaa': '#11223344',
		'rgb(...)': 'rgb(1,2,3)', 'rgba(...)': 'rgba(1,2,3,0.5)', 'hsl(...)': 'hsl(30,20%,30%)',
		'hsla(...)': 'hsla(30,20%,30%,0.5)', '#<alias>': '#accent'
	};
	for (const form of colors.forms) {
		assert.ok(Object.hasOwn(samples, form), form);
		const kind = form === '#<semantic>' ? 'token' : form === '#<alias>' ? 'alias' : 'css';
		assert.equal(parseSchematicColor(samples[form]).kind, kind);
	}

	const relative = (expr) => parseSchematic(first + '\nresistor:B ' + expr + ' #blue', options).components[1];
	for (const direction of placement.directions) {
		const gap = direction.endsWith('-of') ? placement.defaults.horizontalGap : placement.defaults.verticalGap;
		const expr = direction + ' A';
		assert.deepEqual(relative(expr), relative(expr + ' by ' + gap), direction);
	}
	for (const alignment of placement.alignments) {
		const axis = alignment.at(-1);
		const perpendicular = axis === 'x' ? 'below' : 'right-of';
		assert.equal(relative(perpendicular + ' A ' + alignment + ' with A')[axis], 500);
	}
	assert.ok(Number.isFinite(parseSchematic('resistor:A #blue', options).components[0].x));

	assert.equal(wire().curve, connection.defaultCurve);
	for (const curve of connection.curves) assert.equal(wire(' [' + curve + ']').curve, curve);
	for (const signal of connection.signalKinds) assert.equal(wire(' [signal=' + signal + ']').signalKind, signal);
	for (const relation of connection.relations) assert.equal(wire(' [relation=' + relation + ']').relation, relation);
	for (const marker of connection.markers) {
		assert.equal(wire(' [marker-end=' + marker + ']').markerEnd, marker);
	}
	const anno = (line) => parseSchematic(pair + '\nA.out -> B.in #blue\n' + line, options).annotations[0];
	const voltage = anno('voltage across A.in -> A.out');
	assert.deepEqual({ color: voltage.color.value, side: voltage.side, style: voltage.style,
		pos: anno('current along A.out -> B.in').pos }, annotation.defaults);
	for (const side of annotation.sides) {
		// A side must lie beside its reference, so left and right need a vertical part.
		const turn = side === 'left' || side === 'right' ? ' [orientation=down]' : '';
		const source = 'resistor:A at (100, 100) #blue' + turn + '\nvoltage "V" across A.in -> A.out [side=' + side + ']';
		assert.equal(parseSchematic(source, options).annotations[0].side, side);
	}
	for (const style of annotation.styles) {
		assert.equal(anno('voltage "V" across A.in -> A.out [style=' + style + ']').style, style);
	}
	for (const pos of annotation.positions) {
		assert.equal(anno('current "I" along A.in -> A.out [pos=' + pos + ']').pos, pos);
	}
}
