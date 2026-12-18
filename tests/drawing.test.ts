import { expect, it } from 'vitest';
import { compileSchematic as compile } from '../src/compiler';
import { SCHEMATIC_DRAWING_PRESETS as presets, type SchematicDrawing } from '../src/types';
import { planDrawing, normalizeDrawing } from '../src/drawing';

const source = `source:V1 "5 V" at (100, 150) #blue [type=voltage-ac orientation=up]
resistor:R1 "R_{L}" at (330, 108) #amber
source:I1 "I" at (560, 150) #blue [type=current-ac orientation=down]
V1.positive -> R1.in #blue [label="OUT"]
R1.out -> I1.negative #blue`;
const base = { title: 'Lab', standalone: true, palette: 'light' } as const;
it.each(presets)('preserves topology, measurement and output limits for %s', (preset) => {
	const options = { ...base, drawing: { preset } };
	const a = compile(source, options);
	const b = compile(source, { ...options, render: false });
	const plain = compile(source, base);
	expect(a.document).toEqual(plain.document);
	expect(a.routing).toEqual(plain.routing);
	expect(a.sourceMap).toEqual(plain.sourceMap);
	expect(a.sheet).toEqual(b.sheet);
	expect(a.metrics.svgBytes).toBe(new TextEncoder().encode(a.svg).length);
	expect(a.svg).not.toContain('style=');
	expect(a.svg).toContain('font-family="monospace"');
	expect(a.svg).toContain('text-anchor="end">V1');
	expect(a.svg).toContain('text-anchor="start">I1');
	expect(a.svg).not.toContain('schematic-node-fill');
	expect(plain.svg).toContain('schematic-node-fill');
	expect(() => compile(source, { ...options, limits: { svgOutputBytes: a.metrics.svgBytes - 1 } })).toThrow(/byte output limit/);
	if (preset === 'educational') {
		expect(a.svg).toContain('AC voltage + positive');
		expect(a.svg).toContain('AC current + positive');
		expect(a.svg).toContain('>in</text>');
	}
	if (preset === 'monochrome') expect(a.svg).not.toMatch(/#1d4ed8|#b45309/);
	const full = compile(source, { ...options, mode: 'full' }).svg;
	expect(full).toContain('data-port-id="positive"');
	expect(full).not.toMatch(/<circle[^>]+schematic-node-fill/);
});
it('fits explicit sides and hidden labels, respects width and stroke settings', () => {
	const options = { ...base, bounds: { width: 620, height: 360 }, drawing: { width: 1240, strokeWidth: 2, fontSize: 16 } };
	const a = compile(
		`resistor:A "A" at (110, 110) #amber [label-pos=bottom]
resistor:B "B" at (340, 110) #blue [labels=none]
resistor:C "part" at (110, 260) #blue [labels=id]
resistor:D "D" at (350, 260) #blue [labels=value label-pos=right]`,
		options
	);
	expect(a.svg).toContain('width="1240" height="720"');
	expect(a.svg).toContain('stroke-width="1.5"');
	expect(a.svg).toContain('stroke-width="2"');
	expect(a.svg).not.toContain('>B</text>');
	expect(a.svg).toContain('text-anchor="start">D');
});
it('tries the other side when a wire or body occupies the preferred one', () => {
	const a = compile(
		`resistor:A "A" at (200, 200) #amber
resistor:B "part" at (200, 150) #blue [labels=none]
resistor:C "part" at (200, 380) #blue [labels=none]`,
		{ ...base, drawing: {} }
	);
	expect(a.svg).toMatch(/y="[0-9]+"[^>]*>A<\/text>/);
});
it('keeps crowded pin banks legible', () => {
	const a = compile(`ic:U1 "IC" at (150, 100) #blue [left="A,B,C" right="Y,Z"]`, { ...base, drawing: { preset: 'educational' } });
	expect(a.svg).not.toContain('schematic-annotations');
});
it('refuses invalid inputs before serializing', () => {
	for (const drawing of [null, [], true, { font: '" onload="' }, { preset: 'bad' }, { width: Infinity }, { fontSize: 0 }, { strokeWidth: 5 }])
		expect(() => compile(source, { ...base, drawing: drawing as SchematicDrawing, render: false })).toThrow();
	const a = compile(source, base);
	const part = a.document.components[0]!;
	const doc = { ...a.document, connections: [], components: [part] };
	const style = normalizeDrawing({});
	expect(() => planDrawing(doc, [], { x: 0, y: 0, width: 32, height: 32 }, true, 'both', style)).toThrow(/drawing label/);
	expect(() => planDrawing(doc, [], { x: 0, y: 0, width: 1048577, height: 1 }, false, 'both', style)).toThrow(/maximum/);
});
it('leaves class compartments to their own renderer', () => {
	const { svg } = compile('class:Account "Account" at (210, 150) #slate', { ...base, drawing: { preset: 'educational' } });
	expect(svg).toContain('schematic-uml');
	expect(svg).not.toContain('schematic-annotations');
});

it('gives fixed symbols a wider body inside the same terminal span and exports borderless paper', () => {
	const circuit = `source:B1 at (80, 180) #blue [type=battery orientation=down]
resistor:R1 "100" at (180, 80) #amber
resistor:R2 "200" at (380, 80) #amber [standard=iec]`;
	const styled = compile(circuit, { ...base, drawing: {} });
	expect(styled.document).toEqual(compile(circuit, base).document);
	expect(styled.svg).toContain('M -42 0 H -6 M -6 -12 V 12 M 6 -24 V 24 M 6 0 H 42');
	expect(styled.svg).toContain('M -42 0 H -35');
	expect(styled.svg).toContain('M -42 0 H -32');
	expect(styled.svg).toContain('stroke="none" width="100%" height="100%"');
});
