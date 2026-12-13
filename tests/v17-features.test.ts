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
import { formatSchematicDocument } from '../src/format.js';
import { buildSchemdEbnf, buildSchemdJsonSchema, SCHEMATIC_FENCE_SCHEMA } from '../src/grammar.js';
import { describeComponentPorts, SCHEMATIC_COMPONENT_SCHEMAS } from '../src/schema.js';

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
		expect(mixed.document.components[1]).not.toHaveProperty('standard');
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

	test('refuses routes whose target escape sits on the opposite pin stub (issue #30)', () => {
		const fence = parseSchematicFence('schemd bounds="auto" title="Converted CircuiTikZ circuit"')!;
		const withoutL1 = [
			'resistor:R1 at (180, 140) #amber [orientation=up]',
			'resistor:R2 at (126, 80) #amber [orientation=left]',
			'R1.out -> R2.in #amber [ortho]'
		].join('\n');
		const withL1 = `inductor:L1 at (246, 98) #purple\n${withoutL1}`;
		expect(() => compileSchematic(withoutL1, fence)).toThrow(/No orthogonal route from R1\.out to R2\.in/);
		expect(() => compileSchematic(withL1, fence)).toThrow(/No orthogonal route from R1\.out to R2\.in/);
	});
});
