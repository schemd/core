import { describe, expect, test } from 'vitest';
import { renderSchematicSized } from '../src/renderer.js';
import {
	compileSchematic,
	renderSchematic,
	schematicSourceMap,
	SchematicSyntaxError,
	type CompileSchematicOptions,
	type SchematicDocument
} from '../src/index.js';

describe('compileSchematic', () => {
	test('returns one validated result with exact UTF-8 metrics', () => {
		const source = 'resistor:R1 "10 k\\Omega" at (80, 80) #amber';
		const result = compileSchematic(source, {
			bounds: { width: 320, height: 160 },
			title: 'Input Ω'
		});

		expect(result.document.components).toHaveLength(1);
		expect(result.svg).toContain('<svg');
		expect(result.metrics).toEqual({
			sourceCharacters: source.length,
			components: 1,
			connections: 0,
			svgBytes: new TextEncoder().encode(result.svg).byteLength
		});
	});

	test('render: false skips SVG serialization while preserving document, sheet, sourceMap, placements, and routing', () => {
		const source = [
			'source:V1 "5 V" at (80, 120) #blue [type=battery]',
			'resistor:R1 "1 k\\Omega" right-of V1 by 60 #amber',
			'V1.positive -> R1.in #blue [ortho]'
		].join('\n');
		for (const options of [
			{ bounds: 'auto' as const, title: 'Auto non-SVG', labels: 'value' as const, standard: 'iec' as const },
			{ bounds: { width: 420, height: 240 }, title: 'Fixed non-SVG' }
		]) {
			const full = compileSchematic(source, options);
			const fast = compileSchematic(source, { ...options, render: false });
			expect(fast.svg).toBe('');
			expect(fast.metrics).toEqual({
				sourceCharacters: source.length,
				components: full.metrics.components,
				connections: full.metrics.connections,
				svgBytes: 0
			});
			expect(fast.document).toEqual(full.document);
			expect(fast.sheet).toEqual(full.sheet);
			expect(fast.sourceMap).toEqual(full.sourceMap);
			expect(fast.placements).toEqual(full.placements);
			expect(fast.routing).toEqual(full.routing);
		}
	});

	test('render: false preserves syntax, overlap and bounds diagnostics', () => {
		expect(() => compileSchematic('// comment\n???', { title: 'Invalid', render: false })).toThrow(
			expect.objectContaining({ code: 'syntax', line: 2 })
		);
		expect(() =>
			compileSchematic('resistor:R1 "1k" at (100, 100) #amber\nresistor:R2 "1k" at (110, 100) #amber', {
				bounds: 'auto',
				title: 'Overlap',
				render: false
			})
		).toThrow(/overlaps/);
		expect(() =>
			compileSchematic('resistor:R1 "1k" at (500, 100) #amber', {
				bounds: { width: 200, height: 200 },
				title: 'Bounds',
				render: false
			})
		).toThrow(/outside the declared/);
	});

	test('non-boolean render is an option error', () => {
		expect(() =>
			compileSchematic('resistor:R1 "1k" at (100, 100) #amber', {
				bounds: 'auto',
				title: 'Bad render flag',
				render: 'false' as unknown as boolean
			})
		).toThrow(expect.objectContaining({ code: 'option', message: 'Compile render must be a boolean.' }));
	});

	const part = 'resistor:R1 "1k" at (100, 100) #amber';
	test.each([
		{ idPrefix: 'x'.repeat(129) },
		{ description: 'x'.repeat(2049) },
		{ mode: 'invalid' },
		{ standalone: 'yes' },
		{ semanticHooks: ['unknown'] },
		{ palette: { amber: 'invalid' } }
	])('both compile paths reject invalid renderer options %o', (invalid) => {
		const options = { title: 'Invalid', ...invalid } as CompileSchematicOptions;
		const failure = (render: boolean) => {
			try {
				compileSchematic(part, { ...options, render });
			} catch (error) {
				if (!(error instanceof SchematicSyntaxError)) throw error;
				return { message: error.message, code: error.code, line: error.line };
			}
			throw new Error('Invalid options were accepted');
		};
		expect(failure(false)).toEqual(failure(true));
	});

	test('non-SVG compilation validates the byte limit but charges no output', () => {
		const options = { title: 'Small budget', limits: { svgOutputBytes: 1 } };
		expect(() => compileSchematic(part, options)).toThrow(/output limit/);
		expect(compileSchematic(part, { ...options, render: false }).metrics.svgBytes).toBe(0);
		expect(() => compileSchematic(part, { ...options, render: false, limits: { svgOutputBytes: -1 } })).toThrow(SchematicSyntaxError);
	});

	test('only the compiler accepts the render flag, even for untyped callers', () => {
		const options = { title: 'Later', render: false };
		const { document } = compileSchematic(part, options);
		for (const draw of [renderSchematic, renderSchematicSized]) {
			expect(() => draw(document, options)).toThrow(expect.objectContaining({ code: 'option' }));
		}
		expect(renderSchematic(document, { title: options.title })).toBe(compileSchematic(part, { title: options.title }).svg);
	});

	test('render: true matches omitting render', () => {
		const source = 'resistor:R1 "10 k\\Omega" at (80, 80) #amber';
		const a = compileSchematic(source, { bounds: 'auto', title: 'Explicit' });
		const b = compileSchematic(source, { bounds: 'auto', title: 'Explicit', render: true });
		expect(b).toEqual(a);
	});
});

const SOURCE_MAP_PROGRAM = `// header comment
port:A "A" at (60, 90) #blue

resistor:R1 "R" at (300, 90) #amber
A.out -> R1.in #blue [line]`;

const SOURCE_MAP_BOUNDS = { width: 420, height: 180 };

describe('source map', () => {
	test('records one-based declaration lines for nodes and wires in source order', () => {
		const result = compileSchematic(SOURCE_MAP_PROGRAM, {
			bounds: SOURCE_MAP_BOUNDS,
			title: 'Source map',
			mode: 'full'
		});

		expect(result.sourceMap.nodes).toEqual([
			{ id: 'A', line: 2 },
			{ id: 'R1', line: 4 }
		]);
		expect(result.sourceMap.wires).toEqual([
			{ source: 'A.out', target: 'R1.in', line: 5, netId: '$1' }
		]);
	});

	test('full mode emits data-source-line on node and wire groups', () => {
		const result = compileSchematic(SOURCE_MAP_PROGRAM, {
			bounds: SOURCE_MAP_BOUNDS,
			title: 'Source map',
			mode: 'full'
		});

		expect(result.svg).toContain('data-node-id="A" data-node-kind="port"');
		expect(result.svg).toContain('data-source-line="2"'); /* port A */
		expect(result.svg).toContain('data-source-line="4"'); /* resistor R1 */
		expect(result.svg).toContain('data-wire-source="A.out" data-wire-target="R1.in"');
		expect(result.svg).toContain('data-source-line="5"'); /* the connection */
	});

	test('non-full modes omit data-source-line but still expose the source map', () => {
		const result = compileSchematic(SOURCE_MAP_PROGRAM, {
			bounds: SOURCE_MAP_BOUNDS,
			title: 'Source map',
			mode: 'default'
		});

		expect(result.svg).not.toContain('data-source-line');
		expect(result.sourceMap.nodes).toHaveLength(2);
		expect(result.sourceMap.wires).toHaveLength(1);
	});

	test('the standalone helper matches the compilation source map', () => {
		const result = compileSchematic(SOURCE_MAP_PROGRAM, {
			bounds: SOURCE_MAP_BOUNDS,
			title: 'Source map'
		});

		expect(schematicSourceMap(result.document)).toEqual(result.sourceMap);
	});

	test('rejects forged documents at the standalone source-map boundary', () => {
		expect(() =>
			schematicSourceMap({
				components: [],
				connections: []
			} as SchematicDocument)
		).toThrow(/immutable document returned by parseSchematic/);
	});
});
