import { expect, test } from '@playwright/test';
import { compileSchematic } from '../../src/index.js';
import { variants } from './variants.js';

for (const family of ['digital', 'quantum', 'uml']) {
	test(`${family} symbol variants`, async ({ page }) => {
		const parts = variants(family);
		const uml = family === 'uml';
		const cols = uml ? 6 : 8, dx = uml ? 166 : 136, dy = uml ? 210 : 120;
		const src = parts.map((part, i) => {
			const [kind, ...options] = part.split(' ');
			const x = (i % cols + .5) * dx, y = (Math.floor(i / cols) + .5) * dy;
			return `${kind}:X${i} "Demo" at (${x},${y}) #blue${options.length ? ' [' + options.join(' ') + ']' : ''}`;
		}).join('\n');
		const width = cols * dx, height = Math.ceil(parts.length / cols) * dy;
		const { svg } = compileSchematic(src, { title: family, idPrefix: family, labels: 'none', bounds: { width, height } });
		// Font rasterization is platform-specific. Check text geometry separately.
		await page.setContent('<style>figure,body{margin:0}svg{display:block;color:#132c46}text{opacity:0}</style>' + svg);
		await expect(page.locator('svg')).toHaveScreenshot(`${family}-variants.png`);
	});
}

test('deployment faces stay within the terminal rectangle and labels clear the top icons', async ({ page }) => {
	const kinds = ['node', 'device', 'execution', 'package', 'component', 'artifact'];
	const source = kinds.map((kind, i) => `${kind}:X${i} "Service" at (${120+i*210},160) #blue [width=141 height=83]`).join('\n');
	const { svg } = compileSchematic(source, { title: 'UML geometry', labels: 'none' });
	await page.setContent(svg);
	const boxes = await page.locator('.schematic-component-vector').evaluateAll(groups => groups.map(group => {
		const path = group.querySelector('path')!.getBBox();
		const text = group.querySelector('text')!.getBBox();
		return [path.x, path.y, path.width, path.height, text.y] as const;
	}));
	expect(boxes).toHaveLength(kinds.length);
	for (const [i, [x, y, width, height, textTop]] of boxes.entries()) {
		if (i < 4) expect([x, y, width, height]).toEqual([-70.5, -41.5, 141, 83]);
		else expect(y + height).toBeLessThan(textTop);
	}
});

test('controlled operators fit both targets in every orientation', async ({ page }) => {
	const operators = ['Ry', 'SWAP', 'QFT', 'R_z(\\pi/2)'];
	const source = ['right', 'down', 'left', 'up'].flatMap((orientation, i) =>
		operators.map((operator, j) =>
			`controlled:G${i}${j} at (${100+j*150},${100+i*150}) #blue [targets=2 operator="${operator}" orientation=${orientation}]`
		)
	).join('\n');
	const { svg } = compileSchematic(source, { title: 'Operators', labels: 'none' });
	await page.setContent('<style>svg{font-family:sans-serif}</style>' + svg);
	const targets = await page.locator('.schematic-component').evaluateAll(groups => groups.flatMap(group => {
		// Measure in the box's own coordinates, including the rotation of the text.
		const inverse = group.querySelector('use')!.getScreenCTM()!.inverse();
		return Array.from(group.querySelectorAll('text'), (text, i) => {
			const matrix = inverse.multiply(text.getScreenCTM()!);
			const box = text.getBBox();
			const center = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(matrix);
			return { x: center.x, dy: center.y - i * 18, width: text.getComputedTextLength(), scale: matrix.a };
		});
	}));
	expect(targets).toHaveLength(32);
	for (const target of targets) {
		expect(Math.abs(target.scale)).toBeCloseTo(1);
		expect(Math.abs(target.x)).toBeLessThan(1);
		expect(Math.abs(target.dy)).toBeLessThan(3);
		expect(target.width).toBeGreaterThan(10);
		expect(target.width).toBeLessThanOrEqual(44);
	}
});

test('the embedded styles never outline the text inside a symbol', async ({ page }) => {
	const parts = [...variants('electrical'), ...variants('digital'), ...variants('quantum'), 'and standard=iec', 'or standard=iec', 'xor standard=iec', 'not standard=iec'];
	const source = parts.map((part, i) => {
		const [kind, ...options] = part.split(' ');
		return `${kind}:X${i} at (${80+(i%12)*140},${80+Math.floor(i/12)*130}) #blue${options.length ? ` [${options.join(' ')}]` : ''}`;
	}).join('\n');
	for (const mode of ['embedded-css', 'full'] as const) {
		const { svg } = compileSchematic(source, { title: 'Symbol text', labels: 'none', mode, bounds: { width: 1760, height: 2400 } });
		await page.setContent(svg);
		const strokes = await page.locator('text.schematic-gate-symbol').evaluateAll(nodes => nodes.map(el => [el.textContent, getComputedStyle(el).stroke]));
		expect(strokes.length).toBeGreaterThan(40);
		expect(strokes.filter(([, stroke]) => stroke !== 'none')).toEqual([]);
	}
});
