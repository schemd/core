import { describe, expect, it } from 'vitest';

import {
	buildSchemdEbnf,
	buildSchemdGbnf,
	buildSchemdJsonSchema,
	SCHEMATIC_CONNECTION_SCHEMA,
	SCHEMATIC_CURVE_KINDS,
	SCHEMATIC_FENCE_SCHEMA,
	SCHEMATIC_GRAMMAR_VERSION,
	SCHEMATIC_LANGUAGE_DESCRIPTOR,
	SCHEMATIC_MATH_COMMANDS,
	SCHEMATIC_MATH_ESCAPES,
	SCHEMATIC_MATH_WRAPPERS,
	SCHEMATIC_PLACEMENT_SCHEMA
} from '../src/grammar.js';
import { parseSchematicFence } from '../src/parser.js';
import { mathLabelText, parseMathLabel } from '../src/math-label.js';
import { COMPONENT_KINDS, SCHEMATIC_SIGNAL_KINDS, SCHEMATIC_SIGNAL_MARKERS, SEMANTIC_COLORS, UML_RELATION_KINDS } from '../src/types.js';

describe('@schemd/core/grammar', () => {
	it('matches every built-in math symbol command against parseMathLabel', () => {
		const entries = Object.entries(SCHEMATIC_MATH_COMMANDS);
		expect(entries).toHaveLength(96);
		for (const [cmd, expected] of entries) {
			const rendered = mathLabelText(`\\${cmd}`);
			expect(rendered, `\\${cmd}`).toBe(expected);
			expect(parseMathLabel(`\\${cmd}`)[0]?.value).toBe(expected);
		}
		for (const wrapper of SCHEMATIC_MATH_WRAPPERS) {
			expect(mathLabelText(`\\${wrapper}{abc}`)).toBe('abc');
		}
		expect(SCHEMATIC_MATH_ESCAPES).toContain('\\,');
		expect(SCHEMATIC_MATH_ESCAPES).toContain('\\\\');
	});

	it('advertises the parser boundary for Markdown titles independently of JSON IR', () => {
		const title = 'a'.repeat(SCHEMATIC_FENCE_SCHEMA.attributes.title.maxLength);
		expect(parseSchematicFence('schemd title="' + title + '"')?.title).toBe(title);
		expect(() => parseSchematicFence('schemd title="' + title + 'b"')).toThrow(/titles cannot exceed/);
		expect(buildSchemdJsonSchema()).toMatchObject({
			properties: { fence: { properties: { title: { maxLength: 256 } } } }
		});
	});

	it('exposes complete frozen language metadata matching live registries', () => {
		expect(SCHEMATIC_GRAMMAR_VERSION).toBe(1);
		expect(Object.isFrozen(SCHEMATIC_LANGUAGE_DESCRIPTOR)).toBe(true);
		expect(SCHEMATIC_FENCE_SCHEMA.keyword).toBe('schemd');
		expect(SCHEMATIC_CURVE_KINDS).toEqual(['line', 'bezier', 'ortho']);
		expect(SCHEMATIC_CONNECTION_SCHEMA.signalKinds).toBe(SCHEMATIC_SIGNAL_KINDS);
		expect(SCHEMATIC_CONNECTION_SCHEMA.markers).toBe(SCHEMATIC_SIGNAL_MARKERS);
		expect(SCHEMATIC_CONNECTION_SCHEMA.relations).toBe(UML_RELATION_KINDS);
		expect(SCHEMATIC_PLACEMENT_SCHEMA.forms).toEqual(['absolute', 'relative', 'unplaced']);
		expect(Object.keys(SCHEMATIC_LANGUAGE_DESCRIPTOR.components)).toEqual([...COMPONENT_KINDS]);
		expect(SCHEMATIC_LANGUAGE_DESCRIPTOR.colors.semantic).toBe(SEMANTIC_COLORS);
		expect(JSON.parse(JSON.stringify(SCHEMATIC_LANGUAGE_DESCRIPTOR)).version).toBe(1);
	});

	it('builds deterministic EBNF and GBNF grammars containing every keyword', () => {
		const ebnf = buildSchemdEbnf();
		const gbnf = buildSchemdGbnf();
		expect(ebnf).toBe(buildSchemdEbnf());
		expect(gbnf).toBe(buildSchemdGbnf());
		expect(ebnf.endsWith('\n')).toBe(true);
		expect(gbnf.endsWith('\n')).toBe(true);
		for (const kind of COMPONENT_KINDS) {
			expect(ebnf).toContain(`"${kind}"`);
			expect(gbnf).toContain(`"${kind}"`);
		}
		for (const color of SEMANTIC_COLORS) {
			expect(ebnf).toContain(`"${color}"`);
			expect(gbnf).toContain(`"${color}"`);
		}
		for (const rel of UML_RELATION_KINDS) {
			expect(ebnf).toContain(`"${rel}"`);
			expect(gbnf).toContain(`"${rel}"`);
		}
	});

	it('builds a Draft 2020-12 JSON Schema describing the canonical IR', () => {
		const schema = buildSchemdJsonSchema() as Record<string, unknown>;
		expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
		expect(schema.title).toBe('SchemdDocumentIR');
		expect(schema.required).toEqual(['components']);
		expect(schema.additionalProperties).toBe(false);
		const defs = schema.$defs as Record<string, { required?: string[] }>;
		expect(defs.component?.required).toEqual(['kind', 'id']);
		expect(defs.connection?.required).toEqual(['from', 'to']);
		expect(defs.relation?.required).toEqual(['kind', 'ref']);
	});
});
