import { describe, expect, test } from 'vitest';

import {
	compileSchematic,
	parseSchematic,
	parseSchematicFence,
	renderSchematic,
	resolvePortPoint,
	SCHEMATIC_PALETTES,
	SCHEMATIC_STANDARDS,
	SWITCH_TYPES
} from '../src/index.js';
import { parseSchematicSvg } from '../src/decompile.js';
import { formatComponentDeclaration, formatSchematicDocument } from '../src/format.js';
import { buildSchemdEbnf, buildSchemdJsonSchema, SCHEMATIC_FENCE_SCHEMA } from '../src/grammar.js';
import { assembleSimple, routeWires } from '../src/route.js';
import { describeComponentPorts, SCHEMATIC_COMPONENT_SCHEMAS } from '../src/schema.js';
import { colorAttributes } from '../src/symbols/common.js';

describe('1.7.0 drafting standards (IEC resistors and sheet-level standard)', () => {
	test('parses and validates standard in fences and compiler options', () => {
		expect(SCHEMATIC_STANDARDS).toEqual(['ieee', 'iec']);
		expect(parseSchematicFence('schemd standard="iec"')).toEqual({
			bounds: 'auto',
			title: 'Engineering schematic',
			standard: 'iec'
		});
		expect(parseSchematicFence('schemd bounds="400x200" title="EU" labels="value" standard="ieee"')).toEqual({
			bounds: { width: 400, height: 200 },
			title: 'EU',
			labels: 'value',
			standard: 'ieee'
		});
		// Fence attributes are accepted in any order matching the published EBNF.
		expect(parseSchematicFence('schemd standard="iec" labels="value"')).toEqual({
			bounds: 'auto',
			title: 'Engineering schematic',
			labels: 'value',
			standard: 'iec'
		});
		expect(parseSchematicFence('schemd standard="iec" title="EU" bounds="400x200" labels="id"')).toEqual({
			bounds: { width: 400, height: 200 },
			title: 'EU',
			labels: 'id',
			standard: 'iec'
		});
		expect(parseSchematicFence('schemd title="A" bounds="auto"')).toEqual({
			bounds: 'auto',
			title: 'A'
		});
		expect(() => parseSchematicFence('schemd standard="iec" standard="ieee"')).toThrow(/Fence attribute standard is set twice/);
		expect(() => parseSchematicFence('schemd bounds="auto" bounds="400x200"')).toThrow(/Fence attribute bounds is set twice/);
		expect(() => parseSchematicFence('schemd standard="ansi"')).toThrow(/Schematic standard must be one of: ieee, iec/);
		expect(() =>
			parseSchematic('resistor:R1 "10k" at (120, 120) #amber', {
				title: 'Bad',
				standard: 'din' as unknown as 'iec'
			})
		).toThrow(/Schematic standard must be one of: ieee, iec/);
	});

	test('draws IEC rectangular resistors and supports per-part overrides without cache cross-talk', () => {
		const src = 'resistor:R1 "10 k\\Omega" at (140, 120) #amber';
		const ieee1 = compileSchematic(src, { title: 'IEEE', standard: 'ieee', idPrefix: 's' });
		const iec = compileSchematic(src, { title: 'IEC', standard: 'iec', idPrefix: 's' });
		const ieee2 = compileSchematic(src, { title: 'IEEE', standard: 'ieee', idPrefix: 's' });

		expect(ieee1.svg).toContain('L -20 -12 L -10 12');
		expect(ieee1.svg).not.toContain('rect class="schematic-token"');
		expect(iec.svg).toContain('<rect ');
		expect(iec.svg).toContain('width="52" height="20"');
		expect(iec.svg).toContain('id="s-symbol-resistor-iec"');
		expect(iec.svg).not.toContain('L -20 -12');
		expect(ieee2.svg).toBe(ieee1.svg);

		const mixed = compileSchematic(
			[
				'resistor:R1 "10k" at (140, 120) #amber',
				'resistor:R2 "20k" at (320, 120) #amber [standard=ieee]',
				'resistor:R3 "5k" at (500, 120) #amber [type=potentiometer]',
				'and:G1 "AND" at (140, 260) #blue',
				'and:G2 "AND2" at (320, 260) #blue [standard=ieee]'
			].join('\n'),
			{ title: 'Mixed IEC', standard: 'iec', idPrefix: 'm' }
		);
		expect(mixed.svg).toContain('id="m-symbol-resistor-iec"');
		expect(mixed.svg).toContain('id="m-symbol-resistor"');
		expect(mixed.svg).toContain('id="m-symbol-resistor-potentiometer-iec"');
		expect(mixed.svg).toContain('M 0 28 V 10');
		expect(mixed.svg).toContain('&amp;');
		expect(mixed.svg).toContain('A 32 24');
		expect(mixed.document.components[0]).toMatchObject({ id: 'R1', standard: 'iec' });
		expect(mixed.document.components[1]).toMatchObject({ id: 'R2', standard: 'ieee' });
		expect(mixed.document.components[3]).toMatchObject({ id: 'G1', standard: 'iec' });
		expect(mixed.document.components[4]).toMatchObject({ id: 'G2', standard: 'ieee' });

		expect(() =>
			parseSchematic('capacitor:C1 "1u" at (120, 120) #cyan [standard=iec]', { title: 'Cap' })
		).toThrow(/Option standard is not supported/);
	});

	test('exposes resistor standard across schema, grammar, and canonical formatter', () => {
		expect(SCHEMATIC_COMPONENT_SCHEMAS.resistor.options.some((o) => o.name === 'standard')).toBe(true);
		expect(describeComponentPorts('resistor', { standard: 'iec' })).toEqual(['in', 'out']);
		expect(SCHEMATIC_FENCE_SCHEMA.attributes.standard.values).toEqual(['ieee', 'iec']);
		expect(buildSchemdEbnf()).toContain('"standard=\\""');
		const jsonSchema = buildSchemdJsonSchema() as { properties: { fence: { properties: Record<string, unknown> } } };
		expect(jsonSchema.properties.fence.properties.standard).toBeDefined();

		const doc = parseSchematic(
			'resistor:R1 "10k" at (120, 120) #amber [standard=iec]\nresistor:R2 "20k" at (300, 120) #amber [standard=ieee]',
			{ title: 'Fmt' }
		);
		const formatted = formatSchematicDocument(doc);
		expect(formatted).toContain('resistor:R1 "10k" at (120, 120) #amber [standard=iec]');
		expect(formatted).toContain('resistor:R2 "20k" at (300, 120) #amber\n'.trim());
		expect(formatted).not.toContain('standard=ieee');
	});
});

describe('1.7.0 switch and push-button states', () => {
	test('renders distinct glyphs for spst, spst-closed, pushbutton, and pushbutton-nc with identical ports', () => {
		expect(SWITCH_TYPES).toEqual(['spst', 'spst-closed', 'spdt', 'pushbutton', 'pushbutton-nc', 'relay']);
		const seen = new Set<string>();
		for (const type of ['spst', 'spst-closed', 'pushbutton', 'pushbutton-nc'] as const) {
			const res = compileSchematic(`switch:S1 "${type}" at (160, 120) #slate [type=${type}]`, {
				title: type,
				idPrefix: 'sw'
			});
			const part = res.document.components[0]!;
			expect(resolvePortPoint(part, 'in')).toEqual({ x: 118, y: 120 });
			expect(resolvePortPoint(part, 'out')).toEqual({ x: 202, y: 120 });
			const path = /<g id="sw-symbol-switch-[^"]+">([\s\S]*?)<\/g>/.exec(res.svg)?.[1];
			expect(path).toBeDefined();
			seen.add(path!);
		}
		expect(seen.size).toBe(4);
	});
});

describe('1.7.0 standalone SVG, custom description, and CSP-safe palettes', () => {
	const circuit = [
		'source:V1 "5 V" at (100, 140) #blue [type=voltage-dc]',
		'resistor:R1 "1 k\\Omega" at (280, 140) #amber [standard=iec label-pos=top]',
		'diode:D1 "LED" at (460, 140) #rose [type=led label-pos=right]',
		'meter:M1 "A" at (640, 140) #emerald [type=ammeter]',
		'qgate:Q1 "U" at (100, 290) #ff3366 [parameter="\\theta"]',
		'V1.positive -> R1.in #blue [ortho]',
		'R1.out -> D1.anode #amber [ortho]',
		'D1.cathode -> M1.in #rose [ortho]'
	].join('\n');

	test('emits bare <svg> when standalone is true and customizes <desc>', () => {
		const res = compileSchematic(circuit, {
			title: 'Circuito LED',
			standalone: true,
			description: 'Fuente de 5 V & resistencia de 1 kΩ <serie>',
			idPrefix: 'exe'
		});
		expect(res.svg.startsWith('<svg ')).toBe(true);
		expect(res.svg.endsWith('</svg>')).toBe(true);
		expect(res.svg).not.toContain('<figure');
		expect(res.svg).not.toContain('<figcaption');
		expect(res.svg).toContain('<desc id="exe-description">Fuente de 5 V &amp; resistencia de 1 kΩ &lt;serie&gt;</desc>');

		expect(() => compileSchematic(circuit, { title: 'T', standalone: 'yes' as unknown as boolean })).toThrow(
			/Render standalone must be a boolean/
		);
		expect(() => compileSchematic(circuit, { title: 'T', description: 42 as unknown as string })).toThrow(
			/Render description must be a string/
		);
		expect(() => compileSchematic(circuit, { title: 'T', description: 'a'.repeat(2049) })).toThrow(
			/Render description must be a string/
		);
	});

	test('renders self-contained CSP-safe SVGs with light, dark, and custom palettes', () => {
		expect(SCHEMATIC_PALETTES).toEqual(['light', 'dark']);
		for (const preset of SCHEMATIC_PALETTES) {
			const res = compileSchematic(circuit, {
				title: `Preset ${preset}`,
				standalone: true,
				palette: preset,
				idPrefix: preset
			});
			expect(res.svg).not.toContain('style=');
			expect(res.svg).not.toContain('<style');
			expect(res.svg).toContain('color="');
			expect(res.svg).toContain('fill="#');
			expect(res.svg).toContain('text-anchor="start"');
		}

		// Custom palette with transparent surface (surface omitted) and fallback ink omitted.
		const custom = compileSchematic(
			'resistor:R1 "10k" at (120, 120) #amber\ndiode:D1 "D" at (300, 120) #rose\ndiode:D2 "D2" at (480, 120) #teal\nR1.out -> D1.anode #0055aa [ortho]',
			{
				title: 'Custom',
				mode: 'embedded-css',
				palette: { amber: '#c2410c', rose: 'rgb(225, 29, 72)' },
				idPrefix: 'cust'
			}
		);
		expect(custom.svg).toContain('color="#c2410c"');
		expect(custom.svg).toContain('color="rgb(225 29 72)"');
		expect(custom.svg).toContain('color="#0055aa"');
		expect(custom.svg).toContain(':not([text-anchor]){text-anchor:middle}');
		expect(custom.svg).toContain('<rect class="schematic-surface"');

		// Custom palette with explicit surface overrides CSS surface in full mode.
		const customFull = compileSchematic(circuit, {
			title: 'Custom Full',
			mode: 'full',
			palette: { surface: '#ffffff', ink: '#111111', amber: '#aa5500' },
			idPrefix: 'cf'
		});
		expect(customFull.svg).toContain('fill="#ffffff"');
		expect(customFull.svg).toContain('color="#111111"');
		expect(customFull.svg).toContain('color="#aa5500"');

		// Active palette resets even when rendering aborts on svgOutputBytes limit.
		const doc = parseSchematic('resistor:R1 "10k" at (120, 120) #amber', { title: 'Limit' });
		expect(() => renderSchematic(doc, { title: 'Limit', palette: 'dark', limits: { svgOutputBytes: 64 } })).toThrow(
			/byte output limit/
		);
		const after = renderSchematic(doc, { title: 'After' });
		expect(after).toContain('style="stroke:var(--schematic-vector,currentColor)"');
		expect(after).not.toContain('color="#f2b558"');

		// Invalid palette values are rejected cleanly.
		for (const bad of ['neon', 123, [], null]) {
			expect(() => compileSchematic(circuit, { title: 'Bad', palette: bad as unknown as 'light' })).toThrow(
				/Render palette must be 'light', 'dark', or a color map/
			);
		}
		for (const badEntry of [{ amber: 42 }, { amber: 'amber' }, { amber: 'custom-alias' }]) {
			expect(() =>
				compileSchematic(circuit, { title: 'Bad', palette: badEntry as unknown as Record<string, string> })
			).toThrow(/Render palette entry amber must be a CSS color string/);
		}
		expect(() => compileSchematic(circuit, { title: 'Bad', palette: { amber: 'url(javascript:alert(1))' } })).toThrow(
			/Unsafe or unsupported color expression/
		);
	});

	test('preserves explicit standard=ieee overrides when formatting under an IEC fence', () => {
		const opts = { title: 'Mixed', standard: 'iec' } as const;
		const src = [
			'resistor:R1 "10k" at (120, 120) #amber [standard=ieee]',
			'resistor:R2 "20k" at (320, 120) #amber',
			'capacitor:C1 "10uF" at (520, 120) #cyan',
			'and:G1 "AND" at (120, 260) #blue [standard=ieee]',
			'and:G2 "IEC" at (320, 260) #blue'
		].join('\n');
		const before = compileSchematic(src, opts);
		const formatted = formatSchematicDocument(before.document);
		expect(formatted).toContain('resistor:R1 "10k" at (120, 120) #amber [standard=ieee]');
		expect(formatted).toContain('resistor:R2 "20k" at (320, 120) #amber\n');
		expect(formatted).toContain('capacitor:C1 "10uF" at (520, 120) #cyan\n');
		expect(formatted).toContain('and:G1 "AND" at (120, 260) #blue [standard=ieee]');
		expect(formatted).toContain('and:G2 "IEC" at (320, 260) #blue\n');
		const after = compileSchematic(formatted, opts);
		expect(after.svg).toBe(before.svg);
		// Explicit options override document metadata in formatSchematicDocument and formatComponentDeclaration.
		expect(formatSchematicDocument(before.document, { standard: 'ieee' })).toContain('resistor:R2 "20k" at (320, 120) #amber [standard=iec]');
		expect(formatComponentDeclaration(before.document.components[0]!, { standard: 'iec' })).toContain('standard=ieee');

		// Web Worker structuredClone and JSON round-trips preserve sheet standard on the document.
		const cloned = structuredClone(before);
		const clonedFormatted = formatSchematicDocument(cloned.document);
		expect(compileSchematic(clonedFormatted, opts).svg).toBe(before.svg);
		const jsonCloned = JSON.parse(JSON.stringify(before)) as typeof before;
		expect(compileSchematic(formatSchematicDocument(jsonCloned.document), opts).svg).toBe(before.svg);

		// Unary callback signatures remain valid with Array.prototype.map at both type and runtime level.
		const mappedComps: string[] = before.document.components.map(formatComponentDeclaration);
		expect(mappedComps).toHaveLength(5);
		expect(mappedComps[1]).toContain('standard=iec');
		const mappedDocs: string[] = [before.document].map(formatSchematicDocument);
		expect(mappedDocs[0]).toBe(formatted);
	});

	test('recovers literal, semantic, and alias colors from full-mode SVGs without neighbor or label bleed', () => {
		const src = [
			'resistor:R1 "10k" at (120, 120) #ff3366',
			'resistor:R2 at (320, 120) #blue',
			'resistor:R3 at (520, 120) #brand',
			'and:G1 "schematic-color--brand" at (120, 280) #00aa55',
			'R1.out -> R2.in #123456 [ortho label="schematic-color--brand"]',
			'R2.out -> R3.in #amber [ortho]'
		].join('\n');
		const compiled = compileSchematic(src, { title: 'T', mode: 'full', palette: 'dark' });
		const recovered = parseSchematicSvg(compiled.svg);
		expect(recovered.components.map((c) => c.color)).toEqual([
			{ kind: 'css', value: '#ff3366' },
			{ kind: 'token', value: 'blue' },
			{ kind: 'alias', value: 'brand' },
			{ kind: 'css', value: '#00aa55' }
		]);
		expect(recovered.connections.map((c) => c.color)).toEqual([
			{ kind: 'css', value: '#123456' },
			{ kind: 'token', value: 'amber' }
		]);

		// Selective semanticHooks: ['nodes'] with neighboring #ff3366 and #brand must not bleed across groups.
		const two = 'resistor:R1 at (120, 120) #ff3366\nresistor:R2 at (320, 120) #brand';
		for (const semanticHooks of [['nodes'], ['nodes', 'ports'], ['nodes', 'wires'], ['nodes', 'ports', 'wires']] as const) {
			const out = compileSchematic(two, { title: 'T', mode: 'full', palette: 'dark', semanticHooks });
			expect(parseSchematicSvg(out.svg).components.map((c) => c.color.value)).toEqual(['#ff3366', 'brand']);
		}

		// A literal label containing class-like tokens must not shadow the component's own color.
		for (const palette of [undefined, 'dark'] as const) {
			const spoof = compileSchematic('resistor:R1 "schematic-color--brand" at (120, 120) #ff3366', {
				title: 'T',
				mode: 'full',
				...(palette === undefined ? {} : { palette })
			});
			expect(parseSchematicSvg(spoof.svg).components[0]?.color).toEqual({ kind: 'css', value: '#ff3366' });
		}

		// Tampered, missing, non-CSS, and malformed SVG markup degrade safely to slate in linear time.
		const tamperedUnsafe = compiled.svg.replaceAll('color="#ff3366"', 'color="url(javascript:alert(1))"');
		expect(parseSchematicSvg(tamperedUnsafe).components[0]?.color).toEqual({ kind: 'token', value: 'slate' });
		const tamperedToken = compiled.svg.replaceAll('color="#ff3366"', 'color="blue"');
		expect(parseSchematicSvg(tamperedToken).components[0]?.color).toEqual({ kind: 'token', value: 'slate' });
		const tamperedMissing = compiled.svg.replaceAll(' color="#ff3366"', '');
		expect(parseSchematicSvg(tamperedMissing).components[0]?.color).toEqual({ kind: 'token', value: 'slate' });

		// Malformed markup edge cases: missing '>', unclosed '</g>', non-group '<glow/>', unclosed inner tag, empty/bad styles, invalid alias, no token tag.
		const malformed = [
			'<g class="schematic-component" data-node-id="A" data-node-kind="resistor" data-node-label="" data-source-line="1" transform="translate(10 20)">',
			'<glyph /><path class="schematic-token schematic-color--bad! schematic-token--custom" style="color:red" /></g>',
			'<g class="schematic-component" data-node-id="B" data-node-kind="resistor" data-node-label="" data-source-line="2" transform="translate(20 20)">',
			'<path class="schematic-token schematic-token--custom" style="--schematic-vector: ; color:red" /></g>',
			'<g class="schematic-component" data-node-id="D" data-node-kind="resistor" data-node-label="" data-source-line="3" transform="translate(40 20)">plain text</g>',
			'<g class="schematic-component" data-node-id="C" data-node-kind="resistor" data-node-label="" data-source-line="4" transform="translate(30 20)">',
			'<path class="schematic-token schematic-token--custom" style="--schematic-vector: #123456; color:red" /></g>',
			'<g class="schematic-component" data-node-id="E" data-node-kind="resistor" data-node-label="" data-source-line="5" transform="translate(50 20)"><path unclosed',
			'<g class="schematic-component" data-node-id="F" data-node-kind="resistor" data-node-label="" data-source-line="6" transform="translate(60 20)"'
		].join('');
		const parsedMalformed = parseSchematicSvg(malformed);
		expect(parsedMalformed.components.map((c) => [c.id, c.color])).toEqual([
			['A', { kind: 'token', value: 'slate' }],
			['B', { kind: 'token', value: 'slate' }],
			['D', { kind: 'token', value: 'slate' }],
			['C', { kind: 'css', value: '#123456' }],
			['E', { kind: 'token', value: 'slate' }]
		]);

		// Balanced nested <g> groups must stay inside the enclosing component without stopping at inner </g>.
		const balancedNested =
			'<g class="schematic-component" data-node-id="N1" data-node-kind="resistor" data-node-label="" data-source-line="1" transform="translate(10 10)">' +
			'<g></g><path class="schematic-token schematic-token--blue" /></g>' +
			'<g class="schematic-component" data-node-id="N2" data-node-kind="resistor" data-node-label="" data-source-line="2" transform="translate(110 10)">' +
			'<use class="schematic-token schematic-token--cyan" /></g>';
		expect(parseSchematicSvg(balancedNested).components.map((c) => c.color.value)).toEqual(['blue', 'cyan']);
		const deepBalanced =
			'<g class="schematic-component" data-node-id="D1" data-node-kind="resistor" data-node-label="" data-source-line="1" transform="translate(10 10)">' +
			'<g>'.repeat(500) +
			'</g>'.repeat(500) +
			'<path class="schematic-token schematic-token--blue" /></g>' +
			'<g class="schematic-component" data-node-id="D2" data-node-kind="resistor" data-node-label="" data-source-line="2" transform="translate(110 10)">' +
			'<use class="schematic-token schematic-token--cyan" /></g>';
		expect(parseSchematicSvg(deepBalanced).components.map((c) => c.color.value)).toEqual(['blue', 'cyan']);

		// Apostrophes (&#39; emitted by escapeXml, plus &apos;) and &amp;lt; decode in a single pass.
		const apostropheSvg = compileSchematic('resistor:R1 "V\' & <1>" at (120, 120) #amber', {
			title: 'T',
			mode: 'full'
		}).svg;
		expect(parseSchematicSvg(apostropheSvg).components[0]?.label).toBe("V' & <1>");
		const literalEntitySvg =
			'<g class="schematic-component" data-node-id="E1" data-node-kind="resistor" data-node-label="a&apos;b &amp;lt;" data-source-line="1" transform="translate(10 10)">' +
			'<use class="schematic-token schematic-token--amber" /></g>';
		expect(parseSchematicSvg(literalEntitySvg).components[0]?.label).toBe("a'b &lt;");

		// Adversarial CodeQL witness and deeply nested unclosed <g> inputs must scan without rescanning stalls.
		const hostile =
			'<g class="schematic-component" data-node-id="X" data-node-kind="resistor" data-node-label="" data-source-line="1" transform="translate(10 10)">' +
			'<use class="' +
			'schematic-token--custom '.repeat(2000) +
			'" /></g>';
		const t0 = performance.now();
		expect(parseSchematicSvg(hostile).components[0]?.color).toEqual({ kind: 'token', value: 'slate' });
		const deepGroups =
			'<g class="schematic-component" data-node-id="Y" data-node-kind="resistor" data-node-label="" data-source-line="1" transform="translate(10 10)">' +
			'<g>'.repeat(5000) +
			'</g>';
		expect(parseSchematicSvg(deepGroups).components[0]?.color).toEqual({ kind: 'token', value: 'slate' });
		expect(performance.now() - t0).toBeLessThan(100);

		// Open markers live on schematic-marker-carrier; malformed marker URLs degrade safely to 'none'.
		const openMarkers = compileSchematic(
			'port:A at (80, 100) #blue\nport:B at (320, 100) #blue [orientation=left]\nA.out -> B.in #blue [line marker-start=open-arrow marker-end=triangle]',
			{ title: 'Open', mode: 'full', palette: 'dark' }
		);
		expect(parseSchematicSvg(openMarkers.svg).connections[0]).toMatchObject({
			markerStart: 'open-arrow',
			markerEnd: 'triangle'
		});
		const badMarkers =
			'<g class="schematic-component" data-node-id="A" data-node-kind="port" data-node-label="" data-source-line="1" transform="translate(10 10)"><use class="schematic-token schematic-token--blue" /></g>' +
			'<g class="schematic-wire" data-wire-source="A.out" data-wire-target="B.in" data-source-line="2"><path class="schematic-token schematic-token--blue schematic-trace" d="M 0 0 L 10 0" marker-start="bad" marker-end="url(#unclosed" /></g>' +
			'<g class="schematic-wire" data-wire-source="A.out" data-wire-target="B.in" data-source-line="3"><path class="schematic-token schematic-token--blue schematic-trace" d="M 0 0 L 10 0" marker-start="url(#x-marker-123)" marker-end="url(#nope)" /></g>';
		expect(parseSchematicSvg(badMarkers).connections.map((w) => [w.markerStart, w.markerEnd])).toEqual([
			['none', 'none'],
			['none', 'none']
		]);
	});

	test('counts standalone UTF-8 title bytes accurately, paints internal text fills, and avoids sigHash collisions', () => {
		const src = 'resistor:R1 "10k" at (120, 120) #amber';
		for (const title of ['電源', '⚡\u{1F50B}']) {
			for (const standalone of [true, false]) {
				const out = compileSchematic(src, { title, standalone, palette: 'dark' });
				const actualBytes = new TextEncoder().encode(out.svg).byteLength;
				expect(out.metrics.svgBytes).toBe(actualBytes);
				expect(compileSchematic(src, { title, standalone, palette: 'dark', limits: { svgOutputBytes: actualBytes } }).svg).toBe(out.svg);
				expect(() =>
					compileSchematic(src, { title, standalone, palette: 'dark', limits: { svgOutputBytes: actualBytes - 1 } })
				).toThrow(/byte output limit/);
			}
		}

		// Standalone internal markings (meters, mux, motor, controlled) must set fill="currentColor" stroke="none".
		const markings = compileSchematic(
			'meter:M1 at (100, 120) #blue [type=ammeter]\nmeter:M2 at (300, 120) #amber [type=voltmeter]\nmux:X1 at (500, 120) #cyan',
			{ title: 'T', standalone: true, palette: 'dark' }
		);
		expect(markings.svg).toMatch(/<g class="[^"]*" color="#7aa8ff"><text class="schematic-gate-symbol" fill="currentColor" stroke="none"/);
		expect(markings.svg).toMatch(/<g class="[^"]*" color="#f2b558"><text class="schematic-gate-symbol" fill="currentColor" stroke="none"/);
		expect(markings.svg).toMatch(/<g class="[^"]*" color="#57d7c4"><text class="schematic-gate-symbol" fill="currentColor" stroke="none"/);

		// Delimiter-bearing titles/descriptions and omitted fields must never collide on default IDs.
		const descId = (svg: string) => svg.match(/<desc id="([^"]+)"/)?.[1];
		const idFirst = descId(compileSchematic(src, { title: 'T', standalone: true, description: 'First' }).svg);
		const idSecond = descId(compileSchematic(src, { title: 'T', standalone: true, description: 'Second' }).svg);
		const idPlain = descId(compileSchematic(src, { title: 'T', standalone: true }).svg);
		const idEmptyDesc = descId(compileSchematic(src, { title: 'T', standalone: true, description: '' }).svg);
		const idColonA = descId(compileSchematic(src, { title: 'T', standalone: true, description: 'AC:in' }).svg);
		const idColonB = descId(compileSchematic(src, { title: 'T:AC', standalone: true, description: 'in' }).svg);
		const fixed = { bounds: { width: 400, height: 300 }, title: 'T', standalone: true } as const;
		const idDescNone = descId(compileSchematic(src, { ...fixed, description: 'none' }).svg);
		const idLabelsNone = descId(compileSchematic(src, { ...fixed, labels: 'none' }).svg);
		expect(new Set([idFirst, idSecond, idPlain, idEmptyDesc, idColonA, idColonB]).size).toBe(6);
		expect(idDescNone).not.toBe(idLabelsNone);
	});

	test('enforces full potentiometer extents in all orientations and ignores Object.prototype keys in palettes', () => {
		// Potentiometer stem reaches 28 units from centre: fails at y=80 in 200x100 (80 + 28 = 108 > 100), fits at y=72.
		for (const standard of ['iec', 'ieee'] as const) {
			expect(() =>
				compileSchematic('resistor:R1 at (100, 80) #blue [type=potentiometer]', {
					title: 'T',
					bounds: { width: 200, height: 100 },
					labels: 'none',
					standard
				})
			).toThrow(/geometry exceeds the declared 200x100 bounds/);
			expect(
				compileSchematic('resistor:R1 at (100, 72) #blue [type=potentiometer]', {
					title: 'T',
					bounds: { width: 200, height: 100 },
					labels: 'none',
					standard
				}).svg
			).toContain(standard === 'iec' ? 'M 0 28 V 10' : 'M 10 28 V 12');
			// Rotated orientations (down/up) swap extents to [28, 42]: fails at x=80 in 100x200, fits at x=72.
			for (const orientation of ['down', 'up'] as const) {
				expect(() =>
					compileSchematic(`resistor:R1 at (80, 100) #blue [type=potentiometer orientation=${orientation}]`, {
						title: 'T',
						bounds: { width: 100, height: 200 },
						labels: 'none',
						standard
					})
				).toThrow(/geometry exceeds the declared 100x200 bounds/);
					expect(
						compileSchematic(`resistor:R1 at (72, 100) #blue [type=potentiometer orientation=${orientation}]`, {
							title: 'T',
							bounds: { width: 100, height: 200 },
							labels: 'none',
							standard
						}).svg
					).toContain(standard === 'iec' ? 'M 0 28 V 10' : 'M 10 28 V 12');
				}
			}

		// Every passive and diode variant with drawn geometry past ±18 / ±20 reports its full vertical extent.
		for (const [decl, ey] of [
			['resistor:R1 at (100, Y) #blue [type=thermistor]', 19],
			['resistor:R1 at (100, Y) #blue [type=variable]', 20],
			['resistor:R1 at (100, Y) #blue [type=rheostat]', 20],
			['resistor:R1 at (100, Y) #blue [type=ldr]', 27],
			['capacitor:C1 at (100, Y) #blue [type=variable]', 20],
			['inductor:L1 at (100, Y) #blue [type=coupled]', 24],
			['inductor:L1 at (100, Y) #blue [type=transformer]', 24],
			['diode:D1 at (100, Y) #blue [type=scr]', 22],
			['diode:D1 at (100, Y) #blue [type=triac]', 25]
		] as const) {
			const bounds = { width: 200, height: 100 };
			expect(() => compileSchematic(decl.replace('Y', String(100 - ey + 1)), { title: 'T', bounds, labels: 'none' }), decl).toThrow(
				/geometry exceeds the declared 200x100 bounds/
			);
			expect(compileSchematic(decl.replace('Y', String(100 - ey)), { title: 'T', bounds, labels: 'none' }).svg, decl).toContain('<svg');
		}

		// Prototype keys like #constructor or #toString must never leak inherited Object.prototype properties.
		const protoDark = compileSchematic('resistor:R1 "10k" at (120, 120) #constructor', { title: 'Proto', palette: 'dark' });
		expect(protoDark.svg).not.toContain('function Object');
		expect(protoDark.svg).toContain('color="#dbe4ec"');
		const protoCustom = compileSchematic(
			'source:V1 "5V" at (120, 120) #toString [type=voltage-dc]\nmeter:M1 "V" at (300, 120) #constructor [type=voltmeter]\nhadamard:H1 at (480, 120) #amber\ncontrolled:CU1 at (660, 120) #amber [operator="Z"]\nadder:AD1 at (840, 120) #amber',
			{ title: 'Inner', palette: { amber: '#c2410c' } }
		);
		expect(protoCustom.svg).not.toContain('function toString');
		expect(protoCustom.svg).not.toContain('function Object');
		expect(protoCustom.svg).toContain('color="#c2410c"');
		// Even if colorAttributes receives a plain object directly, own-property lookup blocks Object.prototype keys.
		expect(colorAttributes({ kind: 'alias', value: 'constructor' }, '', { amber: '#c2410c' })).not.toContain('color=');
	});

	test('refuses routes whose stubs or paths self-intersect (issue #30, x=126/127/128 both directions)', () => {
		const fence = parseSchematicFence('schemd bounds="auto" title="Converted CircuiTikZ circuit"')!;
		for (const x of [126, 127, 128]) {
			for (const wire of ['R1.out -> R2.in #amber [ortho]', 'R2.in -> R1.out #amber [ortho]']) {
				const withoutL1 = [
					'resistor:R1 at (180, 140) #amber [orientation=up]',
					`resistor:R2 at (${x}, 80) #amber [orientation=left]`,
					wire
				].join('\n');
				const withL1 = `inductor:L1 at (246, 98) #purple\n${withoutL1}`;
				expect(() => compileSchematic(withoutL1, fence), `x=${x} ${wire}`).toThrow(/No orthogonal route/);
				expect(() => compileSchematic(withL1, fence), `L1 x=${x} ${wire}`).toThrow(/No orthogonal route/);
			}
		}
		// Coinciding pins exiting along the same stub must not fold 180 degrees back onto themselves.
		const U = 1000;
		const foldBack = routeWires({
			bounds: { width: 400 * U, height: 300 * U },
			obstacles: [],
			wires: [
				{
					from: { owner: 1, point: { x: 100 * U, y: 100 * U }, escape: { x: 120 * U, y: 100 * U } },
					to: { owner: 2, point: { x: 100 * U, y: 100 * U }, escape: { x: 120 * U, y: 100 * U } },
					net: 1,
					group: -1,
					joinFrom: false,
					joinTo: false,
					look: ''
				}
			],
			fixed: [],
			attempts: 1
		});
		expect(foldBack.failed).toBe(0);

		// Long, highly bent routes (>32 points) validate via spatial Buckets without false positives or misses.
		const serpentine: { x: number; y: number }[] = [{ x: 0, y: 0 }];
		for (let i = 0; i < 20; i += 1) {
			const y = i % 2 === 0 ? 200 * U : 0;
			serpentine.push({ x: i * 40 * U, y }, { x: (i + 1) * 40 * U, y });
		}
		expect(assembleSimple(serpentine)?.length).toBeGreaterThan(32);
		// Closing back to origin perpendicularly is allowed.
		const longLoop = [...serpentine, { x: 20 * 40 * U, y: -40 * U }, { x: 0, y: -40 * U }, { x: 0, y: 0 }];
		expect(assembleSimple(longLoop)?.length).toBeGreaterThan(32);
		// Crossing back across the serpentine interior must be rejected.
		const longCross = [...serpentine, { x: 20 * 40 * U, y: 100 * U }, { x: 0, y: 100 * U }];
		expect(assembleSimple(longCross)).toBeUndefined();

		// Real end-to-end 20-baffle serpentine schematic routes cleanly through the >32-segment path.
		const cols = 20;
		const mazeW = 220 + cols * 130 + 160;
		const mazeLines = ['port:A "A" at (80, 120) #blue'];
		for (let c = 0; c < cols; c += 1) {
			const x = 220 + c * 130;
			const gapBottom = c % 2 === 0;
			const yStart = gapBottom ? 4 : 80;
			const yEnd = gapBottom ? 320 : 396;
			mazeLines.push(`note:W${c} "W" at (${x}, ${Math.round((yStart + yEnd) / 2)}) #slate [width=96 height=${yEnd - yStart}]`);
		}
		mazeLines.push(`port:B "B" at (${mazeW - 80}, 120) #emerald [orientation=left]`, 'A.out -> B.in #blue [ortho]');
		const maze = compileSchematic(mazeLines.join('\n'), { bounds: { width: mazeW, height: 400 }, title: 'Maze' });
		const segs = maze.svg.match(/schematic-trace[^>]*d="([^"]+)"/)?.[1]?.match(/[HV]/g)?.length ?? 0;
		expect(segs).toBeGreaterThan(32);
	});
});
