import { performance } from 'node:perf_hooks';

import { compileSchematic, renderSchematic } from '../dist/index.js';

const encoder = new TextEncoder();
const MAX_MEDIAN_MS = new Map([
	['simple-rc', 2],
	['maximum-512-components', 30],
	['dense-16x16-routing', 75],
	/*
	 * A twelve-wire reversal bus: the case 0.x needed seven rip-up passes and a
	 * bundle rescue to place, and the one that prices contention. Since 1.0 it
	 * routes in the first pass, so this ceiling now guards the net router's
	 * search on a crowded channel rather than a retry loop.
	 */
	['contended-12-wire-bus', 120],
	['serpentine-long-route', 40],
	['vertical-stack-8000', 40]
]);

const simpleSource = `source:VIN "AC" at (90,150) #blue [type=voltage-ac]
resistor:R1 "1 k\\Omega" at (280,150) #amber
junction:VOUT "Vout" at (470,150) #cyan
capacitor:C1 "100 nF" at (470,290) #cyan [orientation=down]
ground:GND "0 V" at (650,390) #slate
VIN.positive -> R1.in #blue [line]
R1.out -> VOUT.node #amber [line]
VOUT.node -> C1.in #cyan [ortho]
C1.out -> GND.in #slate [ortho]`;

const maximumComponentSource = Array.from(
	{ length: 512 },
	(_, index) =>
		`resistor:R${index} "R" at (${100 + (index % 32) * 120},${100 + Math.floor(index / 32) * 120}) #amber [orientation=${['right', 'down', 'left', 'up'][index % 4]}]`
).join('\n');

const denseLines = [];
for (let index = 0; index < 16; index += 1) {
	const y = 120 + index * 70;
	const x = 200 + index * 80;
	denseLines.push(`port:L${index} "L" at (60,${y}) #blue`);
	denseLines.push(`port:R${index} "R" at (1540,${y}) #emerald [orientation=left]`);
	denseLines.push(`port:T${index} "T" at (${x},110) #cyan [orientation=down]`);
	denseLines.push(`port:B${index} "B" at (${x},1190) #purple [orientation=up]`);
}
for (let index = 0; index < 16; index += 1) {
	denseLines.push(`L${index}.out -> R${index}.in #blue [ortho]`);
	denseLines.push(`T${index}.out -> B${index}.in #purple [ortho]`);
}
const denseRoutingSource = denseLines.join('\n');

/*
 * A full reversal bus: every trace crosses every other, so no source order routes
 * it and the rip-up path is the only thing that places it. Twelve wires is the
 * widest this router reaches, and it costs seven passes.
 */
const contendedBusLines = [];
for (let index = 0; index < 12; index += 1) {
	contendedBusLines.push(`port:L${index} "L" at (80,${100 + index * 140}) #blue`);
	contendedBusLines.push(`port:R${index} "R" at (1200,${100 + (11 - index) * 140}) #blue`);
}
for (let index = 0; index < 12; index += 1) {
	contendedBusLines.push(`L${index}.out -> R${index}.in #blue [ortho]`);
}
const contendedBusSource = contendedBusLines.join('\n');

/*
 * A 40-baffle sealed serpentine corridor: forces a single orthogonal wire to
 * make 80+ bends around staggered walls, pricing long-route assembly and
 * self-intersection validation independently of multi-wire crossing grids.
 */
const serpentineCols = 40;
const serpentineW = 220 + serpentineCols * 130 + 160;
const serpentineH = 400;
const serpentineLines = ['port:A "A" at (80, 120) #blue'];
for (let c = 0; c < serpentineCols; c += 1) {
	const x = 220 + c * 130;
	const gapBottom = c % 2 === 0;
	const yStart = gapBottom ? 4 : 80;
	const yEnd = gapBottom ? serpentineH - 80 : serpentineH - 4;
	serpentineLines.push(`note:W${c} "W" at (${x}, ${Math.round((yStart + yEnd) / 2)}) #slate [width=96 height=${yEnd - yStart}]`);
}
serpentineLines.push(`port:B "B" at (${serpentineW - 80}, 120) #emerald [orientation=left]`);
serpentineLines.push('A.out -> B.in #blue [ortho]');
const serpentineSource = serpentineLines.join('\n');

/*
 * A single-column stack of 8,000 junctions: every body shares one x extent,
 * guarding 2D spatial indexing in geometry validation against x-only O(n^2) sweeps.
 */
const verticalStackSource = Array.from(
	{ length: 8_000 },
	(_, index) => `junction:J${index} "j" at (128,${32 + 64 * index}) #blue`
).join('\n');

const repeatedSource = (count) =>
	Array.from(
		{ length: count },
		(_, index) =>
			`resistor:R${index} "R" at (${100 + (index % 16) * 120},${100 + Math.floor(index / 16) * 120}) #amber [orientation=${['right', 'down', 'left', 'up'][index % 4]}]`
	).join('\n');

function median(values) {
	const sorted = [...values].sort((left, right) => left - right);
	return sorted[Math.floor(sorted.length / 2)];
}

function measure(name, source, options, iterations) {
	for (let index = 0; index < 5; index += 1) compileSchematic(source, options);
	const samples = [];
	let svgBytes = 0;
	for (let index = 0; index < iterations; index += 1) {
		const startedAt = performance.now();
		const result = compileSchematic(source, options);
		samples.push(performance.now() - startedAt);
		svgBytes = result.metrics.svgBytes;
	}
	return {
		name,
		medianMs: Math.round(median(samples) * 1000) / 1000,
		svgBytes
	};
}

const repeatedOne = compileSchematic(repeatedSource(1), {
	bounds: { width: 2048, height: 640 },
	title: 'Repeated symbol benchmark',
	idPrefix: 'repeat'
});
const repeatedSixtyFour = compileSchematic(repeatedSource(64), {
	bounds: { width: 2048, height: 640 },
	title: 'Repeated symbol benchmark',
	idPrefix: 'repeat'
});

// Isolate repeated rendering. Branch lookup should cost the same at either end.
function annotatedRendering(start) {
	const source = Array.from({ length: 2048 }, (_, i) =>
		`resistor:L${i} at (100,${100+i*100}) #amber\nresistor:R${i} at (350,${100+i*100}) #amber\nL${i}.out -> R${i}.in #amber [line]`);
	for (let i = start; i < start + 512; i++) source.push(`current "I" along L${i}.out -> R${i}.in`);
	const options = { title: 'Annotated branches', labels: 'none', idPrefix: 'p' };
	const doc = compileSchematic(source.join('\n'), options).document;
	const samples = [];
	for (let i = -4; i < 19; i++) {
		const t = performance.now();
		renderSchematic(doc, options);
		if (i >= 0) samples.push(performance.now() - t);
	}
	return Number(median(samples).toFixed(3));
}

const report = {
	annotationRenderMs: { first512: annotatedRendering(0), last512: annotatedRendering(1536) },
	runtime: process.version,
	platform: `${process.platform}-${process.arch}`,
	benchmarks: [
		measure(
			'simple-rc',
			simpleSource,
			{ bounds: { width: 760, height: 460 }, title: 'RC benchmark', idPrefix: 'simple' },
			25
		),
		measure(
			'maximum-512-components',
			maximumComponentSource,
			{ bounds: { width: 4096, height: 2200 }, title: 'Maximum benchmark', idPrefix: 'maximum' },
			9
		),
		measure(
			'dense-16x16-routing',
			denseRoutingSource,
			{ bounds: { width: 1600, height: 1300 }, title: 'Dense routing benchmark', idPrefix: 'dense' },
			9
		),
		measure(
			'contended-12-wire-bus',
			contendedBusSource,
			{ bounds: { width: 1400, height: 2000 }, title: 'Contended routing benchmark', idPrefix: 'bus' },
			5
		),
		measure(
			'serpentine-long-route',
			serpentineSource,
			{ bounds: { width: serpentineW, height: serpentineH }, title: 'Long serpentine route benchmark', idPrefix: 'serpentine' },
			9
		),
		measure(
			'vertical-stack-8000',
			verticalStackSource,
			{ bounds: { width: 256, height: 1_048_576 }, labels: 'none', title: 'Vertical stack benchmark', idPrefix: 'vstack' },
			5
		)
	],
	repeatedSymbols: {
		oneSvgBytes: encoder.encode(repeatedOne.svg).byteLength,
		sixtyFourSvgBytes: encoder.encode(repeatedSixtyFour.svg).byteLength,
		incrementalBytesPerAdditionalInstance:
			Math.round(((encoder.encode(repeatedSixtyFour.svg).byteLength - encoder.encode(repeatedOne.svg).byteLength) / 63) * 1000) / 1000
	}
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
for (const benchmark of report.benchmarks) {
	const limit = MAX_MEDIAN_MS.get(benchmark.name);
	if (limit !== undefined && benchmark.medianMs > limit) {
		throw new Error(
			`${benchmark.name} median ${benchmark.medianMs} ms exceeds the ${limit} ms regression ceiling.`
		);
	}
}
