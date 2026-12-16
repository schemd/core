/** Release tooling only. Read the same public entry points as an installed consumer. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SCHEMATIC_LANGUAGE_DESCRIPTOR as descriptor } from '../dist/grammar.js';
import { describeComponentPorts } from '../dist/schema.js';
import {
	buildNetlist, canonicalPortName, compileSchematic, enumerateComponentPorts,
	parseSchematic, SchematicSyntaxError
} from '../dist/index.js';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const { version: core } = JSON.parse(read('package.json'));
const vectors = JSON.parse(read('tests/fixtures/contract-v1.json'));

// Probe one option at a time. Never infer a rule for combinations we didn't run.
function* probes({ options, requiresOneOf }) {
	const base = requiresOneOf ? { [requiresOneOf[0]]: 'P' } : {};
	yield base;
	for (const option of options) {
		const { name, type } = option;
		if (type === 'enum' && !['orientation', 'labels', 'label-pos', 'fit'].includes(name)) {
			for (const value of option.values) yield { ...base, [name]: value };
		} else if (type === 'integer' && option.max > option.min) {
			const value = option.default === option.min ? option.min + 1 : option.min;
			yield { ...base, [name]: String(value) };
		} else if (type === 'pins') {
			yield { [name]: 'P,Q' };
		}
	}
}

// JSON.stringify would silently turn Infinity into null. Preserve an
// explicit distinction between an uncapped count and a missing limit.
const language = {
	...descriptor,
	limits: Object.fromEntries(Object.entries(descriptor.limits).map(([key, value]) =>
		[key, value === Infinity ? 'unbounded' : value]))
};

export function generate() {
	const examples = Object.values(language.components).map((schema) => [
		schema.kind,
		Array.from(probes(schema), (options) => ({ options, ports: describeComponentPorts(schema.kind, options) }))
	]);
	return { format: 1, core, language, terminals: { coverage: 'examples', byKind: Object.fromEntries(examples) }, vectors };
}

// The netlist lists wired nets. The portable partition also accounts for every
// open pin so a lost connection cannot disappear from both sides of a comparison.
function connectivity(document) {
	const model = buildNetlist(document);
	const nodes = new Map();
	const open = new Set();
	for (const [index, { id, kind, ports }] of model.nodes.entries()) {
		const component = document.components[index];
		assert.equal(id, component.id);
		const node = { kind, ports };
		// Resolve implicit defaults from the schema. The AST omits fixed passives.
		for (const option of language.components[kind].options) {
			if (option.name === 'type') {
				node.type = component.variant ?? component.transistorType ?? component.diodeType ?? component.passiveType ?? option.default;
			}
			if (option.name === 'standard') node.standard = component.standard ?? option.default;
		}
		nodes.set(id, node);
		for (const port of ports) open.add(id + '.' + port);
	}
	const nets = model.nets.map(({ terminals }) => terminals.map(({ componentId, port }) => {
		const name = componentId + '.' + port;
		assert.ok(open.delete(name), 'Unknown or repeated terminal ' + name);
		return name;
	}).sort());
	for (const name of open) nets.push([name]);
	nets.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
	return { nodes: Object.fromEntries(nodes), nets };
}

export function verify({ format, core: version, language: schema, terminals, vectors: cases }) {
	assert.equal(version, core);
	assert.equal(format, 1);
	assert.equal(terminals.coverage, 'examples');
	assert.deepEqual(schema, language);
	assert.deepEqual(Object.keys(terminals.byKind), Object.keys(language.components));
	for (const [kind, examples] of Object.entries(terminals.byKind)) {
		assert.deepEqual(examples.map((e) => e.options), [...probes(language.components[kind])], kind);
		for (const { options, ports } of examples) {
			const attrs = Object.entries(options).map(([k, v]) => k + '="' + v + '"').join(' ');
			const source = kind + ':X at (2000, 2000) #slate' + (attrs ? ' [' + attrs + ']' : '');
			const [component] = parseSchematic(source, { title: 'Contract', bounds: 'auto' }).components;
			assert.deepEqual(ports, enumerateComponentPorts(component).map((p) => p.id), source);
			for (const port of ports) assert.equal(canonicalPortName(component, port), port, source);
		}
	}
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
