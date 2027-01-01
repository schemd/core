import { formatComponentDeclaration } from '../src/format.js';
import { describe, expect, test } from 'vitest';
import { buildNetlist, compileSchematic, enumerateComponentPorts, TRANSISTOR_TYPES } from '../src/index.js';

function art(kind: string, type: string) {
	const { svg } = compileSchematic(`${kind}:X at (200,200) #blue [type=${type}]`, { title: type, palette: 'dark' });
	expect(svg).not.toContain('style=');
	return svg.split('<defs>')[1]!.split('</defs>')[0]!;
}

// The tip is the absolute move. Two relative sides reach the base corners.
// Check their geometry independently of the numbers used to draw them.
function arrows(body: string) {
	const d = /class="schematic-token schematic-node-fill" fill="currentColor" stroke="none" stroke-opacity="0" d="([^"]+)"/.exec(body)![1]!;
	expect(d.endsWith('Z')).toBe(true);
	return d.slice(0, -1).split('Z').map(triangle => {
		expect(triangle).toMatch(/^M.+l/);
		const [x, y, dx, dy, a, b] = triangle.match(/-?\d+/g)!.map(Number) as [number, number, number, number, number, number];
		const u = triangle.includes('v') ? 0 : a, v = triangle.includes('v') ? a : triangle.includes('h') ? 0 : b;
		const vx = -dx - u / 2, vy = -dy - v / 2;
		expect(Math.abs(vx * u + vy * v)).toBe(0);
		expect(Math.hypot(u, v)).toBeGreaterThan(5);
		return { x, y, vx, vy, radius: Math.max(Math.hypot(x, y), Math.hypot(x + dx, y + dy), Math.hypot(x + dx + u, y + dy + v)) };
	});
}

describe.each(TRANSISTOR_TYPES)('%s artwork', type => {
	const bjt = type === 'npn' || type === 'pnp';
	const mos = type.endsWith('mos'), jfet = type.endsWith('jfet');
	test('only the circle changes and both styles can share a sheet', () => {
		const draw = (option: string) => compileSchematic(`transistor:Q at (200,200) #blue [type=${type}${option}]`, { title: type });
		const normal = draw('');
		const explicit = draw(' enclosure=circle');
		const bare = draw(' enclosure=none');
		expect(explicit.svg).toBe(normal.svg);
		expect(explicit.document).toEqual(normal.document);
		expect(formatComponentDeclaration(explicit.document.components[0]!)).not.toContain('enclosure=');
		const formatted = formatComponentDeclaration(bare.document.components[0]!);
		expect(formatted).toContain('enclosure=none');
		expect(compileSchematic(formatted, { title: type }).svg).toBe(bare.svg);
		const key = `-symbol-transistor-${type}`;
		const vector = (svg: string, suffix = '') => svg.split(key + suffix + '">')[1]!.split('</g>')[0]!;
		const ring = /<circle [^>]* r="30" \/>/;
		expect(vector(normal.svg)).toMatch(ring);
		const mixed = compileSchematic([
			`transistor:A at (120,120) #blue [type=${type} enclosure=none]`,
			`transistor:B at (320,120) #amber [type=${type}]`,
			`transistor:C at (520,120) #blue [type=${type} enclosure=none]`
		].join('\n'), { title: type }).svg;
		expect(vector(mixed)).toBe(vector(normal.svg));
		expect(vector(mixed, '-none')).toBe(vector(normal.svg).replace(ring, ''));
		expect(mixed.split(key + '-none" />')).toHaveLength(3);
		expect(mixed.split(key + '-none">')).toHaveLength(2);
	});

	test('keeps the arrow centred on the correct conductor and clear of the enclosure', () => {
		const body = art('transistor', type);
		expect(body.match(/<circle /g)).toHaveLength(1);
		expect(body).toContain('cx="0" cy="0" r="30"');
		const triangles = arrows(body);
		expect(triangles).toHaveLength(1);
		const { x, y, vx, vy, radius } = triangles[0]!;
		expect(radius).toBeLessThan(26);
		const direction = ['npn', 'nigbt', 'njfet', 'pmos'].includes(type) ? 1 : -1;
		expect(vx * direction).toBeGreaterThan(0);
		if (mos || jfet) {
			expect(body).toContain('M-4-13H12V-22H42M-4 13H12V22H42');
			expect([y, vy]).toEqual([0, 0]);
			for (const end of [x, x - vx]) {
				expect(end).toBeGreaterThanOrEqual(mos ? -4 : -28);
				expect(end).toBeLessThanOrEqual(mos ? 12 : -4);
			}
			expect(body).toContain(mos
				? 'M-42 0H-12M-12-18V18M-4-18V-8M-4-4V4M-4 8V18M-4 0H12V13'
				: 'M-42 0H-4M-4-18V18');
		} else {
			expect(body).toContain('M-8-18V18M-8-6L8-22H42M-8 6L8 22H42');
			expect(body).toContain(bjt ? 'M-42 0H-8' : 'M-42 0H-16M-16-18V18');
			expect(y - x).toBe(14);
			expect(vx).toBe(vy);
			for (const end of [x, x - vx]) expect(Math.abs(end)).toBeLessThan(8);
		}
	});

	test('retains the v1 ports, normals and three separate nets through each rotation', () => {
		const names = bjt ? ['base', 'collector', 'emitter'] : ['gate', 'drain', 'source'];
		for (const [orientation, dx, dy] of [['right', 1, 0], ['down', 0, 1], ['left', -1, 0], ['up', 0, -1]] as const) {
			const point = (x: number, y: number) => ({ x: 200 + dx * x - dy * y, y: 200 + dy * x + dx * y });
			const ports = names.map((id, i) => {
				const sign = i ? 1 : -1, off = [0, -22, 22][i]!;
				return { id, point: point(sign * 42, off), normal: { x: sign * dx || 0, y: sign * dy || 0 } };
			});
			const source = [`transistor:Q at (200,200) #blue [type=${type} orientation=${orientation}]`,
				...ports.map(({ point: p, normal: n }, i) => `testpoint:X${i} at (${p.x + n.x * 80},${p.y + n.y * 80}) #blue`),
				...['b', 'c', 'e'].map((alias, i) => `Q.${alias} -> X${i}.node #blue [line]`)].join('\n');
			const { document, svg, routing } = compileSchematic(source, { title: type, mode: 'full' });
			const bare = compileSchematic(source.replace('orientation=', 'enclosure=none orientation='), { title: type, mode: 'full' });
			expect(enumerateComponentPorts(bare.document.components[0]!)).toEqual(ports);
			expect(bare.routing).toEqual(routing);
			expect(buildNetlist(bare.document).nets).toEqual(buildNetlist(document).nets);
			expect(enumerateComponentPorts(document.components[0]!)).toEqual(ports);
			const turn = { right: 0, down: 90, left: 180, up: 270 }[orientation];
			expect(svg).toContain(`-symbol-transistor-${type}"${turn ? ` transform="rotate(${turn})"` : ''} />`);
			const nets = buildNetlist(document).nets.map(net => net.terminals.map(t => `${t.componentId}.${t.port}`).sort().join(' '));
			expect(nets.sort()).toEqual(names.map((name, i) => `Q.${name} X${i}.node`).sort());
		}
	});
});

test('rejects unknown enclosure values and enclosures on other kinds', () => {
	expect(() => compileSchematic('transistor:Q at (150,150) #blue [enclosure=square]', { title: 'Invalid' })).toThrow(/enclosure must be one of: circle, none/);
	expect(() => compileSchematic('diode:D at (150,150) #blue [enclosure=none]', { title: 'Invalid' })).toThrow(/enclosure is not supported/);
});

test('optical arrows emit from an LED and enter a photodiode or LDR', () => {
	for (const type of ['led', 'photodiode', 'ldr']) {
		const body = art(type === 'ldr' ? 'resistor' : 'diode', type);
		const pair = arrows(body);
		expect(pair).toHaveLength(2);
		for (const { x, y, vx, vy } of pair) {
			expect(vx).toBe(-vy);
			expect(vx > 0).toBe(type === 'led');
			expect(body).toContain(`${type === 'led' ? 'L' : 'M'}${x}${y}`);
		}
	}
});

test('resistive and capacitive modifiers have distinct marks', () => {
	for (const standard of ['iec', 'ieee']) {
		const thermistor = art('resistor', `thermistor standard=${standard}`);
		expect(thermistor).toContain('M-26 19H-16L16-19');
		expect(thermistor).not.toContain('schematic-node-fill');
		const [wiper] = arrows(art('resistor', `potentiometer standard=${standard}`));
		expect(wiper).toMatchObject({ x: standard === 'iec' ? 0 : 10, y: standard === 'iec' ? 10 : 12, vx: 0, vy: -10 });
	}
	for (const [kind, type] of [['resistor', 'rheostat'], ['resistor', 'variable'], ['capacitor', 'variable']] as const) {
		expect(arrows(art(kind, type))).toMatchObject([{ x: 20, y: -20, vx: 5, vy: -5 }]);
	}
});

// These paths use absolute coordinates. Keep each move separate so that a
// second plate, contact or gate cannot silently become part of the first.
function strokes(kind: string, type: string) {
	const path = / d="([^"]+)"/.exec(art(kind, type))![1]!;
	return path.split('M').slice(1).map(move => move.match(/-?\d+(?:\.\d+)?/g)!.map(Number));
}

test('the polarized plate bows towards the positive plate and meets the lead at its midpoint', () => {
	const [, flat, curve, , , lead] = strokes('capacitor', 'polarized');
	const [x, y, cx, cy, endX, endY] = curve!;
	const midX = (x! + 2 * cx! + endX!) / 4;
	expect(midX).toBeGreaterThan(flat![0]!);
	expect(midX).toBeLessThan(x!);
	expect(lead).toEqual([midX, (y! + 2 * cy! + endY!) / 4, 42]);
});

test('the SCR gate joins the lower half of the cathode and the varactor lead stops at its outer plate', () => {
	const [, bar, output, gate] = strokes('diode', 'scr');
	expect(gate![0]).toBe(bar![0]);
	expect(gate![1]).toBeGreaterThan(0);
	expect(gate![1]).toBeLessThan(bar![2]!);
	expect(gate![2]).toBeGreaterThan(bar![0]!);
	expect(output).toEqual([42, 0, bar![0]]);
	const [, inner, lead, outer] = strokes('diode', 'varactor');
	expect(outer![0]).toBeGreaterThan(inner![0]!);
	expect(outer!.slice(1)).toEqual(inner!.slice(1));
	expect(lead).toEqual([42, 0, outer![0]]);
});

test('the SPDT blade rests on normally-closed and leaves normally-open separate', () => {
	const { document } = compileSchematic('switch:S at (200,200) #blue [type=spdt]', { title: 'Switch' });
	const ports = enumerateComponentPorts(document.components[0]!);
	const pin = (name: string) => {
		const { point } = ports.find(p => p.id === name)!;
		return [point.x - 200, point.y - 200];
	};
	const [blade, open] = strokes('switch', 'spdt');
	expect(blade!.slice(0, 2)).toEqual(pin('common'));
	expect([blade![5], blade![4]]).toEqual(pin('normally-closed'));
	expect([open![2], open![1]]).toEqual(pin('normally-open'));
	expect(blade![3]).toBe(open![0]);
	expect(blade![4]).not.toBe(open![1]);
});

test('the dashed mechanical link reaches the relay blade and coil', () => {
	const [blade, , coil, ...link] = strokes('switch', 'relay');
	const y = -blade![2]! * blade![4]! / (blade![3]! - blade![2]!);
	const coilTop = (coil![1]! + 3 * coil![3]! + 3 * coil![5]! + coil![7]!) / 8;
	expect(link[0]![1]).toBe(coilTop);
	expect(Math.abs(link.at(-1)![2]! - y)).toBeLessThan(0.5);
	for (let i = 1; i < link.length; i++) expect(link[i]![1]).toBeLessThan(link[i - 1]![2]!);
});

test('open contacts meet their output pins and the TRIAC and AC source retain their distinguishing marks', () => {
	for (const type of ['spst', 'relay']) expect(art('switch', type)).toContain('M-42 0H-24L20-12M24 0H42');
	expect(art('diode', 'triac')).toContain('M-42 0H-14V-18L14-9-14 0V18M42 0H14V18L-14 9 14 0V-18M14 12L27 25H34');
	expect(art('source', 'current-ac')).toContain('M-9-11q5-8 9 0t9 0');
});
