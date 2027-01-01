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
