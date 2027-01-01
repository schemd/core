import { expect, test } from '@playwright/test';
import { compileSchematic, enumerateComponentPorts, resolvePortGeometry, TRANSISTOR_TYPES } from '../../src/index.js';
import { SCHEMATIC_COMPONENT_SCHEMAS } from '../../src/schema.js';

const transistors = TRANSISTOR_TYPES.map(type => 'transistor type=' + type);
const parts = [...transistors];
for (const { family, kind, options } of Object.values(SCHEMATIC_COMPONENT_SCHEMAS)) {
	if (family !== 'electrical' || kind === 'transistor') continue;
	if (kind === 'ic') {
		parts.push('ic left="a" right="y"');
		continue;
	}
	// Expand every artwork option, including the standards allowed by each type.
	let variants: Record<string, string>[] = [{}];
	for (const option of options) {
		if (option.type !== 'enum' || !['type', 'standard', 'style', 'core', 'dots'].includes(option.name)) continue;
		variants = variants.flatMap(v => (option.valuesByType?.[v.type ?? ''] ?? option.values)
			.map(value => ({ ...v, [option.name]: value })));
	}
	for (const variant of variants) parts.push(kind + Object.entries(variant).map(([k, v]) => ` ${k}=${v}`).join(''));
}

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
		const pins = detail ? document.components.flatMap(c => enumerateComponentPorts(c).map(({ id }) => {
			const { point: { x, y }, normal: { x: dx, y: dy } } = resolvePortGeometry(c, id)!;
			return `<circle cx="${x}" cy="${y}" r="1.5"/><path d="M${x} ${y}l${9 * dx} ${9 * dy}"/>`;
		})).join('') : '';
		const overlay = `<g stroke="#0284c7" stroke-width=".5" opacity=".7">${pins}</g>`;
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
