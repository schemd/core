import { expect, test } from '@playwright/test';
import { compileSchematic, enumerateComponentPorts, resolvePortGeometry } from '../../src/index.js';

const transistors = ['npn', 'pnp', 'nmos', 'pmos', 'njfet', 'pjfet', 'nigbt', 'pigbt'];
const parts = [
	...transistors.map(type => 'transistor ' + type),
	'resistor thermistor', 'resistor potentiometer', 'resistor variable', 'resistor ldr',
	'resistor thermistor standard=iec', 'resistor potentiometer standard=iec', 'resistor rheostat standard=iec', 'resistor ldr standard=iec',
	'capacitor variable', 'capacitor polarized', 'diode led', 'diode photodiode',
	'diode scr', 'diode triac', 'source current-dc', 'source current-ac',
	'switch spst', 'switch spdt', 'switch relay', 'inductor transformer',
	'source vccs', 'source cccs', 'inductor fixed', 'transformer'
];

for (const zoom of [1, 4]) {
	test(`electrical symbols at ${zoom}x`, async ({ page }) => {
		const detail = zoom === 4;
		const cells = detail ? parts : [...parts, ...['down', 'left', 'up'].flatMap(o => transistors.map(t => 'transistor ' + t + ' orientation=' + o))];
		const cols = detail ? 4 : 8;
		const src = cells.map((part, i) => {
			const [kind, ...options] = part.split(' ');
			return `${kind}:X${i} at (${72 + (i % cols) * 120},${72 + Math.floor(i / cols) * 112}) #amber${options.length ? ` [type=${options.join(' ')}]` : ''}`;
		}).join('\n');
		const width = cols * 120 + 24, height = Math.ceil(cells.length / cols) * 112 + 32;
		const { svg, document } = compileSchematic(src, {
			mode: detail ? 'embedded-css' : 'full', title: 'Electrical symbols', idPrefix: 'electrical', labels: 'none', bounds: { width, height }
		});
		const pins = detail ? document.components.flatMap(c => enumerateComponentPorts(c).map(({ id }) => {
			const { point: { x, y }, normal: { x: dx, y: dy } } = resolvePortGeometry(c, id)!;
			return `<circle cx="${x}" cy="${y}" r="1.5"/><path d="M${x} ${y}l${9 * dx} ${9 * dy}"/>`;
		})).join('') : '';
		const overlay = `<g stroke="#0284c7" stroke-width=".5" opacity=".7">${pins}</g>`;
		await page.setContent(`<style>body,figure{margin:0}figcaption{display:none}svg{display:block;width:${width * zoom}px;height:auto;background:${detail ? '#fff' : '#151b24'};color:${detail ? '#152339' : '#f1f5f9'}}</style>` + svg.replace('</svg>', overlay + '</svg>'));
		if (!detail) await page.locator('.schematic-component').first().evaluate(e => e.classList.add('is-selected'));
		const heads = page.locator('defs path.schematic-node-fill');
		expect(await heads.count()).toBeGreaterThanOrEqual(8);
		expect(await heads.evaluateAll(nodes => nodes.every(el => {
			const paint = getComputedStyle(el);
			return paint.fill !== 'none' && (paint.stroke === 'none' || paint.strokeOpacity === '0');
		}))).toBe(true);
		await expect(page.locator('svg')).toHaveScreenshot(`electrical-${zoom}x.png`);
	});
}
