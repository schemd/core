import { expect, test, type Page } from '@playwright/test';

import { compileSchematic } from '../../src/index.js';

const STABLE_PAGE_STYLE = `<style>
html,body{margin:0;padding:0;background:#fff;color:#0f172a}
figure{display:inline-block;margin:0;line-height:0}
figcaption{display:none}
svg{display:block}
text{opacity:0}
</style>`;

async function mountSchematic(
	page: Page,
	source: string,
	bounds: { readonly width: number; readonly height: number },
	title: string
): Promise<void> {
	const { svg } = compileSchematic(source, {
		bounds,
		title,
		mode: 'embedded-css',
		idPrefix: `golden-${title.toLowerCase().replaceAll(' ', '-')}`
	});
	await page.setContent(`${STABLE_PAGE_STYLE}${svg}`);
}

test('topology, junctions, and bridge ownership remain visually stable', async ({ page }) => {
	await mountSchematic(
		page,
		`port:A "A" at (70,100) #blue
junction:J "junction" at (260,100) #cyan
port:B "B" at (450,100) #blue [orientation=left]
port:C "C" at (260,210) #cyan [orientation=up]
port:L "horizontal" at (70,340) #blue
port:R "horizontal" at (830,340) #blue [orientation=left]
port:T "vertical" at (560,230) #amber [orientation=down]
port:D "vertical" at (560,470) #amber [orientation=up]
A.out -> J.node #blue [ortho net=CONTROL]
J.node -> B.in #blue [ortho]
J.node -> C.in #cyan [ortho]
L.out -> R.in #blue [ortho net=HORIZONTAL]
T.out -> D.in #amber [ortho net=VERTICAL]`,
		{ width: 900, height: 540 },
		'Net topology'
	);

	await expect(page.locator('figure')).toHaveScreenshot('net-topology.png');
});

test('universal routes, endpoint markers, and legal containment remain visually stable', async ({
	page
}) => {
	await mountSchematic(
		page,
		`port:L1 "line" at (70,100) #blue
port:R1 "line" at (420,100) #blue [orientation=left]
port:L2 "curve" at (70,240) #purple
port:R2 "curve" at (420,320) #purple [orientation=left]
package:PKG "Control package" at (720,220) #slate [width=380 height=300]
action:ACT "Dispatch" at (700,200) #cyan [width=130 height=70]
component-port:EDGE "API" at (530,220) #emerald
lifeline:LIFE "Worker" at (720,490) #slate [width=120 height=170]
activation:RUN "Active" at (720,490) #cyan [width=28 height=90]
destruction:END "End" at (720,550) #amber
L1.out -> R1.in #blue [line marker-start=dot marker-end=triangle net=LINE]
L2.out -> R2.in #purple [bezier marker-start=diamond marker-end=diamond-filled net=CURVE]`,
		{ width: 960, height: 620 },
		'Collision families'
	);

	await expect(page.locator('figure')).toHaveScreenshot('collision-families.png');
});

test('open marker interiors expose arbitrary host backgrounds without trace bleed', async ({ page }) => {
	await mountSchematic(
		page,
		`port:L1 "diamond" at (70,80) #blue
port:R1 "triangle" at (450,80) #blue [orientation=left]
port:L2 "open" at (70,180) #purple
port:R2 "open" at (450,180) #purple [orientation=left]
L1.out -> R1.in #blue [line marker-start=diamond marker-end=triangle net=SHAPES]
L2.out -> R2.in #purple [ortho marker-start=open-arrow marker-end=open-arrow net=ARROWS]`,
		{ width: 520, height: 260 },
		'Transparent markers'
	);
	await page.addStyleTag({
		content:
			'html,body{background-color:#e2e8f0;background-image:linear-gradient(45deg,#cbd5e1 25%,transparent 25%,transparent 75%,#cbd5e1 75%),linear-gradient(45deg,#cbd5e1 25%,transparent 25%,transparent 75%,#cbd5e1 75%);background-position:0 0,10px 10px;background-size:20px 20px}'
	});

	await expect(page.locator('figure')).toHaveScreenshot('transparent-markers.png');
});

test('every wire declaring a closed marker paints one', async ({ page }) => {
	/*
	 * The batching defect this covers was invisible to the fixtures above because
	 * each of them gives its wires a distinct colour, which puts every wire in a
	 * batch of its own. Four arrowheads in one colour is the case that failed.
	 */
	await mountSchematic(
		page,
		`port:L1 "a" at (70,70) #blue
port:R1 "a" at (430,70) #blue
port:L2 "b" at (70,160) #blue
port:R2 "b" at (430,160) #blue
port:L3 "c" at (70,250) #blue
port:R3 "c" at (430,250) #blue
port:L4 "d" at (70,340) #blue
port:R4 "d" at (430,340) #blue
L1.out -> R1.in #blue [arrow]
L2.out -> R2.in #blue [arrow]
L3.out -> R3.in #blue [marker-start=dot marker-end=arrow]
L4.out -> R4.in #blue [marker-start=dot marker-end=arrow]`,
		{ width: 500, height: 410 },
		'Batched markers'
	);

	await expect(page.locator('figure')).toHaveScreenshot('batched-markers.png');
});

test('a reversal bus routes every trace into its own channel', async ({ page }) => {
	/* Four wires that each cross all the others: unroutable before the router
	   stopped scoring a channel it could not legally reuse. */
	await mountSchematic(
		page,
		`port:L0 "0" at (60,80) #blue
port:R0 "0" at (620,440) #blue
port:L1 "1" at (60,200) #cyan
port:R1 "1" at (620,320) #cyan
port:L2 "2" at (60,320) #amber
port:R2 "2" at (620,200) #amber
port:L3 "3" at (60,440) #emerald
port:R3 "3" at (620,80) #emerald
L0.out -> R0.in #blue [ortho]
L1.out -> R1.in #cyan [ortho]
L2.out -> R2.in #amber [ortho]
L3.out -> R3.in #emerald [ortho]`,
		{ width: 700, height: 520 },
		'Reversal bus'
	);

	await expect(page.locator('figure')).toHaveScreenshot('reversal-bus.png');
});

test('CNOT exposes two continuous qubit rails in every horizontal direction', async ({ page }) => {
	await mountSchematic(
		page,
		`cnot:RIGHT "CX" at (120,90) #purple
cnot:LEFT "CX" at (320,90) #emerald [orientation=left]`,
		{ width: 440, height: 180 },
		'Two-track CNOT'
	);

	await expect(page.locator('figure')).toHaveScreenshot('two-track-cnot.png');
});

test('inline standalone SVGs with distinct titles, descriptions, colons, and omitted fields expose distinct accessible names', async ({ page }) => {
	const src = 'resistor:R1 "10k" at (120, 120) #amber';
	const fixed = { bounds: { width: 400, height: 300 }, standalone: true } as const;
	const svgs = [
		compileSchematic(src, { title: 'T', standalone: true, description: 'First' }).svg,
		compileSchematic(src, { title: 'T', standalone: true, description: 'Second' }).svg,
		compileSchematic(src, { title: 'T', standalone: true, description: 'AC:in' }).svg,
		compileSchematic(src, { title: 'T:AC', standalone: true, description: 'in' }).svg,
		compileSchematic(src, { ...fixed, title: 'T', description: 'none' }).svg,
		compileSchematic(src, { ...fixed, title: 'T', labels: 'none' }).svg
	];
	await page.setContent(`<!doctype html><body>${svgs.join('')}</body>`);
	const images = page.getByRole('img');
	await expect(images).toHaveCount(6);
	await expect(images.nth(0)).toHaveAccessibleName('T First');
	await expect(images.nth(1)).toHaveAccessibleName('T Second');
	await expect(images.nth(2)).toHaveAccessibleName('T AC:in');
	await expect(images.nth(3)).toHaveAccessibleName('T:AC in');
	await expect(images.nth(4)).toHaveAccessibleName('T none');
	await expect(images.nth(5)).toHaveAccessibleName('T 1 component and 0 connections.');
});

test('standalone default-mode palette export paints every internal text marking visibly without a host stylesheet', async ({ page }) => {
	const src = [
		'meter:M1 at (100, 120) #blue [type=ammeter]',
		'meter:M2 at (300, 120) #amber [type=voltmeter]',
		'mux:X1 at (500, 120) #cyan',
		'load:L1 at (700, 120) #emerald [type=motor]',
		'controlled:CU1 at (100, 300) #purple [operator="Z"]',
		'qgate:Q1 "U" at (300, 300) #purple [parameter="\\theta"]',
		'and:G1 at (500, 300) #blue [standard=iec]',
		'ic:U1 "CPU" at (700, 300) #slate [left="a" right="y"]',
		'class:C1 "User" at (920, 300) #blue [attributes="id: int"]',
		'M1.out -> M2.in #blue [ortho label="I_1"]'
	].join('\n');
	const { svg } = compileSchematic(src, { title: 'Standalone markings', standalone: true, palette: 'dark' });
	expect(svg).not.toContain('<style');
	await page.setContent(`<!doctype html><body>${svg}</body>`);
	const textStyles = await page.locator('svg text').evaluateAll((els) =>
		els.map((el) => {
			const cs = getComputedStyle(el);
			const box = (el as SVGTextElement).getBBox();
			return {
				text: (el.textContent ?? '').trim(),
				fill: cs.fill,
				stroke: cs.stroke,
				w: box.width,
				h: box.height
			};
		})
	);
	expect(textStyles.length).toBeGreaterThanOrEqual(10);
	for (const item of textStyles) {
		expect(item.fill, `text "${item.text}" must have visible fill`).not.toBe('none');
		expect(item.fill, `text "${item.text}" must not be transparent`).not.toBe('rgba(0, 0, 0, 0)');
		expect(item.w, `text "${item.text}" must have non-zero width`).toBeGreaterThan(0);
		expect(item.h, `text "${item.text}" must have non-zero height`).toBeGreaterThan(0);
	}
	expect(textStyles.find((t) => t.text === 'A')?.fill).toBe('rgb(122, 168, 255)');
	expect(textStyles.find((t) => t.text === 'V')?.fill).toBe('rgb(242, 181, 88)');
	expect(textStyles.find((t) => t.text === 'MUX')?.fill).toBe('rgb(87, 215, 196)');
});

test('IEC inductors and two-winding transformers render crisply in embedded-css and dark palette modes', async ({ page }) => {
	const src = [
		'resistor:R1 "1 k\\Omega" at (100, 120) #amber [standard=iec]',
		'inductor:L1 "10 mH" at (280, 120) #purple [standard=iec]',
		'inductor:L2 "22 mH" at (460, 120) #purple [standard=iec]',
		'transformer:T1 "10:1" at (140, 260) #blue [dots=same]',
		'transformer:T2 "1:1" at (320, 260) #emerald [core=air dots=opposite]',
		'transformer:T3 "2:1" at (500, 260) #purple'
	].join('\n');
	for (const opts of [
		{ mode: 'embedded-css' as const, idPrefix: 'v19-css' },
		{ mode: 'default' as const, standalone: true, palette: 'dark' as const, idPrefix: 'v19-dark' }
	]) {
		const { svg } = compileSchematic(src, { title: 'Inductors and transformers', ...opts });
		await page.setContent(`<!doctype html><body>${svg}</body>`);
		const uses = await page.locator('svg g.schematic-component > use.schematic-component-vector').evaluateAll((els) =>
			els.map((el) => {
				const rect = el.getBoundingClientRect();
				return {
					href: el.getAttribute('href'),
					color: getComputedStyle(el).color,
					w: Math.round(rect.width),
					h: Math.round(rect.height)
				};
			})
		);
		const iecInductors = uses.filter((u) => u.href === `#${opts.idPrefix}-symbol-inductor-iec`);
		expect(iecInductors, opts.idPrefix).toHaveLength(2);
		for (const u of iecInductors) {
			expect(u.w, opts.idPrefix).toBeGreaterThanOrEqual(84);
			expect(u.h, opts.idPrefix).toBeGreaterThanOrEqual(16);
			if (opts.palette === 'dark') expect(u.color, opts.idPrefix).toBe('rgb(180, 144, 245)');
		}

		const xfmrs = uses.filter((u) => u.href?.includes('symbol-transformer-'));
		expect(xfmrs, opts.idPrefix).toHaveLength(3);
		for (const u of xfmrs) {
			expect(u.w, opts.idPrefix).toBeGreaterThanOrEqual(84);
			expect(u.h, opts.idPrefix).toBeGreaterThanOrEqual(44);
		}
		if (opts.palette === 'dark') {
			expect(xfmrs[0]!.color).toBe('rgb(122, 168, 255)');
			expect(xfmrs[1]!.color).toBe('rgb(99, 217, 138)');
			expect(xfmrs[2]!.color).toBe('rgb(180, 144, 245)');
		}

		// Verify the symbol definitions themselves carry the filled IEC rectangle and polarity dots.
		const defRect = await page.locator(`#${opts.idPrefix}-symbol-inductor-iec rect[width="52"][height="16"]`).evaluate((el) => {
			const cs = getComputedStyle(el);
			const b = (el as SVGRectElement).getBBox();
			return { fill: cs.fill, w: b.width, h: b.height };
		});
		expect(defRect.fill, opts.idPrefix).not.toBe('none');
		expect(defRect.w, opts.idPrefix).toBe(52);
		expect(defRect.h, opts.idPrefix).toBe(16);

		const dots = await page.locator('svg defs circle[r="3"]').evaluateAll((els) =>
			els.map((el) => ({ cx: el.getAttribute('cx'), cy: el.getAttribute('cy'), fill: getComputedStyle(el).fill }))
		);
		expect(dots, opts.idPrefix).toHaveLength(4);
		for (const dot of dots) {
			expect(dot.fill, opts.idPrefix).not.toBe('none');
			expect(dot.fill, opts.idPrefix).not.toBe('rgba(0, 0, 0, 0)');
		}
	}
});

test('directed voltage and current annotations paint visibly without clipping in embedded-css and dark palette modes', async ({ page }) => {
	const src = [
		'source:V1 "12 V" at (100, 160) #blue [type=voltage-dc]',
		'resistor:R1 "1 k\\Omega" at (300, 160) #amber',
		'resistor:R2 "2 k\\Omega" at (480, 260) #amber [orientation=down]',
		'ground:G1 at (480, 420) #slate',
		'V1.positive -> R1.in #blue [ortho]',
		'R1.out -> R2.in #amber [ortho]',
		'R2.out -> G1.in #slate [ortho]',
		'voltage "V_R" across R1.in -> R1.out #amber [side=top style=arrow]',
		'voltage "V_{out}" across R2.in -> G1.in #emerald [side=right style=signs]',
		'current "I_1" along V1.positive -> R1.in #cyan [side=bottom pos=mid]'
	].join('\n');
	for (const opts of [
		{ mode: 'embedded-css' as const, idPrefix: 'anno-css' },
		{ mode: 'default' as const, standalone: true, palette: 'dark' as const, idPrefix: 'anno-dark' }
	]) {
		const { svg, sheet } = compileSchematic(src, { title: 'Directed annotations', ...opts });
		await page.setContent(`<!doctype html><body>${svg}</body>`);
		const boxes = await page.locator('svg g.schematic-annotation').evaluateAll((els) =>
			els.map((el) => {
				const b = (el as SVGGElement).getBBox();
				const txt = el.querySelector('text') as SVGTextElement | null;
				const path = el.querySelector('path') as SVGPathElement | null;
				return {
					x: b.x,
					y: b.y,
					w: b.width,
					h: b.height,
					text: txt?.textContent?.trim() ?? '',
					fill: txt ? getComputedStyle(txt).fill : 'none',
					stroke: path ? getComputedStyle(path).stroke : 'none'
				};
			})
		);
		expect(boxes, opts.idPrefix).toHaveLength(3);
		for (const box of boxes) {
			expect(box.w, `${opts.idPrefix} ${box.text}`).toBeGreaterThan(0);
			expect(box.h, `${opts.idPrefix} ${box.text}`).toBeGreaterThan(0);
			expect(box.fill, `${opts.idPrefix} ${box.text}`).not.toBe('none');
			expect(box.stroke, `${opts.idPrefix} ${box.text}`).not.toBe('none');
			expect(box.x, `${opts.idPrefix} ${box.text}`).toBeGreaterThanOrEqual(sheet.x);
			expect(box.y, `${opts.idPrefix} ${box.text}`).toBeGreaterThanOrEqual(sheet.y);
			expect(box.x + box.w, `${opts.idPrefix} ${box.text}`).toBeLessThanOrEqual(sheet.x + sheet.width);
			expect(box.y + box.h, `${opts.idPrefix} ${box.text}`).toBeLessThanOrEqual(sheet.y + sheet.height);
		}
	}
});
