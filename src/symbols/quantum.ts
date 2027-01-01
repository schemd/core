import { fail } from '../limits.js';
import { mathLabelTextWidthAt, renderMathLabelTspans } from '../math-label.js';
import { QUANTUM_GATE_KINDS, QUANTUM_SPECIAL_KINDS, type QuantumGateComponent, type QuantumSpecialComponent } from '../types.js';
import { rotate, toMilli } from '../geom.js';
import { byName, C, colorAttributes, count, enumOption, fit, fitText, turnOf, indexed, local, mapKinds, n, only, P, port, R, T, u, type KindDef, type LocalPort } from './common.js';

export const trackCoordinate = (index: number, tracks: number): number => (2 * index - tracks + 1) * 9_000;
const railAt = (rails: readonly number[] | undefined, index: number, tracks: number): number => (rails === undefined ? trackCoordinate(index, tracks) : toMilli(rails[index]!));

const detailsOf = (c: QuantumGateComponent): string[] => [c.parameter, c.phase, c.matrix].filter((v): v is string => v !== undefined && v !== '');

export function gateDimensions(c: QuantumGateComponent): { bodyWidth: number; bodyHeight: number; stubExtent: number } {
	const details = detailsOf(c);
	let widest = details.length > 0 && c.kind === 'qgate' ? mathLabelTextWidthAt(c.label, 14) : 16;
	for (const d of details) widest = Math.max(widest, mathLabelTextWidthAt(d, 10));
	const bodyWidth = Math.max(50, Math.min(104, widest + 20));
	return { bodyWidth, bodyHeight: 50 + details.length * 15, stubExtent: bodyWidth / 2 + 23 };
}

const GATE_SYMBOLS: Readonly<Partial<Record<QuantumGateComponent['kind'], string>>> = {
	hadamard: 'H', xgate: 'X', ygate: 'Y', zgate: 'Z', sgate: 'S', sdg: 'S†',
	tgate: 'T', tdg: 'T†', sx: '√X', phase: 'P', rx: 'Rx', ry: 'Ry', rz: 'Rz', ugate: 'U'
};

function gatePorts(c: QuantumGateComponent): LocalPort[] {
	const stub = toMilli(gateDimensions(c).stubExtent);
	return [local('in', -stub, 0, -1, 0), local('out', stub, 0, 1, 0)];
}

const operator: KindDef<QuantumGateComponent> = {
	parse(common, options, line, rotation) {
		const kind = common.kind;
		only(options, kind === 'cnot' ? 'fit' : kind === 'hadamard' ? '' : 'parameter matrix phase', line);
		const comp = { ...common, ...rotation, ...fit(options, line) } as QuantumGateComponent;
		for (const k of ['parameter', 'matrix', 'phase'] as const) {
			const v = options.get(k);
			if (v !== undefined) comp[k] = v;
		}
		return comp;
	},
	extents(c) {
		const { bodyHeight, stubExtent } = gateDimensions(c);
		return [toMilli(stubExtent), bodyHeight * 500];
	},
	ports: gatePorts,
	resolve: (c, name) => byName(gatePorts(c), name),
	draw(c, p) {
		const { bodyWidth, bodyHeight, stubExtent } = gateDimensions(c);
		const half = bodyWidth / 2;
		return R(p, u(-half), u(-bodyHeight / 2), u(bodyWidth), u(bodyHeight), 3) + P(p, `M ${u(-stubExtent)} 0 H ${u(-half)} M ${u(half)} 0 H ${u(stubExtent)}`);
	},
	inner(c, palette) {
		const rows = [c.kind === 'qgate' ? c.label : GATE_SYMBOLS[c.kind]!, ...detailsOf(c)];
		const { bodyWidth } = gateDimensions(c);
		const start = -((rows.length - 1) * 15) / 2 + 4;
		return `<g ${colorAttributes(c.color, '', palette)}>${rows.map((v, i) => T(i === 0 ? 'schematic-gate-symbol' : 'schematic-quantum-detail', 0, start + i * 15, i === 0 ? 14 : 10, renderMathLabelTspans(v), ' text-anchor="middle"', fitText(v, bodyWidth - 12, i === 0 ? 14 : 10))).join('')}</g>`;
	},
	symbol(c) {
		const { bodyWidth, bodyHeight } = gateDimensions(c);
		return `quantum-shell-${bodyWidth}-${bodyHeight}`;
	}
};

// Uniform rails have a known span. Only fitted rails need a scan.
function railReach(rails: readonly number[] | undefined, tracks: number): number {
	if (!rails) return (tracks - 1) * 9_000;
	let reach = 0;
	for (const y of rails) reach = Math.max(reach, Math.abs(toMilli(y)));
	return reach;
}

// Preserve declaration order even when fit=wires reverses the rails.
function railPorts(c: QuantumGateComponent | QuantumSpecialComponent, tracks: number, controls: number, targets: number) {
	const pts: LocalPort[] = [];
	let lowest = 0;
	for (let i = 0; i < tracks; i++) {
		const y = railAt(c.rails, i, tracks);
		pts[i] = local('in' + (i + 1), -42_000, y, -1, 0);
		pts[tracks + i] = local('out' + (i + 1), 42_000, y, 1, 0);
		if (y > pts[lowest]!.y) lowest = i;
	}
	for (let i = 0; i < controls + targets; i++) {
		const id = (i < controls ? 'control' : 'target') + (c.kind === 'cnot' ? '' : i + 1 - (i < controls ? 0 : controls));
		pts.push(local(id, 0, pts[i]!.y, 0, tracks > 1 && i === lowest ? 1 : -1));
	}
	return pts;
}

const cnotPorts = (c: QuantumGateComponent) => railPorts(c, 2, 1, 1);

const cnot: KindDef<QuantumGateComponent> = {
	parse: operator.parse,
	extents: (c) => [42_000, railReach(c.rails, 2) + 15_000],
	ports: cnotPorts,
	resolve: (c, name) => byName(cnotPorts(c), name === 'in' ? 'in1' : name === 'out' ? 'out1' : name),
	draw: (c, p, np) => drawRails(c, p, np, 2, 1),
	symbol: (c) => (c.rails === undefined ? 'cnot' : `cnot-${c.rails.join('_')}`)
};

const COUNTED = new Set(['controlled', 'cz', 'cphase', 'toffoli', 'swap']);
const MULTI = new Set([...COUNTED, 'barrier', 'delay']);
const tracksOf = (c: QuantumSpecialComponent): number => Math.max(c.wires, c.controls + c.targets);

const single = [port('in', -40, 0, -1, 0), port('out', 40, 0, 1, 0)];
const fixed: Readonly<Record<string, LocalPort[]>> = {
	prepare: [single[1]!],
	measure: [...single, port('classical', 0, 34, 0, 1)],
	control: [port('in', -42, 0, -1, 0), port('out', 42, 0, 1, 0), port('control', 0, 0, 0, -1)]
};
const specialPorts = (c: QuantumSpecialComponent) =>
	MULTI.has(c.kind) ? railPorts(c, tracksOf(c), c.controls, c.targets) : fixed[c.kind] ?? single;

const controlMark = (control: QuantumSpecialComponent['controlType'], p: string, np: string, y: number) =>
	control === 'classical' ? R(np, -5, n(y - 5_000), 10, 10) : C(control === 'negative' ? p : np, 0, n(y), 5);

function drawRails(c: QuantumGateComponent | QuantumSpecialComponent, p: string, np: string,
	tracks: number, controls: number, control?: QuantumSpecialComponent['controlType']): string {
	const { kind, rails } = c;
	const boxed = kind === 'controlled' || kind === 'cphase';
	const delay = kind === 'delay';
	const half = kind === 'controlled' ? 24 : 7;
	let lines = '', marks = '';
	let top = 0, bot = 0;
	// Fitted rails can be out of order. Join adjacent marks by position
	// while keeping the control and target identities in source order.
	const order = rails?.map((_, i) => i).sort((a, b) => rails[a]! - rails[b]!);
	for (let j = 0; j < tracks; j++) {
		const i = order?.[j] ?? j;
		const y = railAt(rails, i, tracks);
		const ys = n(y);
		const height = boxed ? (i < controls ? 5_000 : 7_000) : 0;
		const gap = boxed ? (i < controls ? 5 : half) : delay ? 12 : 0;
		lines += `M -42 ${ys} H ${gap ? `-${gap} M ${gap} ${ys} H ` : ''}42`;
		if (boxed && j) lines += `M0 ${n(bot)}V${n(y - height)}`;
		if (!j) top = y;
		bot = y + height;
		if (kind === 'swap') marks += P(p, `M-6 ${n(y - 6_000)}l12 12m0-12l-12 12`);
		else if (boxed) marks += i < controls ? controlMark(control, p, np, y) : R(p, -half, n(y - 7_000), half * 2, 14, 2);
		else if (kind === 'cz' || i < controls) marks += C(np, 0, ys, 5);
		else if (kind === 'toffoli' || kind === 'cnot') marks += C(p, 0, ys, 7) + P(p, `M0 ${n(y - 7_000)}v14`);
	}
	if (tracks === 1 && !rails) { top = -8_000; bot = 8_000; }
	const path = P(p, lines);
	if (kind === 'barrier') return path + P(p + ' stroke-dasharray="4 3"', `M 0 ${n(top - 8_000)} V ${n(bot + 8_000)}`);
	if (delay) return path + R(p, -12, n(top - 7_000), 24, n(bot - top + 14_000), 2);
	return path + (boxed ? '' : P(p, `M 0 ${n(top)} V ${n(bot)}`)) + marks;
}

const special: KindDef<QuantumSpecialComponent> = {
	parse(common, options, line, rotation) {
		const { kind } = common;
		only(options, 'control operator controls targets wires width fit', line);
		if (options.has('fit') && !MULTI.has(kind)) fail(`Option fit is not supported for ${kind}; it lines up the rails of a gate that spans several qubits.`, line);
		const disallow = (k: string, ok: boolean) => {
			if (options.has(k) && !ok) fail(`Option ${k} is not supported for ${kind}.`, line);
		};
		const counted = COUNTED.has(kind);
		const register = kind === 'classical-register';
		const hasControl = kind === 'control' || kind === 'controlled';
		disallow('control', hasControl);
		disallow('operator', kind === 'controlled');
		if ((options.has('controls') || options.has('targets')) && !counted) fail(`Control/target counts are not supported for ${kind}.`, line);
		const timing = MULTI.has(kind) && !counted;
		disallow('wires', timing);
		disallow('width', register);

		// Validate the control before the counts, preserving v1 diagnostic order.
		const controlType = enumOption(options.get('control'), ['positive', 'negative', 'classical'] as const, line, 'control');
		const ctrl = counted && kind !== 'swap' ? 1 : 0;
		const comp = {
			...common,
			controls: count(options, 'controls', kind === 'toffoli' ? 2 : ctrl, line),
			targets: count(options, 'targets', kind === 'swap' ? 2 : ctrl, line),
			wires: count(options, 'wires', timing ? 2 : 1, line),
			width: count(options, 'width', register ? 8 : 1, line),
			...rotation, ...fit(options, line)
		} as QuantumSpecialComponent;
		if (register && comp.width < 2) fail('Classical register width must be at least 2.', line);
		if (hasControl) comp.controlType = controlType;
		const op = options.get('operator');
		if (op !== undefined) comp.operator = op;
		return comp;
	},
	extents(c) {
		if (c.kind === 'measure') return [42_000, 34_000];
		return [42_000, Math.max(24_000, railReach(c.rails, tracksOf(c)) + 14_000)];
	},
	ports: specialPorts,
	resolve(c, name) {
		const pts = specialPorts(c);
		if (!MULTI.has(c.kind)) {
			if (c.kind === 'reset' && /^(in|out)1$/.test(name)) name = name.slice(0, -1);
			return byName(pts, name);
		}
		const tracks = tracksOf(c);
		const t = indexed(name, tracks, tracks);
		return t !== undefined ? pts[(t.output ? tracks : 0) + t.index] : byName(pts, name);
	},
	draw(c, p, np) {
		switch (c.kind) {
			case 'measure': return P(p, 'M -40 0 H -22 M 22 0 H 40 M 0 22 V 34') + R(p, -22, -22, 44, 44, 3) + P(p, 'M -12 8 A 15 15 0 0 1 12 8 M 0 8 L 11 -9');
			case 'prepare': return P(p, 'M40 0H10L-10-10V10L10 0');
			case 'reset': return P(p, 'M -40 0 H -18 M 18 0 H 40') + R(p, -18, -18, 36, 36, 3) + P(p, 'M 9 -8 A 12 12 0 1 0 10 7 M 9 -8 H 1 M 9 -8 V 0');
			case 'control': return P(p, 'M-42 0H-5M5 0H42') + controlMark(c.controlType, p, np, 0);
			case 'classical-bit':
			case 'classical-register': return P(p, 'M -40 -2 H 40 M -40 2 H 40');
		}
		return drawRails(c, p, np, tracksOf(c), c.controls, c.controlType);
	},
	inner(c, palette) {
		const op = c.kind === 'cphase' ? 'P' : c.operator;
		if (!op) return '';
		const text = renderMathLabelTspans(op), fit = fitText(op, 44, 10);
		// Long names follow the box on vertical wires. Keep single letters upright.
		const turn = turnOf(c), vertical = op.length > 1 && turn % 2;
		const textTurn = vertical ? (turn === 1 ? 0 : 2) : turn;
		const tracks = tracksOf(c);
		let out = '';
		for (let i = 0; i < c.targets; i++) {
			const { x, y } = rotate({ x: 0, y: railAt(c.rails, c.controls + i, tracks) }, textTurn);
			out += T('schematic-gate-symbol', n(x), n(y + 3500), 10, text, ' text-anchor="middle"', fit);
		}
		return `<g ${colorAttributes(c.color, '', palette)}${vertical ? ' transform="rotate(90)"' : ''}>${out}</g>`;
	},
	symbol: (c) => `quantum-${c.kind}-${c.controlType ?? ''}-${c.controls}-${c.targets}-${c.wires}${c.rails === undefined ? '' : `-${c.rails.join('_')}`}`
};

export const QUANTUM_KINDS: Readonly<Record<string, KindDef<never>>> = {
	...mapKinds(QUANTUM_GATE_KINDS, operator as unknown as KindDef<never>),
	cnot: cnot as unknown as KindDef<never>,
	...mapKinds(QUANTUM_SPECIAL_KINDS, special as unknown as KindDef<never>)
};
