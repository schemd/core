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
			const { document, svg } = compileSchematic(source, { title: type, mode: 'full' });
			expect(enumerateComponentPorts(document.components[0]!)).toEqual(ports);
			const turn = { right: 0, down: 90, left: 180, up: 270 }[orientation];
			expect(svg).toContain(`-symbol-transistor-${type}"${turn ? ` transform="rotate(${turn})"` : ''} />`);
			const nets = buildNetlist(document).nets.map(net => net.terminals.map(t => `${t.componentId}.${t.port}`).sort().join(' '));
			expect(nets.sort()).toEqual(names.map((name, i) => `Q.${name} X${i}.node`).sort());
		}
	});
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
	expect(art('capacitor', 'polarized')).toContain('Q13 0 7 18M-21-12H-13M-17-16V-8M10 0H42');
});

test('switch contacts meet their declared leads and gate marks remain inside the two-terminal drawing', () => {
	for (const type of ['spst', 'relay']) expect(art('switch', type)).toContain('M-42 0H-24L20-12M24 0H42');
	expect(art('switch', 'spdt')).toContain('M26-12H42M26 12H42');
	expect(art('diode', 'scr')).toContain('M-2 8L12 22H34');
	expect(art('diode', 'triac')).toContain('M-42 0H-14V-18L14-9-14 0V18M42 0H14V18L-14 9 14 0V-18M14 12L27 25H34');
	expect(art('source', 'current-ac')).toContain('M-9-11q5-8 9 0t9 0');
});
