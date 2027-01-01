import { expect, test } from '@playwright/test';
import { AMPLIFIER_TYPES, compileSchematic, enumerateComponentPorts, TRANSISTOR_TYPES, type SchematicComponent } from '../../src/index.js';
import { variants } from './variants.js';

const transistors = TRANSISTOR_TYPES.map(type => 'transistor type=' + type);
const bare = transistors.map(t => t + ' enclosure=none');
// A mark on every resolved pin and a stroke along the way its wire leaves.
const pinMarks = (components: readonly SchematicComponent[]) => `<g stroke="#0284c7" stroke-width=".5" opacity=".7">${components.flatMap(c => enumerateComponentPorts(c).map(({ point: { x, y }, normal }) =>
	`<circle cx="${x}" cy="${y}" r="1.5"/><path d="M${x} ${y}l${9 * normal.x} ${9 * normal.y}"/>`)).join('')}</g>`;
const parts = [...transistors, ...bare, ...variants('electrical').filter(part => !part.startsWith('transistor '))];

for (const zoom of [1, 4]) {
	test(`electrical symbols at ${zoom}x`, async ({ page }) => {
		const detail = zoom === 4;
		const rotations = ['down', 'left', 'up'].flatMap(o => transistors.map(t => t + ' orientation=' + o));
		const cells = detail ? parts : [...transistors, ...rotations, ...parts.slice(transistors.length)];
		const cols = 8;
		const src = cells.map((part, i) => {
			const [kind, ...options] = part.split(' ');
			return `${kind}:X${i} at (${72 + (i % cols) * 120},${72 + Math.floor(i / cols) * 112}) #amber${options.length ? ` [${options.join(' ')}]` : ''}`;
		}).join('\n');
		const width = cols * 120 + 24, height = Math.ceil(cells.length / cols) * 112 + 32;
		const { svg, document } = compileSchematic(src, {
			mode: detail ? 'embedded-css' : 'full', title: 'Electrical symbols', idPrefix: 'electrical', labels: 'none', bounds: { width, height }
		});
		const overlay = pinMarks(detail ? document.components : []);
		// Font rasterization differs across hosts. visual.spec.ts checks the text separately.
		await page.setContent(`<style>text{opacity:0}body,figure{margin:0}figcaption{display:none}svg{display:block;width:${width * zoom}px;height:auto;background:${detail ? '#fff' : '#151b24'};color:${detail ? '#152339' : '#f1f5f9'}}</style>` + svg.replace('</svg>', overlay + '</svg>'));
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

// One row for each orientation: every lead has to end on the mark of its pin.
test('mirrored transistors and amplifiers', async ({ page }) => {
	const cells = ['right', 'down', 'left', 'up'].flatMap(o => [...TRANSISTOR_TYPES.map(t => `transistor type=${t}`), ...AMPLIFIER_TYPES.map(t => `amplifier type=${t}`)].map(part => `${part} orientation=${o} mirror=true`));
	const cols = TRANSISTOR_TYPES.length + AMPLIFIER_TYPES.length;
	const src = cells.map((part, i) => {
		const [kind, ...options] = part.split(' ');
		return `${kind}:X${i} at (${72 + (i % cols) * 120},${72 + Math.floor(i / cols) * 120}) #amber [${options.join(' ')}]`;
	}).join('\n');
	const width = cols * 120 + 24, height = 4 * 120 + 24;
	const { svg, document } = compileSchematic(src, { mode: 'embedded-css', title: 'Mirrored parts', idPrefix: 'mirrored', labels: 'none', bounds: { width, height } });
	await page.setContent(`<style>body,figure{margin:0}figcaption{display:none}svg{display:block;background:#fff;color:#152339}</style>` + svg.replace('</svg>', pinMarks(document.components) + '</svg>'));
	await expect(page.locator('svg')).toHaveScreenshot('electrical-mirrored.png');
});
