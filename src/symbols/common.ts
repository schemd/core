import { fail } from '../limits.js';
import { fmt, roundDiv, toMilli, type Turn } from '../geom.js';
import { mathLabelTextWidthAt } from '../math-label.js';
import { escapeXml } from '../xml.js';
import {
	type DigitalComponent, type IcComponent, type IntegratedCircuitPins,
	type SchematicColor,
	type SchematicComponent,
	type SchematicFit,
	type SchematicOrientation
} from '../types.js';

export const TURNS: Readonly<Record<string, Turn>> = { right: 0, down: 1, left: 2, up: 3 };
export const turnOf = (component: SchematicComponent): Turn => {
	const o = (component as { readonly orientation?: string }).orientation;
	return o === undefined ? 0 : TURNS[o]!;
};

export interface LocalPort {
	readonly id: string;
	readonly x: number;
	readonly y: number;
	readonly nx: number;
	readonly ny: number;
}

export interface CommonFields {
	readonly kind: string;
	readonly id: string;
	readonly label: string;
	readonly x: number;
	readonly y: number;
	readonly color: SchematicColor;
	readonly line: number;
}

export interface KindDef<C extends SchematicComponent = SchematicComponent> {
	readonly parse: (common: CommonFields, options: ReadonlyMap<string, string>, line: number, rotation?: { orientation: SchematicOrientation }) => C;
	readonly extents: (component: C) => readonly [number, number];
	readonly ports: (component: C) => readonly LocalPort[];
	readonly resolve: (component: C, name: string) => LocalPort | undefined;
	readonly draw: (component: C, paint: string, nodePaint: string) => string;
	readonly inner?: (component: C, palette?: Readonly<Record<string, string>>) => string;
	readonly symbol?: (component: C) => string | undefined;
}

export const TEXT_PAINT = 'fill="currentColor" stroke="none"';
export const LENGTH_FIT = 'lengthAdjust="spacingAndGlyphs"';
export const n = fmt;
export const u = (value: number): string => fmt(toMilli(value));
export const distributed = (index: number, count: number, span: number): number =>
	roundDiv((index + 1) * span * 2 - span * (count + 1), 2 * (count + 1));
export const local = (id: string, x: number, y: number, nx: number, ny: number): LocalPort => ({ id, x, y, nx, ny });
export const port = (id: string, x: number, y: number, nx: number, ny: number): LocalPort => local(id, x * 1000, y * 1000, nx, ny);
export const named = (source: LocalPort, id: string): LocalPort => ({ ...source, id });

export const SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type Side = (typeof SIDES)[number];
export const NORMALS: Readonly<Record<Side, readonly [number, number]>> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

export function blockPin(c: IcComponent | DigitalComponent, side: Side, index: number, pins: readonly string[]): LocalPort {
	const w = c.bodyWidth * 1000;
	const h = c.bodyHeight * 1000;
	const [nx, ny] = NORMALS[side];
	const lr = nx !== 0;
	const fitted = lr ? c.rows?.[side as 'left' | 'right'][index] : undefined;
	return lr
		? local(pins[index]!, nx * (w / 2 + 16_000), fitted === undefined ? distributed(index, pins.length, h) : toMilli(fitted), nx, ny)
		: local(pins[index]!, distributed(index, pins.length, w), ny * (h / 2 + 16_000), nx, ny);
}

export const blockExtents = (c: DigitalComponent | IcComponent) => [c.bodyWidth * 500 + 16_000, c.bodyHeight * 500 + 16_000] as const;

export function blockPorts(c: IcComponent | DigitalComponent, pins: IntegratedCircuitPins, sides: readonly Side[]) {
	const ports: LocalPort[] = [];
	for (const side of sides) {
		const list = pins[side];
		for (let i = 0; i < list.length; i++) ports.push(blockPin(c, side, i, list));
	}
	return ports;
}

export const P = (p: string, d: string): string => `<path ${p} d="${d}" />`;
export const C = (p: string, x: string | number, y: string | number, r: string | number): string => `<circle ${p} cx="${x}" cy="${y}" r="${r}" />`;
export const R = (p: string, x: string | number, y: string | number, w: string | number, h: string | number, rx?: string | number): string =>
	`<rect ${p} x="${x}" y="${y}" width="${w}" height="${h}"${rx === undefined ? '' : ` rx="${rx}"`} />`;
export const T = (cls: string, x: string | number, y: string | number, sz: number, body: string, pre = '', post = ''): string =>
	`<text class="${cls}" ${TEXT_PAINT} x="${x}" y="${y}"${pre} font-size="${sz}"${post}>${body}</text>`;

export function fitText(value: string, maximum: number, fontSize: number): string {
	return mathLabelTextWidthAt(value, fontSize) <= maximum ? '' : ` textLength="${Math.max(1, Math.floor(maximum))}" ${LENGTH_FIT}`;
}

export function colorAttributes(color: SchematicColor, extraClass = '', palette?: Readonly<Record<string, string>>): string {
	const suffix = extraClass === '' ? '' : ` ${extraClass}`;
	const fill = extraClass.includes('schematic-node-fill') ? ' fill="currentColor"' : '';
	const safe = color.kind === 'alias' ? color.value.replace(/[^a-z0-9-]/gi, '-') : '';
	const cls =
		color.kind === 'token'
			? `schematic-token--${color.value}`
			: color.kind === 'css'
				? 'schematic-token--custom'
				: `schematic-token--alias schematic-color--${safe}`;
	const head = `class="schematic-token ${cls}${suffix}"${fill}`;
	if (palette !== undefined) {
		const own = (k: string) => (Object.hasOwn(palette, k) ? palette[k] : undefined);
		const hex = color.kind === 'css' ? color.value : (own(color.value) ?? own('ink'));
		return `${head}${hex === undefined ? '' : ` color="${escapeXml(hex)}"`}`;
	}
	if (color.kind === 'token') return head;
	const v = color.kind === 'css' ? escapeXml(color.value) : `var(--schematic-color-${safe},var(--schematic-vector-fallback,currentColor))`;
	return `${head} style="color:${v};--schematic-vector:${v}"`;
}

export function includesValue<const T extends readonly string[]>(values: T, value: string): value is T[number] {
	return values.includes(value);
}

export function only(options: ReadonlyMap<string, string>, allowed: string, line: number): void {
	if (options.size === 0) return;
	const ok = ` ${allowed} `;
	for (const key of options.keys()) {
		if (!ok.includes(` ${key} `)) fail(`Option ${key} is not supported.`, line);
	}
}

export function enumOption<const T extends readonly string[]>(value: string | undefined, values: T, line: number, name = 'type', fallback: T[number] = values[0]!): T[number] {
	if (value === undefined) return fallback;
	if (!includesValue(values, value)) fail(`Option ${name} must be one of: ${values.join(', ')}.`, line);
	return value;
}

function intRange(value: string | undefined, fallback: number, max: number, name: string, line: number): number {
	if (value === undefined) return fallback;
	const v = Number(value);
	if (!/^\d+$/.test(value) || v < 1 || v > max) fail(`${name} must be an integer from 1 through ${max}.`, line);
	return v;
}

export const count = (value: string | undefined, fallback: number, name: string, line: number): number => intRange(value, fallback, 32, name, line);
export const width = (value: string | undefined, fallback: number, line: number): number => intRange(value, fallback, 256, 'width', line);

export function fit(options: ReadonlyMap<string, string>, line: number): { fit?: SchematicFit } {
	const value = options.get('fit');
	return value === undefined ? {} : { fit: enumOption(value, ['wires'], line, 'fit') };
}

export function indexed(name: string, inputs: number, outputs: number): { output: boolean; index: number } | undefined {
	if (name === 'in') return inputs > 0 ? { output: false, index: 0 } : undefined;
	if (name === 'out') return { output: true, index: 0 };
	const m = /^(in|out)([1-9]\d*)$/.exec(name);
	if (m === null) return undefined;
	const index = Number(m[2]) - 1;
	const output = m[1] === 'out';
	return index < (output ? outputs : inputs) ? { output, index } : undefined;
}

export const byName = (ports: readonly LocalPort[], name: string): LocalPort | undefined => ports.find((e) => e.id === name);

export const gateLabel = (color: SchematicColor, body: string, size = 11, y = 4, palette?: Readonly<Record<string, string>>): string =>
	`<text ${colorAttributes(color, 'schematic-gate-symbol', palette)} ${TEXT_PAINT} x="0" y="${y}" text-anchor="middle" font-size="${size}">${body}</text>`;

export const mapKinds = (keys: readonly string[], def: KindDef<never>): Record<string, KindDef<never>> =>
	Object.fromEntries(keys.map((k) => [k, def]));
