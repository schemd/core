/** Release tooling only. Read the same public entry points as an installed consumer. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { verifyLanguage } from './verify-language.mjs';
import { SCHEMATIC_LANGUAGE_DESCRIPTOR as descriptor } from '../dist/grammar.js';
import { describeComponentPorts } from '../dist/schema.js';
import {
	buildNetlist, canonicalPortName, compileSchematic, enumerateComponentPorts,
	parseSchematic, resolvePortGeometry, SCHEMATIC_DIAGNOSTIC_CODES, SchematicSyntaxError
} from '../dist/index.js';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const { version: core } = JSON.parse(read('package.json'));
const vectors = JSON.parse(read('tests/fixtures/contract-v1.json'));

// Seed each kind and exercise the option interactions used by the vectors.
function* probes({ kind, options, requiresOneOf }) {
	const base = requiresOneOf ? { [requiresOneOf[0]]: 'P' } : {};
	yield base;
	if (kind === 'ic') yield { left: 'CLK,EN', right: 'Q' };
	for (const option of options) {
		const { name, type } = option;
		if (type === 'enum' && !['orientation', 'labels', 'label-pos', 'fit'].includes(name)) {
			for (const value of option.values) yield { ...base, [name]: value };
		} else if (type === 'integer' && option.max > option.min) {
			const value = option.default === option.min ? option.min + 1 : option.min;
			const attrs = { ...base, [name]: String(value) };
			// Splitters ignore inputs, joiners ignore outputs.
			yield kind === 'bus' && name === 'inputs' ? { type: 'joiner', ...attrs } : attrs;
		} else if (type === 'pins') {
			yield { [name]: 'P,Q' };
		}
	}
}

// JSON.stringify would silently turn Infinity into null. Preserve an
// explicit distinction between an uncapped count and a missing limit.
const language = {
	...descriptor,
	diagnosticCodes: SCHEMATIC_DIAGNOSTIC_CODES,
	limits: Object.fromEntries(Object.entries(descriptor.limits).map(([key, value]) =>
		[key, value === Infinity ? 'unbounded' : value]))
};

// These are candidate spellings, never a second table of alias targets.
// The public resolver decides what each spelling means for the parsed variant.
const spellings = 'in out tap left right l r a k c b d e g s base gate collector drain emitter source'.split(' ');
const gaps = ['unprobed-option-combinations', 'unprobed-aliases', 'custom-ic-pins', 'other-lifeline-offsets'];
const fence = { title: 'Contract', bounds: 'auto' };

function parseExample(kind, options) {
	const attrs = Object.entries(options).map(([k, v]) => k + '="' + v + '"').join(' ');
	const source = kind + ':X at (2000, 2000) #slate' + (attrs ? ' [' + attrs + ']' : '');
	return parseSchematic(source, fence).components[0];
}

function resolveNames(component, ports) {
	const candidates = [...spellings];
	for (let i = 1; i <= ports.length; i++) candidates.push('in' + i, 'out' + i);
	if (component.kind === 'lifeline') {
		for (const side of ['left', 'right']) {
			for (const offset of [0, 1, component.bodyHeight / 2, component.bodyHeight]) {
				candidates.push(side + offset);
			}
		}
	}
	const aliases = {};
	const additionalPorts = [];
	for (const name of candidates) {
		if (ports.includes(name)) continue;
		let id;
		try {
			id = canonicalPortName(component, name);
		} catch (error) {
			if (error.message === 'Validated port ' + component.id + '.' + name + ' is missing.') continue;
			throw error;
		}
		if (ports.includes(id)) {
			aliases[name] = id;
			// A junction can use a different exit normal for the same point.
			assert.deepEqual(resolvePortGeometry(component, name).point, resolvePortGeometry(component, id).point);
		} else {
			// A lifeline offset or SPDT.out is addressable without being an enumerated pin.
			assert.equal(id, name);
			additionalPorts.push(name);
		}
	}
	return { aliases, ...(additionalPorts.length ? { additionalPorts } : {}) };
}

export function generate() {
	const byKind = {};
	for (const schema of Object.values(language.components)) {
		const { kind } = schema;
		byKind[kind] = Array.from(probes(schema), (options) => {
			const ports = describeComponentPorts(kind, options);
			return { options, ports, ...resolveNames(parseExample(kind, options), ports) };
		});
	}
	return { format: 1, core, language, terminals: { coverage: 'examples', gaps, byKind }, vectors };
}

// The netlist lists wired nets. The portable partition also accounts for every
// open pin so a lost connection cannot disappear from both sides of a comparison.
function connectivity(document) {
	const model = buildNetlist(document);
	const nodes = new Map();
	const open = new Set();
	const used = new Set(model.nets.flatMap((net) => net.terminals.map((t) => t.componentId + '.' + t.port)));
	for (const [index, { id, kind, ports }] of model.nodes.entries()) {
		const component = document.components[index];
		assert.equal(id, component.id);
		const node = { kind, ports };
		const { additionalPorts = [] } = resolveNames(component, ports);
		const extra = additionalPorts.filter((p) => used.has(id + '.' + p));
		if (extra.length) node.additionalPorts = extra;
		// Resolve implicit defaults from the schema. The AST omits fixed passives.
		for (const option of language.components[kind].options) {
			if (option.name === 'type') {
				node.type = component.variant ?? component.transistorType ?? component.diodeType ?? component.passiveType ?? option.default;
			}
			if (option.name === 'style') node.style = component.groundStyle ?? option.default;
			if (option.name === 'control') node.control = component.controlType ?? option.default;
			if (option.name === 'standard') node.standard = component.standard ?? option.default;
			if (option.name === 'core') node.core = component.core ?? option.default;
			if (option.name === 'dots') node.dots = component.dots ?? option.default;
		}
		nodes.set(id, node);
		for (const port of [...ports, ...extra]) open.add(id + '.' + port);
	}
	const names = new Map();
	const nets = model.nets.map(({ terminals, name: net }) => terminals.map(({ componentId, port }) => {
		const name = componentId + '.' + port;
		assert.ok(open.delete(name), 'Unknown or repeated terminal ' + name);
		if (net !== undefined) names.set(name, net);
		return name;
	}).sort());
	for (const name of open) nets.push([name]);
	nets.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
	const result = { nodes: Object.fromEntries(nodes), nets };
	if (document.annotations) {
		result.annotations = document.annotations.map(({ quantity, from, to, label, side, style, pos }) => ({
			quantity, from: from.componentId + '.' + from.port, to: to.componentId + '.' + to.port,
			label, side, ...(style ? { style } : { pos })
		}));
	}
	if (names.size) result.netNames = nets.map(([first]) => names.get(first) ?? null);
	return result;
}

export function verify({ format, core: version, language: schema, terminals, vectors: cases }) {
	assert.equal(version, core);
	assert.equal(format, 1);
	assert.equal(terminals.coverage, 'examples');
	assert.deepEqual(terminals.gaps, gaps);
	assert.deepEqual(schema, language);
	verifyLanguage(schema);
	assert.deepEqual(Object.keys(terminals.byKind), Object.keys(language.components));
	for (const [kind, examples] of Object.entries(terminals.byKind)) {
		assert.deepEqual(examples.map((e) => e.options), [...probes(language.components[kind])], kind);
		for (const { options, ports, ...names } of examples) {
			const component = parseExample(kind, options);
			assert.deepEqual(ports, enumerateComponentPorts(component).map((p) => p.id), kind);
			for (const port of ports) assert.equal(canonicalPortName(component, port), port, kind);
			assert.deepEqual(names, resolveNames(component, ports), kind);
		}
		for (const opt of schema.components[kind].options) {
			if (opt.type !== 'enum' || opt.valuesByType === undefined) continue;
			for (const [variant, allowed] of Object.entries(opt.valuesByType)) {
				for (const value of opt.values) {
					const opts = { type: variant, [opt.name]: value };
					if (allowed.includes(value)) {
						assert.deepEqual(describeComponentPorts(kind, opts), enumerateComponentPorts(parseExample(kind, opts)).map((p) => p.id), `${kind} ${variant} ${opt.name}=${value}`);
					} else {
						assert.throws(() => parseExample(kind, opts), (e) => e instanceof SchematicSyntaxError && e.code === 'option', `${kind} ${variant} ${opt.name}=${value}`);
						assert.throws(() => describeComponentPorts(kind, opts), SchematicSyntaxError, `${kind} ${variant} ${opt.name}=${value}`);
					}
				}
			}
		}
	}
	const errors = new Set(cases.flatMap(({ expect }) => expect.error ? [expect.error.code] : []));
	assert.deepEqual(errors, new Set(schema.diagnosticCodes), 'Missing or unknown diagnostic category');
	assert.equal(new Set(cases.map((v) => v.id)).size, cases.length, 'Duplicate vector ID');
	for (const { id, source, fence, expect } of cases) {
		const compile = () => compileSchematic(source, { ...fence, render: false });
		if (expect.error) {
			assert.throws(compile, (error) => error instanceof SchematicSyntaxError &&
				error.code === expect.error.code && error.line === expect.error.line, id);
		} else {
			const { document, routing } = compile();
			assert.equal(routing.attempts, 0, id);
			assert.deepEqual(connectivity(document), expect, id);
		}
	}
}
