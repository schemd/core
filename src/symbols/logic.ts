import { fail } from '../limits.js';
import {
	ADDER_TYPES,
	BUFFER_TYPES,
	BUS_TYPES,
	CLASSICAL_GATE_KINDS,
	DIGITAL_COMPONENT_KINDS,
	FLIPFLOP_TYPES,
	LOGIC_STATES,
	MUX_TYPES,
	type ClassicalGateComponent,
	type DigitalComponent
} from '../types.js';
import { blockPorts, blockExtents, byName, C, count, distributed, enumOption, fit, gateLabel, indexed, local, mapKinds, n, only, P, R, u, width, type KindDef, type LocalPort } from './common.js';

export const gateHeight = (c: ClassicalGateComponent): number => Math.max(3, c.inputs, c.outputs) * 16;

const gatePort = (c: ClassicalGateComponent, output: boolean, index: number): LocalPort => local(
	`${output ? 'out' : 'in'}${index + 1}`,
	output ? 48_000 : -48_000,
	distributed(index, output ? c.outputs : c.inputs, gateHeight(c) * 1000),
	output ? 1 : -1,
	0
);

const IEC_SYMBOLS: Readonly<Record<ClassicalGateComponent['kind'], string>> = {
	and: '&amp;', nand: '&amp;', or: '≥1', nor: '≥1', xor: '=1', xnor: '=1', not: '1'
};

// t is the absolute distance from the centre as a fraction of the half-height.
function boundary(c: ClassicalGateComponent, output: boolean, t: number): number {
	if (c.standard === 'iec') return output ? 32 : -32;
	if (c.kind === 'not') return output ? 30 - 60 * t : -30;
	if (!c.kind.endsWith('or')) return output ? 32 * Math.sqrt(1 - t * t) : -32;
	if (!output) return (c.kind[0] === 'x' ? -28 : -22) - 10 * t * t;
	const p = Math.sqrt(1 - t);
	return -32 + p * (70 - 6 * p);
}

const gate: KindDef<ClassicalGateComponent> = {
	parse(common, options, line) {
		only(options, 'inputs outputs standard', line);
		const standard = options.get('standard') ?? 'ieee';
		if (standard !== 'ieee' && standard !== 'iec') fail('standard must be ieee or iec.', line);
		return {
			...common,
			inputs: count(options.get('inputs'), common.kind === 'not' ? 1 : 2, 'inputs', line),
			outputs: count(options.get('outputs'), 1, 'outputs', line),
			standard
		} as ClassicalGateComponent;
	},
	extents: (c) => [48_000, gateHeight(c) * 500],
	ports(c) {
		const pts: LocalPort[] = [];
		for (let i = 0; i < c.inputs; i += 1) pts.push(gatePort(c, false, i));
		for (let i = 0; i < c.outputs; i += 1) pts.push(gatePort(c, true, i));
		return pts;
	},
	resolve(c, name) {
		const t = indexed(name, c.inputs, c.outputs);
		return t === undefined ? undefined : gatePort(c, t.output, t.index);
	},
	draw(c, p) {
		const h = gateHeight(c);
		const hm = h * 1000;
		const top = -h / 2;
		const bot = h / 2;
		const inv = c.kind[0] === 'n' || c.kind === 'xnor';
		let out =
			c.standard === 'iec'
				? R(p, -32, top, 64, h, 2)
				: c.kind === 'not'
					? P(p, `M -30 ${top} L 30 0 L -30 ${bot} Z`)
					: c.kind.endsWith('and')
						? P(p, `M -32 ${top} H 0 A 32 ${bot} 0 0 1 0 ${bot} H -32 Z`)
						: P(p, `M -32 ${top} Q 3 ${top} 32 0 Q 3 ${bot} -32 ${bot} Q -12 0 -32 ${top} Z`) +
							(c.kind[0] === 'x' ? P(p, `M -38 ${top} Q -18 0 -38 ${bot}`) : '');
		let bubbles = '', outputs = '';
		for (let i = 0; i < c.outputs; i++) {
			const y = distributed(i, c.outputs, hm);
			const x = boundary(c, true, Math.abs(y) * 2 / hm);
			if (inv) bubbles += C(p, u(x + 4), n(y), 4);
			outputs += P(p, `M ${u(x + (inv ? 8 : 0))} ${n(y)} H 48`);
		}
		out += bubbles;
		for (let i = 0; i < c.inputs; i++) {
			const y = distributed(i, c.inputs, hm);
			out += P(p, `M -48 ${n(y)} H ${u(boundary(c, false, Math.abs(y) * 2 / hm))}`);
		}
		return out + outputs;
	},
	// IEC text belongs to the instance, outside the rotated contour.
	inner: (c, palette) => c.standard === 'iec' ? gateLabel(c.color, IEC_SYMBOLS[c.kind], 14, 4, palette) : ''
};

const DIGITAL_DEFAULTS: Readonly<Record<DigitalComponent['kind'], readonly [number, number]>> = {
	buffer: [1, 1], logic: [0, 1], clock: [0, 1], flipflop: [3, 2], mux: [2, 1],
	encoder: [4, 2], decoder: [2, 4], register: [3, 2], counter: [3, 2], adder: [2, 2],
	comparator: [2, 3], bus: [1, 2]
};
const DIGITAL_VARIANTS: Readonly<Partial<Record<DigitalComponent['kind'], readonly [readonly string[], string?]>>> = {
	buffer: [BUFFER_TYPES], logic: [LOGIC_STATES, 'low'], flipflop: [FLIPFLOP_TYPES, 'd'],
	mux: [MUX_TYPES], adder: [ADDER_TYPES], bus: [BUS_TYPES, 'splitter']
};
const DIGITAL_LABELS: Readonly<Partial<Record<DigitalComponent['kind'], string>>> = {
	clock: 'CLK', encoder: 'ENC', decoder: 'DEC', register: 'REG', counter: 'CTR', comparator: 'CMP'
};
const LOGIC_TEXT: Readonly<Record<string, string>> = { high: '1', low: '0', 'high-z': 'Z', unknown: 'X' };

const range = (prefix: string, total: number) => Array.from({ length: total }, (_, i) => `${prefix}${i + 1}`);

function digitalSides(c: DigitalComponent) {
	const mk = (left: string[], right: string[], bottom: string[] = [], top: string[] = []) => ({ left, right, bottom, top });
	switch (c.kind) {
		case 'logic':
		case 'clock': return mk([], ['out']);
		case 'flipflop': {
			const v = c.variant;
			return mk(
				v === 'jk' ? ['j', 'k'] : v === 't' ? ['t'] : v === 'sr-latch' ? ['s', 'r'] : ['d'],
				['q', 'nq'],
				[v === 'sr-latch' ? 'enable' : 'clock'],
				v === 'd' || v === 't' ? ['preset', 'clear'] : ['preset']
			);
		}
		case 'register':
			return mk(['in', ...range('in', c.inputs).slice(1)], ['out', ...range('out', c.outputs).slice(1)], ['clock', 'enable'], ['clear']);
		case 'comparator': return mk(['in1', 'in2'], ['gt', 'eq', 'lt']);
		case 'bus':
			return c.variant === 'tap'
				? mk(['bus'], ['tap'])
				: c.variant === 'joiner'
					? mk(range('in', c.inputs), ['bus'])
					: mk(['bus'], range('out', c.outputs));
		default:
			return mk(
				range('in', c.inputs),
				range('out', c.outputs),
				c.kind === 'counter' ? ['clock', 'enable'] : c.kind === 'mux' ? ['select', 'enable'] : c.kind === 'buffer' && c.variant!.startsWith('tristate') ? ['enable'] : [],
				c.kind === 'counter' ? ['clear'] : []
			);
	}
}

// v1 enumerates the bottom row before the top on digital blocks.
const digitalOrder = ['left', 'right', 'bottom', 'top'] as const;
const digitalPorts = (c: DigitalComponent) => blockPorts(c, digitalSides(c), digitalOrder);

const digital: KindDef<DigitalComponent> = {
	parse(common, options, line, rotation) {
		const k = common.kind as DigitalComponent['kind'];
		only(options, 'type inputs outputs width fit', line);
		const source = k === 'logic' || k === 'clock';
		const fixed = k === 'buffer' || source;
		if (options.has('fit') && fixed) {
			fail(`Option fit is not supported for ${k}; it lines up the terminals of a block with several on one side.`, line);
		}
		const [di, do_] = DIGITAL_DEFAULTS[k];
		let inputs = count(options.get('inputs'), di || 1, 'inputs', line);
		let outputs = count(options.get('outputs'), do_, 'outputs', line);
		if (source && options.has('inputs')) fail(`${k} does not accept inputs.`, line);
		const bits = width(options.get('width'), k === 'bus' || k === 'register' ? 8 : 1, line);
		if (options.has('width') && k !== 'bus' && k !== 'register') fail(`Option width is not supported for ${k}.`, line);
		if (k === 'bus' && bits < 2) fail('Bus width must be at least 2.', line);
		const vars = DIGITAL_VARIANTS[k];
		const v = vars === undefined ? undefined : enumOption(options.get('type'), vars[0], line, 'type', vars[1]);
		if (v === undefined && options.has('type')) fail(`Option type is not supported for ${k}.`, line);
		if (k === 'adder' && v === 'full' && !options.has('inputs')) inputs = 3;
		if (k === 'mux' && v === 'demux') {
			if (!options.has('inputs')) inputs = 1;
			if (!options.has('outputs')) outputs = 2;
		}
		if (k === 'bus' && v === 'joiner' && !options.has('outputs')) outputs = 1;
		if (fixed && (inputs !== 1 || outputs !== 1)) {
			fail(`${k} has fixed terminal counts.`, line);
		}
		const comp = {
			...common,
			inputs: source ? 0 : inputs,
			outputs,
			width: bits,
			bodyWidth: fixed ? 56 : 84,
			bodyHeight: Math.max(52, Math.max(inputs, outputs) * 16 + 20),
			...rotation, ...fit(options, line)
		} as DigitalComponent;
		if (v !== undefined) comp.variant = v as NonNullable<DigitalComponent['variant']>;
		return comp;
	},
	extents: blockExtents,
	ports: digitalPorts,
	resolve(c, name) {
		const pts = digitalPorts(c);
		const exact = byName(pts, name);
		if (exact !== undefined) return exact;
		const { left, right } = digitalSides(c);
		if (c.kind === 'bus' && name === 'tap') return byName(pts, right[0]!);
		const t = indexed(name, left.length, right.length);
		return t === undefined ? undefined : byName(pts, (t.output ? right : left)[t.index]!);
	},
	draw(c, p) {
		if (c.kind === 'buffer') {
			const bubble = c.variant!.endsWith('inverter');
			return (
				P(p, `M -44 0 H -28 M -28 -22 L 24 0 -28 22 Z M ${bubble ? 32 : 24} 0 H 44${c.variant!.startsWith('schmitt') ? ' M-20 7H-6V-7H2M-14 7V-7H-6' : ''}`) +
				(bubble ? C(p, 28, 0, 4) : '') +
				(c.variant!.startsWith('tristate') ? P(p, 'M 0 42 V 10.154') : '')
			);
		}
		const w = c.bodyWidth * 1000;
		const h = c.bodyHeight * 1000;
		let stubs = '';
		for (const pt of digitalPorts(c)) {
			stubs += P(p, `M ${n(pt.x)} ${n(pt.y)} ${pt.ny === 0 ? `H ${n(pt.nx * (w / 2))}` : `V ${n(pt.ny * (h / 2))}`}`);
		}
		return R(p, n(-w / 2), n(-h / 2), c.bodyWidth, c.bodyHeight, 3) + stubs;
	},
	inner(c, palette) {
		if (c.kind === 'buffer') return '';
		const val = DIGITAL_LABELS[c.kind] ?? (c.kind === 'logic' ? LOGIC_TEXT[c.variant!]! : c.kind === 'adder' ? (c.variant === 'full' ? 'FA' : 'HA') : c.variant!.toUpperCase());
		return gateLabel(c.color, val, 11, 4, palette);
	},
	symbol: (c) =>
		`digital-${c.kind}-${c.variant ?? ''}-${c.inputs}-${c.outputs}-${c.bodyWidth}-${c.bodyHeight}${c.rows === undefined ? '' : `-${c.rows.left.join('_')}-${c.rows.right.join('_')}`}`
};

export const LOGIC_KINDS: Readonly<Record<string, KindDef<never>>> = {
	...mapKinds(CLASSICAL_GATE_KINDS, gate as unknown as KindDef<never>),
	...mapKinds(DIGITAL_COMPONENT_KINDS, digital as unknown as KindDef<never>)
};
