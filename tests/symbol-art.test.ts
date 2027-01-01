import { expect, test } from 'vitest';
import { compileSchematic, componentRectangle, enumerateComponentPorts, resolvePortGeometry, SCHEMATIC_ORIENTATIONS } from '../src/index.js';
import { SCHEMATIC_COMPONENT_SCHEMAS } from '../src/schema.js';
import { variants } from './visual/variants.js';

const render = (kind: string, options = '') => compileSchematic(
	`${kind}:X "Service" at (200,200) #blue${options ? ' [' + options + ']' : ''}`,
	{ title: 'Artwork', labels: 'none', palette: 'dark' }
);

test('every finite artwork option renders in every supported orientation', () => {
	for (const family of ['electrical', 'digital', 'quantum', 'uml']) {
		for (const part of variants(family)) {
			const [kind, ...options] = part.split(' ');
			const base = render(kind!, options.join(' '));
			expect(base.svg, part).not.toMatch(/NaN|undefined|Infinity/);
			if (!SCHEMATIC_COMPONENT_SCHEMAS[base.document.components[0]!.kind].options.some(o => o.name === 'orientation')) continue;
			let pins = enumerateComponentPorts(base.document.components[0]!);
			for (const orientation of SCHEMATIC_ORIENTATIONS) {
				const result = render(kind!, [...options, 'orientation=' + orientation].join(' '));
				expect(enumerateComponentPorts(result.document.components[0]!), part).toEqual(pins);
				pins = pins.map(({ id, point, normal }) => ({
					id, point: { x: 400 - point.y, y: point.x },
					normal: { x: -normal.y || 0, y: normal.x }
				}));
			}
		}
	}
});

test('a hand-built buffer can omit the plain variant', () => {
	const parsed = render('buffer').document.components[0]!;
	if (parsed.kind !== 'buffer') throw new Error('Expected buffer');
	const { variant, ...plain } = parsed;
	expect(variant).toBe('plain');
	expect(enumerateComponentPorts(plain)).toEqual(enumerateComponentPorts(parsed));
	expect(componentRectangle(plain)).toEqual(componentRectangle(parsed));
	for (const pin of enumerateComponentPorts(parsed)) {
		expect(resolvePortGeometry(plain, pin.id)).toEqual(resolvePortGeometry(parsed, pin.id));
	}
});

test('the three visible faces of a deployment box share their corners inside the pin rectangle', () => {
	for (const kind of ['node', 'device', 'execution']) {
		for (const [w, h] of [[96, 64], [173, 111]]) {
			const { svg } = render(kind, `width=${w} height=${h}`);
			const x = w! / 2, y = h! / 2;
			const d = /<path [^>]* d="([^"]+)"/.exec(svg)![1]!;
			expect(d).toBe(`M${-x} ${10-y}l12-10H${x}V${y-10}l-12 10H${-x}Z M${-x} ${10-y}H${x-12}V${y}M${x-12} ${10-y}l12-10`);
			expect(svg).toContain('x="-6" y="9" text-anchor="middle"');
			expect(svg).not.toContain('<rect class="schematic-token');
		}
	}
	expect(render('package', 'width=184 height=108').svg).toContain('M-92 -54H0v12H92V54H-92ZM-92 -42H0');
});

test('no rail crosses an open control, delay, preparation triangle or boxed target', () => {
	expect(render('prepare').svg).toContain('M40 0H10L-10-10V10L10 0');
	expect(render('control', 'control=negative').svg).toContain('M-42 0H-5M5 0H42');
	expect(render('control', 'control=classical').svg).toContain('width="10" height="10"');
	expect(render('delay', 'wires=1').svg).toContain('M -42 0 H -12 M 12 0 H 42');
	for (const kind of ['cphase', 'controlled']) {
		const { svg } = render(kind, kind === 'controlled' ? 'control=negative operator=Z' : '');
		const edge = kind === 'cphase' ? 7 : 24;
		expect(svg).toContain(`M -42 -9 H -5 M 5 -9 H 42M -42 9 H -${edge} M ${edge} 9 H 42M0 -4V2`);
		expect(svg).toContain(kind === 'cphase' ? '>P</text>' : '>Z</text>');
	}
});

test('the text follows each target even when the control is between fitted targets', () => {
	const { svg } = compileSchematic(`prepare:A at (80, 200) #blue
prepare:B at (80, 300) #blue
prepare:C at (80, 100) #blue
controlled:G at (300, 200) #purple [fit=wires targets=2 operator="Ry"]
A.out -> G.in1 #blue [ortho]
B.out -> G.in2 #blue [ortho]
C.out -> G.in3 #blue [ortho]`, { title: 'Reordered rails' });
	expect(svg).toContain('M0 -93V-5');
	expect(svg).toContain('M0 5V93');
	expect(svg).toContain('x="0" y="-96.5"');
	expect(svg).toContain('x="0" y="103.5"');
	expect(svg.match(/>Ry<\/text>/g)).toHaveLength(2);
});

test('the control dots and XOR targets keep the same radii across gate types', () => {
	for (const kind of ['control', 'controlled', 'cphase', 'cz', 'cnot', 'toffoli']) {
		const { svg } = render(kind);
		expect(svg).toMatch(/<circle [^>]*r="5"/);
		if (kind === 'cnot' || kind === 'toffoli') expect(svg).toMatch(/<circle [^>]*r="7"/);
	}
});

test('common operator names keep their natural width on every target', () => {
	for (const orientation of SCHEMATIC_ORIENTATIONS) {
		for (const name of ['Ry', 'QFT', 'SWAP', 'R_z(\\pi/2)']) {
			const { svg } = render('controlled', `operator="${name}" targets=2 orientation=${orientation}`);
			expect(svg.match(/<text /g)).toHaveLength(2);
			expect(svg).not.toContain('textLength=');
			expect(svg.match(/width="48" height="14"/g)).toHaveLength(2);
		}
		const { svg, document } = render('controlled', `operator="X" orientation=${orientation}`);
		const target = enumerateComponentPorts(document.components[0]!).find(p => p.id === 'target1')!.point;
		expect(svg).toContain(`x="${target.x-200}" y="${target.y-200+3.5}" text-anchor="middle"`);
		const iec = render('nor', `standard=iec orientation=${orientation}`).svg;
		expect(iec).toMatch(/<\/g><g [^>]*><text class="schematic-gate-symbol"[^>]*>≥1<\/text><\/g>/);
	}
	expect(render('controlled', 'operator="WWWWWWWWWW"').svg).toContain('textLength="44"');
});

test('control diagnostics retain v1 precedence when both options are invalid', () => {
	expect(() => render('controlled', 'control=wrong controls=0')).toThrow('Option control must be one of');
});

test('a 25-output inverter retains v1 rounding at a half-thousandth', () => {
	const { svg } = render('not', 'outputs=25');
	expect(svg).toContain('cx="-21.385" cy="-184.615"');
	expect(svg).toContain('M -17.385 -184.615 H 48');
});

test('an operator drawn as one glyph stays upright however it is written', () => {
	for (const orientation of ['down', 'up']) {
		for (const name of ['X', 'θ', '\\theta', '\\Omega', '𝑈']) {
			expect(render('controlled', `operator="${name}" orientation=${orientation}`).svg, name).not.toContain('transform="rotate(90)"><text');
		}
		for (const name of ['U^2', '\\pi/2', 'Ry']) {
			expect(render('controlled', `operator="${name}" orientation=${orientation}`).svg, name).toContain('transform="rotate(90)"><text');
		}
	}
});

test('fitting one wire keeps the size of a delay and a barrier', () => {
	for (const [kind, mark] of [['delay', 'y="-15" width="24" height="30"'], ['barrier', 'M 0 -16 V 16']] as const) {
		for (const fit of ['', ' fit=wires']) {
			const { svg, document } = compileSchematic(`testpoint:A at (60,200) #blue\n${kind}:D at (200,200) #blue [wires=1${fit}]\nA.node -> D.in1 #blue [ortho]`, { title: kind });
			expect((document.components[1] as { rails?: number[] }).rails).toEqual(fit ? [0] : undefined);
			expect(svg).toContain(mark);
		}
	}
});

test('the tabs of a component icon hide the edge behind them', () => {
	// The corner starts 20 units from the right and 4 below the top.
	expect(render('component', 'width=120 height=80').svg).toContain('d="M40 -36h14v16h-14v-3h3v-4h-6v4h3m0-4v-2h3v-4h-6v4h3m0-4v-3"');
});
