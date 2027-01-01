import { fail } from '../limits.js';
import { toMilli } from '../geom.js';
import { escapeXml } from '../xml.js';
import { renderMathLabelTspans } from '../math-label.js';
import {
	AMPLIFIER_TYPES,
	DIODE_TYPES,
	ELECTRICAL_COMPONENT_KINDS,
	GROUND_STYLES,
	LOAD_TYPES,
	METER_TYPES,
	PASSIVE_KINDS,
	PASSIVE_TYPES,
	POWER_TYPES,
	PROTECTION_TYPES,
	RESONATOR_TYPES,
	SCHEMATIC_STANDARDS,
	SOURCE_TYPES,
	SWITCH_TYPES,
	TRANSFORMER_CORES,
	TRANSFORMER_DOTS,
	TRANSISTOR_TYPES,
	type DiodeComponent,
	type ElectricalComponent,
	type GroundComponent,
	type IcComponent,
	type IntegratedCircuitPins,
	type PassiveComponent,
	type PortComponent,
	type TransformerComponent,
	type TransistorComponent
} from '../types.js';
import {
	byName,
	C,
	colorAttributes,
	distributed,
	enumOption,
	fit,
	fitText,
	gateLabel,
	mapKinds,
	n,
	named,
	only,
	P,
	port,
	R,
	T,
	width,
	type KindDef,
	type LocalPort
} from './common.js';

const IN = port('in', -42, 0, -1, 0);
const OUT = port('out', 42, 0, 1, 0);
const twoTerminal = (ports: readonly [LocalPort, LocalPort], aliases: Readonly<Record<string, 0 | 1>>) => ({
	ports: () => ports,
	resolve: (_: unknown, name: string) => ports[aliases[name]!]
});

const PASSIVE_ALLOWED: Readonly<Record<PassiveComponent['kind'], readonly string[]>> = {
	resistor: PASSIVE_TYPES.slice(0, 6),
	capacitor: [PASSIVE_TYPES[0], PASSIVE_TYPES[1], PASSIVE_TYPES[6]],
	inductor: [PASSIVE_TYPES[0], PASSIVE_TYPES[7], PASSIVE_TYPES[8]]
};
// Integer triangles are precomputed on their shafts. nodePaint supplies the
// fill. In embedded CSS .schematic-token also sets stroke, even on a filled
// path, so suppress just that stroke without changing dots or other symbols.
const heads = (np: string, d: string) => P(np + ' stroke-opacity="0"', d);
const variable = (p: string, np: string) => P(p, 'M-20 20L20-20') + heads(np, 'M20-20l-3 7-4-4Z');

// Two parallel rays. Only the LED emits light.
const rays = (p: string, np: string, out: boolean) => P(p, 'M-4-16L7-27M16-16L27-27') +
	heads(np, out ? 'M7-27l-3 7-4-4ZM27-27l-3 7-4-4Z' : 'M-4-16l3-7 4 4ZM16-16l3-7 4 4Z');

const EXTRA_EY: Readonly<Record<string, number>> = {
	thermistor: 19,
	variable: 20,
	rheostat: 20,
	scr: 22,
	coupled: 24,
	transformer: 24,
	triac: 25,
	ldr: 27,
	potentiometer: 28,
	led: 30,
	photodiode: 30
};

const passive: KindDef<PassiveComponent> = {
	parse(common, options, line) {
		const k = common.kind as PassiveComponent['kind'];
		only(options, k === 'capacitor' ? 'type' : 'type standard', line);
		const passiveType = enumOption(options.get('type'), PASSIVE_ALLOWED[k], line) as PassiveComponent['passiveType'];
		const rawStd = options.get('standard');
		const standard = rawStd === undefined ? undefined : enumOption(rawStd, SCHEMATIC_STANDARDS, line, 'standard');
		if (k === 'inductor' && passiveType !== 'fixed' && standard === 'iec') {
			fail(`Option standard=iec is not supported for inductor type ${passiveType}; allowed values: ieee.`, line);
		}
		return {
			...common,
			...(passiveType === 'fixed' ? {} : { passiveType: passiveType! }),
			...(standard === undefined ? {} : { standard })
		} as PassiveComponent;
	},
	extents: (c) => [42_000, (EXTRA_EY[c.passiveType ?? ''] ?? 18) * 1000],
	...twoTerminal([IN, OUT], { in: 0, left: 0, l: 0, out: 1, right: 1, r: 1 }),
	draw(c, p, np) {
		const v = c.passiveType ?? 'fixed';
		if (c.kind === 'resistor') {
			const iec = c.standard === 'iec';
			const base = iec
				? P(p, 'M -42 0 H -26 M 26 0 H 42') + R(p, -26, -10, 52, 20)
				: P(p, 'M -42 0 H -26 L -20 -12 L -10 12 L 0 -12 L 10 12 L 20 -12 L 26 0 H 42');
			switch (v) {
				case 'fixed': return base;
				case 'thermistor': return base + P(p, 'M-26 19H-16L16-19');
				case 'ldr': return base + rays(p, np, false);
				case 'potentiometer':
					// The wiper touches the lower edge of the box or a valley of the zigzag.
					return base + P(p, iec ? 'M 0 28 V 10' : 'M 10 28 V 12') + heads(np, (iec ? 'M0 10' : 'M10 12') + 'l5 10h-10Z');
				default: return base + variable(p, np);
			}
		}
		if (c.kind === 'capacitor') {
			const plates = v === 'polarized' ? 'Q1 0 7 18M-21-12H-13M-17-16V-8M4' : 'V18M7';
			return P(p, 'M-42 0H-7M-7-18V18M7-18' + plates + ' 0H42') + (v === 'variable' ? variable(p, np) : '');
		}
		if (c.standard === 'iec') {
			return P(p, 'M -42 0 H -26 M 26 0 H 42') + R(np, -26, -8, 52, 16);
		}
		const base = P(p, 'M-42 0H-28c0-16 14-16 14 0 0-16 14-16 14 0 0-16 14-16 14 0 0-16 14-16 14 0H42');
		return v === 'fixed'
			? base
			: base + P(p, 'M-28 12c0 16 14 16 14 0 0 16 14 16 14 0 0 16 14 16 14 0 0 16 14 16 14 0' + (v === 'transformer' ? 'M-33 5H33M-33 8H33' : ''));
	},
	symbol: (c) => `${c.passiveType === undefined ? c.kind : `${c.kind}-${c.passiveType}`}${c.standard === 'iec' ? '-iec' : ''}`
};

// Each suffix finishes the horizontal lead from the cathode pin, then draws
// the extra marks. The varactor lead stops at its outer plate, clear of the gap.
const DIODE_END: Readonly<Record<string, string>> = {
	schottky: '10M10-16H16V-10M10 16H4V10',
	zener: '10M4-20L10-16M10 16L16 20',
	varactor: '16M16-16V16',
	scr: '10M10 10L22 22H34'
};

const diode: KindDef<DiodeComponent> = {
	parse(common, options, line) {
		only(options, 'type', line);
		return { ...common, diodeType: enumOption(options.get('type'), DIODE_TYPES, line) } as DiodeComponent;
	},
	extents: (c) => [42_000, (EXTRA_EY[c.diodeType] ?? 20) * 1000],
	...twoTerminal([port('anode', -42, 0, -1, 0), port('cathode', 42, 0, 1, 0)], { anode: 0, a: 0, cathode: 1, k: 1, c: 1 }),
	draw(c, p, np) {
		if (c.diodeType === 'triac') return P(p, 'M-42 0H-14V-18L14-9-14 0V18M42 0H14V18L-14 9 14 0V-18M14 12L27 25H34');
		const type = c.diodeType;
		return P(p, 'M-42 0H-14V-16L10 0-14 16V0M10-16V16M42 0H' + (DIODE_END[type] ?? 10)) +
			(type === 'led' || type === 'photodiode' ? rays(p, np, type === 'led') : '');
	},
	symbol: (c) => `diode-${c.diodeType}`
};

const CONTROL = port('base', -42, 0, -1, 0);
const UPPER = port('collector', 42, -22, 1, 0);
const LOWER = port('emitter', 42, 22, 1, 0);
const BJT_PORTS = [CONTROL, UPPER, LOWER] as const;
const FET_PORTS = [named(CONTROL, 'gate'), named(UPPER, 'drain'), named(LOWER, 'source')] as const;
const TRANSISTOR_NAMES: Readonly<Record<string, 0 | 1 | 2>> = {
	base: 0, gate: 0, b: 0, g: 0, collector: 1, drain: 1, c: 1, d: 1, emitter: 2, source: 2, e: 2, s: 2
};

const transistor: KindDef<TransistorComponent> = {
	parse(common, options, line) {
		only(options, 'type', line);
		return { ...common, transistorType: enumOption(options.get('type'), TRANSISTOR_TYPES, line) } as TransistorComponent;
	},
	extents: () => [42_000, 38_000],
	ports: (c) => (c.transistorType === 'npn' || c.transistorType === 'pnp' ? BJT_PORTS : FET_PORTS),
	resolve: (c, name) => transistor.ports(c)[TRANSISTOR_NAMES[name]!],
	draw(c, p, np) {
		const t = c.transistorType, reverse = t[0] === 'p';
		const ring = C(p, 0, 0, 30);
		const jfet = t.endsWith('jfet');
		if (jfet || t.endsWith('mos')) {
			// A JFET has a gate arrow. A MOSFET has an insulated gate and a
			// segmented enhancement channel with the body tied to source.
			return ring + P(p, 'M-4-13H12V-22H42M-4 13H12V22H42' + (jfet
				? 'M-42 0H-4M-4-18V18'
				: 'M-42 0H-12M-12-18V18M-4-18V-8M-4-4V4M-4 8V18M-4 0H12V13')) +
				heads(np, jfet ? reverse ? 'M-16 0l10-5v10Z' : 'M-4 0l-10-5v10Z'
					: reverse ? 'M10 0l-10-5v10Z' : 'M-2 0l10-5v10Z');
		}
		// BJTs and IGBTs share 45-degree legs. Only the IGBT gate is insulated.
		return ring + P(p, 'M-8-18V18M-8-6L8-22H42M-8 6L8 22H42M-42 0' +
			(t.endsWith('igbt') ? 'H-16M-16-18V18' : 'H-8')) +
			heads(np, reverse ? 'M-4 10l10 4-6 6Z' : 'M4 18l-10-4 6-6Z');
	},
	symbol: (c) => `transistor-${c.transistorType}`
};

const boundary: KindDef<PortComponent> = {
	parse(common, options, line) {
		only(options, 'width', line);
		const bits = width(options.get('width'), 1, line);
		return { ...common, ...(bits === 1 ? {} : { width: bits }) } as PortComponent;
	},
	extents: () => [42_000, 18_000],
	...twoTerminal([IN, OUT], { in: 0, out: 1 }),
	draw: (_, p) => P(p, 'M -42 0 H -24 M 24 0 H 42 M -24 -16 H 14 L 24 0 L 14 16 H -24 Z')
};

const GROUND_IN = port('in', 0, -42, 0, -1);
const GROUND_PORTS = [GROUND_IN] as const;
const GROUND_PATHS: Readonly<Record<GroundComponent['groundStyle'], string>> = {
	signal: 'M -15 -10 H 15 L 0 15 Z',
	earth: 'M -20 -10 H 20 M -13 -3 H 13 M -6 4 H 6',
	chassis: 'M -20 -10 H 20 M -14 -10 L -20 2 M 0 -10 L -6 2 M 14 -10 L 8 2'
};

const ground: KindDef<GroundComponent> = {
	parse(common, options, line) {
		only(options, 'style', line);
		return { ...common, groundStyle: enumOption(options.get('style'), GROUND_STYLES, line, 'style', 'signal') } as GroundComponent;
	},
	extents: () => [22_000, 42_000],
	ports: () => GROUND_PORTS,
	resolve: (_, name) => (name === 'in' ? GROUND_IN : undefined),
	draw: (c, p) => P(p, 'M 0 -42 V -10') + P(p, GROUND_PATHS[c.groundStyle]),
	symbol: (c) => `ground-${c.groundStyle}`
};

const NODE = port('node', 0, 0, -1, 0);
const NODE_PORTS = [NODE] as const;
const IO_PORTS = [IN, OUT] as const;
const ELEC_TYPES: Readonly<Record<string, readonly string[]>> = {
	source: SOURCE_TYPES,
	power: POWER_TYPES,
	switch: SWITCH_TYPES,
	protection: PROTECTION_TYPES,
	amplifier: AMPLIFIER_TYPES,
	resonator: RESONATOR_TYPES,
	meter: METER_TYPES,
	load: LOAD_TYPES
};
const ELEC_EXTENTS: Readonly<Record<string, readonly [number, number]>> = {
	junction: [5_000, 5_000],
	testpoint: [12_000, 12_000],
	connector: [32_000, 18_000],
	power: [32_000, 18_000],
	source: [42_000, 34_000],
	amplifier: [48_000, 36_000]
};
const VOLTAGE_SIGNS = ['voltage-dc', 'vcvs', 'ccvs'];
const PLUS_AT: Readonly<Record<string, readonly [number, number]>> = { right: [11, 0], down: [0, 11], left: [-11, 0], up: [0, -11] };
const SWITCH_PATHS: Readonly<Record<string, string>> = {
	spst: 'M-42 0H-24L20-12M24 0H42',
	'spst-closed': 'M-42 0H-24L24-4M24-8V4M24 0H42',
	// The blade rests on normally-closed (+12). The upper contact stays open.
	spdt: 'M-42 0H-24L26 12H42M26-12H42',
	pushbutton: 'M-42 0H-20M20 0H42M-20-9H20M0-9V-19M-9-19H9',
	'pushbutton-nc': 'M-42 0H-20V6H20V0H42M0 6V-14M-9-14H9',
	relay: 'M-42 0H-24L20-12M24 0H42M-12 34C-12 18 12 18 12 34M0 22V18M0 14V10M0 6V2M0-2V-7'
};
const GLYPHS: Readonly<Record<string, string>> = {
	'voltage-ac': 'M-13 0C-8-12-4-12 0 0S8 12 13 0',
	'voltage-pulse': 'M-14 8H-7V-8H7V8H14',
	'current-ac': 'M-9-11q5-8 9 0t9 0',
	lamp: 'M -15 -15 L 15 15 M 15 -15 L -15 15',
	speaker: 'M -12 -9 H -3 L 8 -19 V 19 L -3 9 H -12 Z M 13 -10 Q 22 0 13 10',
	buzzer: 'M -12 -9 H -3 L 8 -18 V 18 L -3 9 H -12 Z M 13 -8 L 20 -14 M 15 0 H 24 M 13 8 L 20 14'
};

const CONN_PORTS = [port('in', -32, 0, -1, 0), port('out', 32, 0, 1, 0)] as const;
const POWER_PORTS = [CONN_PORTS[0]] as const;
const SRC_PORTS = [named(IN, 'negative'), named(OUT, 'positive')] as const;
const DEP_SRC_PORTS = [...SRC_PORTS, port('control-positive', 0, -34, 0, -1), port('control-negative', 0, 34, 0, 1)] as const;
const SPDT_PORTS = [named(IN, 'common'), port('normally-open', 42, -12, 1, 0), port('normally-closed', 42, 12, 1, 0)] as const;
const RELAY_PORTS = [IN, OUT, port('coil1', -12, 34, 0, 1), port('coil2', 12, 34, 0, 1)] as const;
const AMP_PORTS = [port('positive', -48, -13, -1, 0), port('negative', -48, 13, -1, 0), port('out', 48, 0, 1, 0), port('v+', 0, -36, 0, -1), port('v-', 0, 36, 0, 1)] as const;

function electricalPorts(c: ElectricalComponent): readonly LocalPort[] {
	const v = c.variant ?? '';
	switch (c.kind) {
		case 'junction':
		case 'testpoint': return NODE_PORTS;
		case 'connector': return CONN_PORTS;
		case 'source': return v.endsWith('s') ? DEP_SRC_PORTS : SRC_PORTS;
		case 'power': return POWER_PORTS;
		case 'switch': return v === 'spdt' ? SPDT_PORTS : v === 'relay' ? RELAY_PORTS : IO_PORTS;
		case 'amplifier': return AMP_PORTS;
		default: return IO_PORTS;
	}
}

const electrical: KindDef<ElectricalComponent> = {
	parse(common, options, line) {
		const types = ELEC_TYPES[common.kind];
		if (!types) {
			only(options, '', line);
			return common as ElectricalComponent;
		}
		only(options, 'type', line);
		return { ...common, variant: enumOption(options.get('type'), types, line) as ElectricalComponent['variant'] } as ElectricalComponent;
	},
	extents: (c) => (c.kind === 'switch' ? [42_000, c.variant === 'relay' ? 34_000 : 20_000] : ELEC_EXTENTS[c.kind] ?? [42_000, 24_000]),
	ports: electricalPorts,
	resolve(c, name) {
		const pts = electricalPorts(c);
		const exact = byName(pts, name);
		if (exact) return exact;
		if (name === 'in') return pts[0];
		if (name === 'out') {
			return pts === NODE_PORTS ? { ...NODE, nx: 1 } : c.kind === 'source' ? pts[1] : c.kind === 'switch' ? OUT : undefined;
		}
		return undefined;
	},
	draw(c, p, np) {
		const v = c.variant ?? '';
		switch (c.kind) {
			case 'junction': return C(np, 0, 0, 4);
			case 'testpoint': return C(p, 0, 0, 9) + C(np, 0, 0, 2);
			case 'connector': return P(p, 'M -32 0 H -9 M 9 0 H 32') + C(p, 0, 0, 9);
			case 'power': return P(p, 'M -32 0 H 0 M 0 -13 V 13 M 0 -13 L 15 0 0 13');
			case 'switch': return P(p, SWITCH_PATHS[v]!);
			case 'protection':
				return v === 'breaker' ? P(p, 'M -42 0 H -18 M -18 0 L 18 -12 M 18 0 H 42') : P(p, 'M -42 0 H -24 M 24 0 H 42') + R(p, -24, -9, 48, 18, 4);
			case 'amplifier': return P(p, 'M -48 -13 H -30 M -48 13 H -30 M -30 -30 L 30 0 -30 30 Z M 30 0 H 48 M 0 -36 V -15 M 0 15 V 36 M -25 -17 H -17 M -21 -21 V -13 M -25 13 H -17');
			case 'resonator': return P(p, 'M -42 0 H -12 M -12 -18 V 18 M 12 -18 V 18 M 12 0 H 42') + R(p, -7, -14, 14, 28);
			default: {
				if (v === 'battery') return P(p, 'M -42 0 H -8 M -8 -10 V 10 M 8 -16 V 16 M 8 0 H 42');
				const current = v.startsWith('current') || v.endsWith('cs');
				const dep = v.endsWith('s');
				return P(p, 'M-42 0H-24M24 0H42' + (dep ? 'M-24 0L0-24 24 0 0 24ZM0-34V-24M0 24V34' : '') +
					(GLYPHS[v] ?? '') + (current ? 'M12 0H-12' : '')) + (dep ? '' : C(p, 0, 0, 24)) +
					(current ? heads(np, 'M-12 0l10-5v10Z') : '');
			}
		}
	},
	inner(c, palette) {
		if (c.kind === 'source') {
			if (!VOLTAGE_SIGNS.includes(c.variant!)) return '';
			const [x, y] = PLUS_AT[c.orientation ?? 'right']!;
			return P(colorAttributes(c.color, '', palette), `M ${x - 7} ${y} H ${x + 7} M ${x} ${y - 7} V ${y + 7} M ${-x - 7} ${-y} H ${-x + 7}`);
		}
		const label = c.variant === 'voltmeter' ? 'V' : c.variant === 'ammeter' ? 'A' : c.variant === 'motor' ? 'M' : '';
		return label ? gateLabel(c.color, label, 14, 5, palette) : '';
	},
	symbol: (c) => `${c.kind}-${c.variant ?? ''}`
};

const SIDES = ['left', 'right', 'top', 'bottom'] as const;
type Side = (typeof SIDES)[number];
const NORMALS: Readonly<Record<Side, readonly [number, number]>> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

export function icPin(c: IcComponent, side: Side, index: number): LocalPort {
	const pins = c.pins[side];
	const w = c.bodyWidth * 1000;
	const h = c.bodyHeight * 1000;
	const [nx, ny] = NORMALS[side];
	const lr = nx !== 0;
	const fitted = lr ? c.rows?.[side as 'left' | 'right'][index] : undefined;
	return lr
		? { id: pins[index]!, x: nx * (w / 2 + 16_000), y: fitted === undefined ? distributed(index, pins.length, h) : toMilli(fitted), nx, ny }
		: { id: pins[index]!, x: distributed(index, pins.length, w), y: ny * (h / 2 + 16_000), nx, ny };
}

const icPorts = (c: IcComponent): LocalPort[] => SIDES.flatMap((side) => c.pins[side].map((_, i) => icPin(c, side, i)));

const ic: KindDef<IcComponent> = {
	parse(common, options, line) {
		only(options, 'left right top bottom fit', line);
		const reg = new Set<string>();
		const side = (name: Side): readonly string[] => {
			const src = options.get(name);
			if (src === undefined || src.trim() === '') return [];
			const list = src.split(',').map((p) => p.trim());
			if (list.length > 64) fail(`${name} supports at most 64 IC pins.`, line);
			for (const pin of list) {
				if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(pin)) fail(`Invalid IC pin name ${pin || '(empty)'}.`, line);
				if (pin === 'in' || pin === 'out') fail(`IC pin ${pin} collides with the reserved ${pin} alias. Use ${pin}1 or another pin name.`, line);
				if (reg.has(pin)) fail(`Duplicate IC pin ${pin}.`, line);
				reg.add(pin);
			}
			return list;
		};
		const pins = Object.fromEntries(SIDES.map((s) => [s, side(s)])) as unknown as IntegratedCircuitPins;
		if (reg.size === 0) fail('An IC must declare at least one pin.', line);
		return {
			...common,
			pins,
			bodyWidth: Math.max(88, Math.max(pins.top.length, pins.bottom.length) * 22 + 24),
			bodyHeight: Math.max(64, Math.max(pins.left.length, pins.right.length) * 18 + 24),
			...fit(options, line)
		} as IcComponent;
	},
	extents: (c) => [c.bodyWidth * 500 + 16_000, c.bodyHeight * 500 + 16_000],
	ports: icPorts,
	resolve(c, name) {
		const pts = icPorts(c);
		if (name === 'in' || name === 'out') {
			const canon = byName(pts, `${name}1`);
			if (canon !== undefined) return named(canon, name);
			for (const side of name === 'in' ? (['left', 'top'] as const) : (['right', 'bottom'] as const)) {
				if (c.pins[side].length > 0) return named(icPin(c, side, 0), name);
			}
			return undefined;
		}
		return byName(pts, name);
	},
	draw(c, p) {
		const w = c.bodyWidth * 1000;
		const h = c.bodyHeight * 1000;
		let pins = '';
		for (const side of SIDES) {
			const list = c.pins[side];
			const [nx, ny] = NORMALS[side];
			const lr = nx !== 0;
			const sign = nx + ny;
			const neg = sign < 0;
			const span = lr ? w : h;
			const stub = n(sign * (span / 2 + 16_000));
			const body = n((sign * span) / 2);
			const [hd, tl] = neg ? [stub, body] : [body, stub];
			const lp = n(sign * (span / 2 - 5_000));
			const fitted = Math.max(8, (lr ? c.bodyWidth : c.bodyHeight) / 2 - 10);
			for (let i = 0; i < list.length; i += 1) {
				const pin = list[i]!;
				const fit = fitText(pin, fitted, 10);
				const esc = escapeXml(pin);
				const pt = icPin(c, side, i);
				if (lr) {
					pins += P(p, `M ${hd} ${n(pt.y)} H ${tl}`) + T('schematic-pin-label', lp, n(pt.y + 3_000), 10, esc, ` text-anchor="${neg ? 'start' : 'end'}"`, fit);
				} else {
					const x = n(pt.x);
					pins += P(p, `M ${x} ${hd} V ${tl}`) + T('schematic-pin-label', x, lp, 10, esc, ' text-anchor="start"', `${fit} transform="rotate(${neg ? 90 : -90} ${x} ${lp})"`);
				}
			}
		}
		return R(p, n(-w / 2), n(-h / 2), n(w), n(h), 3) + pins;
	},
	inner: (c) => T('schematic-gate-symbol', 0, 4, 12, renderMathLabelTspans(c.label), ' text-anchor="middle"', fitText(c.label, c.bodyWidth - 12, 12))
};

const TRANSFORMER_PORTS: readonly LocalPort[] = [
	port('primary-in', -42, -18, -1, 0),
	port('primary-out', -42, 18, -1, 0),
	port('secondary-in', 42, -18, 1, 0),
	port('secondary-out', 42, 18, 1, 0)
];

const transformer: KindDef<TransformerComponent> = {
	parse(common, options, line) {
		only(options, 'core dots', line);
		return {
			...common,
			core: enumOption(options.get('core'), TRANSFORMER_CORES, line, 'core'),
			dots: enumOption(options.get('dots'), TRANSFORMER_DOTS, line, 'dots')
		} as TransformerComponent;
	},
	extents: () => [42_000, 30_000],
	ports: () => TRANSFORMER_PORTS,
	resolve: (_, name) => byName(TRANSFORMER_PORTS, name),
	draw(c, p, np) {
		const coils = P(p, 'M-42-18H-18c14 0 14 12 0 12 14 0 14 12 0 12 14 0 14 12 0 12H-42' +
			'M42-18H18c-14 0-14 12 0 12-14 0-14 12 0 12-14 0-14 12 0 12H42');
		const core = c.core === 'iron' ? P(p, 'M -2 -22 V 22 M 2 -22 V 22') : '';
		const dots = c.dots === 'none' ? '' : C(np, -20, -24, 3) + C(np, 20, c.dots === 'same' ? -24 : 24, 3);
		return coils + core + dots;
	},
	symbol: (c) => `transformer-${c.core}-${c.dots}`
};

export const ELECTRICAL_KINDS: Readonly<Record<string, KindDef<never>>> = {
	...mapKinds(PASSIVE_KINDS, passive as unknown as KindDef<never>),
	diode,
	transistor,
	port: boundary,
	ground,
	...mapKinds(ELECTRICAL_COMPONENT_KINDS, electrical as unknown as KindDef<never>),
	ic,
	transformer
} as unknown as Readonly<Record<string, KindDef<never>>>;
