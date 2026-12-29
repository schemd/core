/** @internal */
export const UNIT = 1000;

/** @internal */
export interface IPoint {
	readonly x: number;
	readonly y: number;
}

export interface IRect {
	readonly minX: number;
	readonly minY: number;
	readonly maxX: number;
	readonly maxY: number;
}

/** @internal */
export type Turn = 0 | 1 | 2 | 3;

/** @internal */
export function roundDiv(numerator: number, denominator: number): number {
	const rounded = Math.floor(Math.abs(numerator) / denominator + 0.5);
	return numerator < 0 ? -rounded : rounded;
}

/** @internal */
export function toMilli(value: number): number {
	return Number.isInteger(value) ? value * UNIT + 0 : roundDiv(value * UNIT, 1);
}

/** @internal */
export function fromMilli(value: number): number {
	return value / UNIT;
}

/** @internal */
export function fmt(value: number): string {
	return value === 0 ? '0' : String(value / UNIT);
}

/** @internal */
export function bsearch(length: number, before: (index: number) => boolean, low = 0): number {
	let high = length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (before(mid)) low = mid + 1;
		else high = mid;
	}
	return low;
}

/** @internal */
export function lowerBound(values: ArrayLike<number>, target: number, low = 0): number {
	let high = values.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (values[mid]! < target) low = mid + 1;
		else high = mid;
	}
	return low;
}

/** @internal */
export const epKey = (e: { readonly componentId: string; readonly port: string }): string => `${e.componentId}.${e.port}`;
/** @internal */
export const indexById = <T extends { readonly id: string }>(items: readonly T[]): Map<string, T> => new Map(items.map((item) => [item.id, item]));

/** @internal */
export interface MutableRect {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

/** @internal */
export const emptyRect = (): MutableRect => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

/** @internal */
export function growRect(r: MutableRect, x0: number, y0: number, x1 = x0, y1 = y0): void {
	if (x0 < r.minX) r.minX = x0;
	if (y0 < r.minY) r.minY = y0;
	if (x1 > r.maxX) r.maxX = x1;
	if (y1 > r.maxY) r.maxY = y1;
}

/** @internal */
export function spanOf(a: IPoint, b: IPoint): IRect {
	return {
		minX: a.x < b.x ? a.x : b.x,
		minY: a.y < b.y ? a.y : b.y,
		maxX: a.x > b.x ? a.x : b.x,
		maxY: a.y > b.y ? a.y : b.y
	};
}

/** @internal */
export function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
	const list = map.get(key);
	if (list === undefined) map.set(key, [value]);
	else list.push(value);
}

/** @internal */
export const cmpText = (a: string, b: string): number => +(a > b) - +(a < b);

/** @internal */
export function unions(count: number): { find(index: number): number; tie(map: Map<string, number>, key: string, index: number): void } {
	const parent = new Int32Array(count);
	for (let i = 0; i < count; i += 1) parent[i] = i;
	const find = (i: number): number => {
		while (parent[i] !== i) {
			parent[i] = parent[parent[i]!]!;
			i = parent[i]!;
		}
		return i;
	};
	return {
		find,
		tie(map, key, i) {
			const o = map.get(key);
			if (o === undefined) map.set(key, i);
			else {
				const a = find(i);
				const b = find(o);
				if (a !== b) parent[a > b ? a : b] = a < b ? a : b;
			}
		}
	};
}

/** @internal */
export function rotate(point: IPoint, turn: Turn): IPoint {
	const x = point.x + 0;
	const y = point.y + 0;
	return turn === 0 ? { x, y } : turn === 1 ? { x: 0 - y, y: x } : turn === 2 ? { x: 0 - x, y: 0 - y } : { x: y, y: 0 - x };
}

/** @internal */
export function overlaps(l: IRect, r: IRect): boolean {
	return l.minX < r.maxX && l.maxX > r.minX && l.minY < r.maxY && l.maxY > r.minY;
}

/** @internal */
export function contains(outer: IRect, inner: IRect): boolean {
	return outer.minX <= inner.minX && outer.minY <= inner.minY && outer.maxX >= inner.maxX && outer.maxY >= inner.maxY;
}

/** @internal */
export function inflate(rect: IRect, margin: number): IRect {
	return { minX: rect.minX - margin, minY: rect.minY - margin, maxX: rect.maxX + margin, maxY: rect.maxY + margin };
}

/** @internal */
export function axisSegmentEntersRect(a: IPoint, b: IPoint, rect: IRect): boolean {
	return a.y === b.y
		? a.y > rect.minY && a.y < rect.maxY && Math.max(a.x, b.x) > rect.minX && Math.min(a.x, b.x) < rect.maxX
		: a.x > rect.minX && a.x < rect.maxX && Math.max(a.y, b.y) > rect.minY && Math.min(a.y, b.y) < rect.maxY;
}

/** @internal */
export function segmentEntersRect(a: IPoint, b: IPoint, rect: IRect): boolean {
	if (a.y === b.y || a.x === b.x) return axisSegmentEntersRect(a, b, rect);
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const x1 = (rect.minX - a.x) / dx;
	const x2 = (rect.maxX - a.x) / dx;
	const y1 = (rect.minY - a.y) / dy;
	const y2 = (rect.maxY - a.y) / dy;
	const low = Math.max(0, Math.min(x1, x2), Math.min(y1, y2));
	const high = Math.min(1, Math.max(x1, x2), Math.max(y1, y2));
	return low < high && high > 0 && low < 1;
}

/** @internal */
export function orientation(a: IPoint, b: IPoint, c: IPoint): number {
	const abx = b.x - a.x;
	const aby = b.y - a.y;
	const acx = c.x - a.x;
	const acy = c.y - a.y;
	const limit = 67_108_864;
	if (Math.abs(abx) < limit && Math.abs(aby) < limit && Math.abs(acx) < limit && Math.abs(acy) < limit) {
		const v = abx * acy - aby * acx;
		return v > 0 ? 1 : v < 0 ? -1 : 0;
	}
	const v = BigInt(abx) * BigInt(acy) - BigInt(aby) * BigInt(acx);
	return v > 0n ? 1 : v < 0n ? -1 : 0;
}

function onSegment(a: IPoint, b: IPoint, p: IPoint): boolean {
	return Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
}

/** @internal */
export function segmentContact(a: IPoint, b: IPoint, c: IPoint, d: IPoint): 'cross' | 'touch' | undefined {
	const o1 = orientation(a, b, c);
	const o2 = orientation(a, b, d);
	const o3 = orientation(c, d, a);
	const o4 = orientation(c, d, b);
	if (o1 !== o2 && o3 !== o4) return o1 === 0 || o2 === 0 || o3 === 0 || o4 === 0 ? 'touch' : 'cross';
	if ((o1 === 0 && onSegment(a, b, c)) || (o2 === 0 && onSegment(a, b, d)) || (o3 === 0 && onSegment(c, d, a)) || (o4 === 0 && onSegment(c, d, b))) {
		return 'touch';
	}
	return undefined;
}

/** @internal */
export function parseMilli(text: string): number {
	const point = text.indexOf('.');
	if (point < 0) {
		const v = Number(text) * UNIT;
		return v === 0 ? 0 : v;
	}
	const neg = text.charCodeAt(0) === 45;
	const start = neg || text.charCodeAt(0) === 43 ? 1 : 0;
	const whole = start === point ? 0 : Number(text.slice(start, point));
	const frac = text.slice(point + 1);
	let val = whole * UNIT + Number((frac + '000').slice(0, 3));
	if (frac.length > 3 && frac.charCodeAt(3) >= 53) val += 1;
	return neg && val !== 0 ? -val : val;
}
