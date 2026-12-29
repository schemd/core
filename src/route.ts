import { append, axisSegmentEntersRect, bsearch, emptyRect, growRect, inflate, lowerBound, segmentContact, spanOf, type IPoint, type IRect } from './geom.js';

export const PITCH = 12_000;
const BEND = 100_000;
const CROSS = 48_000;
const MAX_AVOIDABLE_CROSSINGS = 2;
const CONTACT = 2_000_000;
const HISTORY = 1_000_000;
const SAME_NET_CROSSING = 20 * BEND;
const WINDOW_MARGIN = 8 * PITCH;
export const MAX_ROUTER_STATES = 2_000_000;

export interface RouterObstacle {
	readonly owner: number;
	readonly kind: 'body' | 'node' | 'expanded' | 'label';
	readonly rect: IRect;
}

export interface RouterTerminal {
	readonly owner: number;
	readonly point: IPoint;
	readonly escape: IPoint;
	/** Whether its wire may not turn within 12 units of it, as the marker there is that long. */
	readonly far?: boolean;
}

export interface RouterWire {
	readonly from: RouterTerminal;
	readonly to: RouterTerminal;
	readonly net: number;
	readonly group: number;
	readonly joinFrom: boolean;
	readonly joinTo: boolean;
	readonly meetFrom?: boolean;
	readonly meetTo?: boolean;
	readonly label?: (points: readonly IPoint[]) => IRect | undefined;
	/** What a reader sees of it, so that two wires between the same pins do not depend on the order of their lines. */
	readonly look: string;
}

export interface RouterFixed {
	readonly net: number;
	readonly a: IPoint;
	readonly b: IPoint;
}

export interface RouterInput {
	readonly bounds?: { readonly width: number; readonly height: number } | undefined;
	readonly obstacles: readonly RouterObstacle[];
	readonly wires: readonly RouterWire[];
	readonly fixed: readonly RouterFixed[];
	readonly attempts: number;
	readonly states?: number;
}

export interface RoutedWire {
	readonly points: readonly IPoint[];
	readonly junction?: IPoint;
}

export interface RouterResult {
	readonly wires: readonly RoutedWire[];
	readonly attempts: number;
	readonly rippedUp: readonly { readonly wire: number; readonly attempt: number }[];
	readonly failed?: number;
	readonly reason?: 'unroutable' | 'contention' | 'complexity';
}

interface Copper {
	readonly a: IPoint;
	readonly b: IPoint;
	readonly net: number;
	readonly unit: number;
	readonly stub: boolean;
	aId?: number;
	dead?: boolean;
}

function growTyped<T extends Uint32Array | Int32Array | Float64Array>(arr: T, cap: number): T {
	const out = new (arr.constructor as new (n: number) => T)(cap);
	out.set(arr);
	return out;
}

const CELL = 128_000;
const EMPTY: readonly never[] = [];

export class Buckets<T> {
	private readonly cells = new Map<number, number[]>();
	readonly items: T[] = [];
	private stamps = new Uint32Array(64);
	private epoch = 0;
	private readonly ids: number[] = [];
	private readonly out: T[] = [];

	add(item: T, rect: IRect): void {
		const id = this.items.push(item) - 1;
		if (id >= this.stamps.length) this.stamps = growTyped(this.stamps, this.stamps.length * 2);
		const x1 = Math.floor(rect.maxX / CELL);
		const y0 = Math.floor(rect.minY / CELL);
		const y1 = Math.floor(rect.maxY / CELL);
		for (let x = Math.floor(rect.minX / CELL); x <= x1; x += 1) {
			const base = (x + 16_384) * 32_768 + 16_384;
			for (let y = y0; y <= y1; y += 1) append(this.cells, base + y, id);
		}
	}

	query(rect: IRect, ordered = false): readonly T[] {
		const items = this.items;
		const len = items.length;
		if (len === 0) return items;
		const x0 = Math.floor(rect.minX / CELL);
		const x1 = Math.floor(rect.maxX / CELL);
		const y0 = Math.floor(rect.minY / CELL);
		const y1 = Math.floor(rect.maxY / CELL);
		const out = this.out;
		if (x0 === x1 && y0 === y1) {
			const b = this.cells.get((x0 + 16_384) * 32_768 + 16_384 + y0);
			if (b === undefined) return EMPTY;
			const n = b.length;
			out.length = n;
			for (let i = 0; i < n; i += 1) out[i] = items[b[i]!]!;
			return out;
		}
		if ((x1 - x0 + 1) * (y1 - y0 + 1) * 2 >= len) return items;
		const ep = ++this.epoch;
		const stamps = this.stamps;
		const ids = this.ids;
		ids.length = 0;
		let prev = -1;
		let unsorted = false;
		for (let x = x0; x <= x1; x += 1) {
			const base = (x + 16_384) * 32_768 + 16_384;
			for (let y = y0; y <= y1; y += 1) {
				const b = this.cells.get(base + y);
				if (b === undefined) continue;
				for (let i = 0; i < b.length; i += 1) {
					const id = b[i]!;
					if (stamps[id] === ep) continue;
					stamps[id] = ep;
					if (id < prev) unsorted = true;
					prev = id;
					ids.push(id);
				}
			}
		}
		if (ordered && unsorted) ids.sort((a, b) => a - b);
		out.length = ids.length;
		for (let i = 0; i < ids.length; i += 1) out[i] = items[ids[i]!]!;
		return out;
	}
}

type Axes = readonly [number, number, number, number];
interface Unit {
	readonly index: number;
	readonly net: number;
	readonly wires: readonly number[];
	readonly tree: boolean;
	own?: ReadonlySet<number>;
	escapes?: readonly IPoint[];
	pins?: readonly IPoint[];
	/** The ends of its wires that carry a marker 12 units long. */
	far?: Buckets<RouterTerminal>;
	/** Which of its wires go first: 1 those with a marker 12 units long, 2 the others that cannot join the net, 3 both. */
	first?: number;
}

const cmpText = (a: string, b: string): number => +(a > b) - +(a < b);

const findX = (pts: readonly IPoint[], lo: number): number => bsearch(pts.length, (m) => pts[m]!.x <= lo);

type AxisIndex = readonly [Map<number, number[]>, Map<number, number[]>];

function groupAxes(ids: Iterable<number>, pts: readonly IPoint[]): AxisIndex {
	const bx = new Map<number, number[]>();
	const by = new Map<number, number[]>();
	for (const id of ids) {
		const p = pts[id]!;
		append(bx, p.x, id);
		append(by, p.y, id);
	}
	for (const list of bx.values()) list.sort((a, b) => pts[a]!.y - pts[b]!.y);
	for (const list of by.values()) list.sort((a, b) => pts[a]!.x - pts[b]!.x);
	return [bx, by];
}

function walkSeg(idx: AxisIndex, pts: readonly IPoint[], a: IPoint, b: IPoint, visit: (id: number, v: number) => void): void {
	const h = a.y === b.y;
	const list = (h ? idx[1] : idx[0]).get(h ? a.y : a.x);
	if (list === undefined) return;
	const lo = h ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
	const hi = h ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
	for (let i = bsearch(list.length, (k) => (h ? pts[list[k]!]!.x : pts[list[k]!]!.y) < lo); i < list.length; i += 1) {
		const id = list[i]!;
		const v = h ? pts[id]!.x : pts[id]!.y;
		if (v > hi) break;
		visit(id, v);
	}
}

const axisOf = (t?: RouterTerminal): number => (t === undefined ? 0 : t.point.y !== t.escape.y ? 2 : t.point.x !== t.escape.x ? 1 : 0);
const faceOf = (t?: RouterTerminal): number => (t === undefined ? 0 : Math.sign(t.escape.x - t.point.x + t.escape.y - t.point.y));
const axesOf = (from: RouterTerminal | undefined, to: RouterTerminal): Axes => [axisOf(from), axisOf(to), faceOf(to), faceOf(from)];
const pointKey = (p: IPoint): string => `${p.x},${p.y}`;
const sameAs = (a: IPoint, b: IPoint): boolean => a.x === b.x && a.y === b.y;
const cmpPt = (a: IPoint, b: IPoint): number => a.x - b.x || a.y - b.y;
const manDist = (p: IPoint, q: IPoint): number => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
const aimsAt = (t: RouterTerminal, at: IPoint): boolean =>
	sameAs(t.point, t.escape) || (Math.sign(t.escape.x - t.point.x) === Math.sign(at.x - t.point.x) && Math.sign(t.escape.y - t.point.y) === Math.sign(at.y - t.point.y));

function uniqueSorted(values: number[]): number[] {
	values.sort((a, b) => a - b);
	return [...new Set(values)];
}

function axisCoordinates(specials: readonly number[], low: number, high: number, keepGap: number): number[] {
	const half = PITCH / 2;
	const sLen = specials.length;
	const out: number[] = [];
	let sp = lowerBound(specials, low);
	let near = sp;
	while (near > 0 && specials[near - 1]! > low - half) near -= 1;
	let prevSp = sp > 0 ? specials[sp - 1]! : low;
	for (let val = Math.ceil(low / PITCH) * PITCH; ; val += PITCH) {
		const mult = val <= high;
		while (sp < sLen && specials[sp]! <= high && (!mult || specials[sp]! < val)) {
			prevSp = specials[sp]!;
			out.push(specials[sp++]!);
		}
		if (!mult) return out;
		if (keepGap > 0 && val > prevSp + keepGap) {
			const nextSp = sp < sLen && specials[sp]! < high ? specials[sp]! : high;
			const target = Math.floor((nextSp - keepGap) / PITCH) * PITCH;
			if (target > val) val = target;
		}
		while (near < sLen && specials[near]! <= val - half) near += 1;
		if (near < sLen && specials[near]! < val + half) continue;
		out.push(val);
	}
}

const OTHER_H = 1;
const OTHER_V = 2;
const OTHER_END = 4;
const OWN = 8;
const SAME = 16;
const AVOID = 32;
const OTHER_ANY = OTHER_H | OTHER_V | OTHER_END;
const BH_HARD = 64;
const BH_SOFT = 128;
const BV_HARD = 256;
const BV_SOFT = 512;
const OH_OTHER = 1024;
const OH_SAME = 2048;
const OH_MASK = OH_OTHER | OH_SAME;
const OV_OTHER = 4096;
const OV_SAME = 8192;
const OV_MASK = OV_OTHER | OV_SAME;

let sGrid = new Uint16Array(0);
let sHistory = new Float64Array(0);
let sG = new Float64Array(0);
let sCross = new Int32Array(0);
let sPrev = new Int32Array(0);
let sStamp = new Int32Array(0);
let sEpoch = 0;
let hState = new Int32Array(64);
let hF = new Float64Array(64);
let hG = new Float64Array(64);
let hSize = 0;

function beginScratch(cells: number, hasHistory: boolean): void {
	if (cells > sGrid.length) {
		const cap = Math.max(cells, sGrid.length * 2);
		const q = cap * 4;
		sGrid = new Uint16Array(cap);
		sHistory = new Float64Array(cap);
		sG = new Float64Array(q);
		sCross = new Int32Array(q);
		sPrev = new Int32Array(q);
		sStamp = new Int32Array(q);
		sEpoch = 0;
	} else {
		sGrid.fill(0, 0, cells);
		if (hasHistory) sHistory.fill(0, 0, cells);
	}
}

function estimate(dx: number, dy: number, dir: number, end: number, face: number): number {
	if (dx === 0 && dy === 0) return 0;
	let bends: number;
	if (end === 0) {
		bends = dir === 0 ? (dx !== 0 && dy !== 0 ? 1 : 0) : dir === 1 ? (dy !== 0 ? 1 : 0) : dx !== 0 ? 1 : 0;
	} else {
		const ahead = (end === 1 ? dx : dy) * face;
		const aside = end === 1 ? dy : dx;
		const along = dir === end;
		if (aside === 0) bends = ahead > 0 ? (along ? 0 : dir !== 0 ? 1 : 0) : along ? 4 : 3;
		else if (ahead >= 0) bends = along ? 2 : 1;
		else bends = dir !== 0 && !along ? 3 : 2;
	}
	return (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy) + bends * BEND;
}

const tieLt = (g1: number, s1: number, g2: number, s2: number): boolean => g1 > g2 || (g1 === g2 && s1 < s2);
const heapLt = (f1: number, g1: number, s1: number, f2: number, g2: number, s2: number): boolean =>
	f1 < f2 || (f1 === f2 && tieLt(g1, s1, g2, s2));

const sRelaxed = new Set<number>();

function siftUp(i: number, st: number, g: number, f: number): void {
	const hs = hState;
	const hf = hF;
	const hg = hG;
	while (i > 0) {
		const p = (i - 1) >> 1;
		const pf = hf[p]!;
		if (f > pf || (f === pf && !tieLt(g, st, hg[p]!, hs[p]!))) break;
		hs[i] = hs[p]!;
		hf[i] = pf;
		hg[i] = hg[p]!;
		i = p;
	}
	hs[i] = st;
	hf[i] = f;
	hg[i] = g;
}

function heapPush(st: number, g: number, f: number): void {
	if (hSize === hState.length) {
		const cap = hSize * 2;
		hState = growTyped(hState, cap);
		hF = growTyped(hF, cap);
		hG = growTyped(hG, cap);
	}
	siftUp(hSize++, st, g, f);
}

function heapPop(): number {
	const hs = hState;
	const hf = hF;
	const hg = hG;
	const top = hs[0]!;
	const sz = --hSize;
	if (sz > 0) {
		let i = 0;
		for (;;) {
			const l = (i << 1) + 1;
			if (l >= sz) break;
			const r = l + 1;
			let c = l;
			if (r < sz) {
				const rf = hf[r]!;
				const fl = hf[l]!;
				if (rf < fl || (rf === fl && tieLt(hg[r]!, hs[r]!, hg[l]!, hs[l]!))) c = r;
			}
			hs[i] = hs[c]!;
			hf[i] = hf[c]!;
			hg[i] = hg[c]!;
			i = c;
		}
		siftUp(i, hs[sz]!, hg[sz]!, hf[sz]!);
	}
	return top;
}

export class RouterComplexityError extends Error {
	constructor(readonly wire: number) {
		super('router state budget exhausted');
	}
}

function collapse(points: readonly IPoint[], strict: boolean): IPoint[] | undefined {
	const out: IPoint[] = [];
	for (const p of points) {
		const last = out[out.length - 1];
		if (last !== undefined && sameAs(last, p)) continue;
		if (out.length >= 2) {
			const prev = out[out.length - 2]!;
			if ((prev.x === last!.x && last!.x === p.x) || (prev.y === last!.y && last!.y === p.y)) {
				if (strict && (last!.x - prev.x) * (p.x - last!.x) + (last!.y - prev.y) * (p.y - last!.y) < 0) return undefined;
				out[out.length - 1] = p;
				continue;
			}
		}
		out.push(p);
	}
	return out;
}

export const compact = (points: readonly IPoint[]): IPoint[] => collapse(points, false)!;

export function assembleSimple(raw: readonly IPoint[]): IPoint[] | undefined {
	const pts = collapse(raw, true);
	if (pts === undefined) return undefined;
	const n = pts.length;
	const closed = n > 2 && sameAs(pts[0]!, pts[n - 1]!);
	const okPair = (lo: number, hi: number): boolean =>
		hi <= lo + 1 ||
		(closed &&
			lo === 1 &&
			hi === n - 1 &&
			(pts[1]!.x - pts[0]!.x) * (pts[hi - 1]!.x - pts[0]!.x) + (pts[1]!.y - pts[0]!.y) * (pts[hi - 1]!.y - pts[0]!.y) <= 0);
	if (n <= 32) {
		for (let i = 1; i < n; i += 1) {
			for (let j = i + 2; j < n; j += 1) {
				if (!okPair(i, j) && segmentContact(pts[i - 1]!, pts[i]!, pts[j - 1]!, pts[j]!) !== undefined) return undefined;
			}
		}
		return pts;
	}
	const segs = new Buckets<number>();
	for (let i = 1; i < n; i += 1) {
		const a = pts[i - 1]!;
		const b = pts[i]!;
		const box = spanOf(a, b);
		for (const j of segs.query(box)) {
			if (!okPair(j, i) && segmentContact(pts[j - 1]!, pts[j]!, a, b) !== undefined) return undefined;
		}
		segs.add(i, box);
	}
	return pts;
}

export function routeWires(input: RouterInput): RouterResult {
	const wires = input.wires;
	const obstacles = new Buckets<RouterObstacle>();
	for (const ob of input.obstacles) obstacles.add(ob, ob.rect);
	let gapKeep = 0;
	let specialsX: number[] | undefined;
	let specialsY: number[] | undefined;
	let canvas: IRect | undefined;
	const ensureAxes = (): void => {
		if (specialsX !== undefined) return;
		const xsRaw: number[] = [];
		const ysRaw: number[] = [];
		const b = emptyRect();
		const note = (x: number, y: number): void => {
			xsRaw.push(x);
			ysRaw.push(y);
			growRect(b, x, y);
		};
		let maxLabel = 0;
		for (const ob of input.obstacles) {
			if (ob.kind === 'label') maxLabel = Math.max(maxLabel, ob.rect.maxX - ob.rect.minX, ob.rect.maxY - ob.rect.minY);
			else {
				note(ob.rect.minX, ob.rect.minY);
				note(ob.rect.maxX, ob.rect.maxY);
			}
		}
		gapKeep = Math.max((wires.length + 4) * PITCH, maxLabel + 2 * PITCH);
		for (const w of wires) {
			for (const { point, escape, far } of [w.from, w.to]) {
				note(point.x, point.y);
				note(escape.x, escape.y);
				if (far) for (const d of [-13_000, 13_000]) note(point.x + d, point.y + d);
			}
		}
		canvas =
			input.bounds !== undefined
				? (note(0, 0), note(input.bounds.width, input.bounds.height), { minX: 0, minY: 0, maxX: input.bounds.width, maxY: input.bounds.height })
				: { minX: b.minX - 4 * WINDOW_MARGIN, minY: b.minY - 4 * WINDOW_MARGIN, maxX: b.maxX + 4 * WINDOW_MARGIN, maxY: b.maxY + 4 * WINDOW_MARGIN };
		specialsX = uniqueSorted(xsRaw);
		specialsY = uniqueSorted(ysRaw);
	};
	const routes: (RoutedWire | undefined)[] = new Array(wires.length);
	const labels: (RouterObstacle | undefined)[] = new Array(wires.length);
	const unitOf = new Int32Array(wires.length);
	const copper = new Buckets<Copper>();
	const unitCopper: Copper[][] = [];
	const fixed = new Buckets<RouterFixed>();
	const labelIndex = new Buckets<RouterObstacle>();
	const history = new Map<string, number>();
	const contested = new Set<string>();
	let contact = Infinity;

	for (const f of input.fixed) fixed.add(f, spanOf(f.a, f.b));

	const groups = new Map<number, number[]>();
	const drafts: { net: number; wires: number[]; tree: boolean; a: IPoint; b: IPoint; sig?: string }[] = [];
	const sigOf = (d: (typeof drafts)[number]): string =>
		(d.sig ??= d.wires
			.map((i) => {
				const w = wires[i]!;
				return `${w.from.point.x},${w.from.point.y},${w.to.point.x},${w.to.point.y},${w.look}`;
			})
			.sort()
			.join(';'));
	const makeDraft = (members: number[], tree: boolean): void => {
		let best: IPoint | undefined;
		let second: IPoint | undefined;
		for (const i of members) {
			const w = wires[i]!;
			const swap = cmpPt(w.from.escape, w.to.escape) > 0;
			const low = swap ? w.to.escape : w.from.escape;
			const high = swap ? w.from.escape : w.to.escape;
			if (best === undefined || cmpPt(low, best) < 0 || (cmpPt(low, best) === 0 && cmpPt(high, second!) < 0)) {
				best = low;
				second = high;
			}
		}
		drafts.push({ net: wires[members[0]!]!.net, wires: members, tree, a: best!, b: second! });
	};
	for (let i = 0; i < wires.length; i += 1) {
		const g = wires[i]!.group;
		if (g < 0) makeDraft([i], false);
		else append(groups, g, i);
	}
	for (const members of groups.values()) makeDraft(members, true);
	drafts.sort((a, b) => cmpPt(a.a, b.a) || cmpPt(a.b, b.b) || cmpText(sigOf(a), sigOf(b)));
	const units: Unit[] = drafts.map((d, index) => {
		unitCopper.push([]);
		for (const wi of d.wires) unitOf[wi] = index;
		return { index, net: d.net, wires: d.wires, tree: d.tree };
	});

	const lay = (piece: Copper): void => {
		copper.add(piece, spanOf(piece.a, piece.b));
		unitCopper[piece.unit]!.push(piece);
	};

	const ripUp = (unit: Unit): void => {
		const kept: Copper[] = [];
		for (const p of unitCopper[unit.index]!) {
			if (p.stub) kept.push(p);
			else p.dead = true;
		}
		unitCopper[unit.index] = kept;
		for (const i of unit.wires) {
			routes[i] = undefined;
			labels[i] = undefined;
		}
	};

	const facing = (unit: Unit, wire: RouterWire): IPoint[] | undefined => {
		const a = wire.from.point;
		const b = wire.to.point;
		if ((a.x !== b.x && a.y !== b.y) || sameAs(a, b) || history.size > 0) return undefined;
		const fe = wire.from.escape;
		const te = wire.to.escape;
		const free = sameAs(a, fe) || sameAs(b, te);
		if (!aimsAt(wire.from, b) || !aimsAt(wire.to, a)) return undefined;
		if (free && manDist(a, b) < Math.max(2, manDist(a, fe) + manDist(b, te))) return undefined;
		const span = spanOf(a, b);
		for (const ob of obstacles.query(span)) {
			if (
				ob.kind === 'body' || (ob.owner !== wire.from.owner && ob.owner !== wire.to.owner)
					? axisSegmentEntersRect(a, b, ob.rect)
					: free && ob.kind === 'label' && axisSegmentEntersRect(fe, te, ob.rect)
			) {
				return undefined;
			}
		}
		for (const lb of labelIndex.query(span)) {
			if (labels[-1 - lb.owner] === lb && axisSegmentEntersRect(a, b, lb.rect)) return undefined;
		}
		const sx = Math.sign(b.x - a.x);
		const sy = Math.sign(b.y - a.y);
		const ia = free ? { x: a.x + sx, y: a.y + sy } : a;
		const ib = free ? { x: b.x - sx, y: b.y - sy } : b;
		let crosses = 0;
		for (const p of copper.query(span)) {
			/* v8 ignore next -- facing only runs when history is empty, where dead copper only exists after a soft pass-1 retry. */
			if (p.dead) continue;
			if (p.net === unit.net) {
				if (p.unit !== unit.index ? segmentContact(a, b, p.a, p.b) !== undefined : free && !(p.stub && (sameAs(p.a, a) || sameAs(p.a, b))) && segmentContact(ia, ib, p.a, p.b) !== undefined) {
					return undefined;
				}
				continue;
			}
			const c = segmentContact(a, b, p.a, p.b);
			if (c === undefined) continue;
			if (p.stub || c === 'touch') return undefined;
			crosses += 1;
		}
		if (crosses > 0 && crosses <= MAX_AVOIDABLE_CROSSINGS) return undefined;
		for (const f of fixed.query(span)) {
			if (f.net !== unit.net && segmentContact(a, b, f.a, f.b) !== undefined) return undefined;
		}
		return [a, b];
	};

	const search = (
		unit: Unit,
		sources: readonly IPoint[],
		target: IPoint,
		wireIndex: number,
		mode: 'tree' | 'point',
		conn?: Uint8Array,
		freePt?: IPoint,
		axes: Axes = [0, 0, 0, 0]
	): IPoint[] | undefined => {
		let flip = false;
		if (mode === 'point' && history.size === 0 && axes[1] !== 0) {
			const src = sources[0]!;
			const aside = axes[1] === 1 ? src.y - target.y : src.x - target.x;
			const toAhead = (axes[1] === 1 ? src.x - target.x : src.y - target.y) * axes[2];
			const fromAhead = axes[0] === 0 ? 1 : (axes[0] === 1 ? target.x - src.x : target.y - src.y) * axes[3];
			if (aside === 0 && toAhead < 0 && fromAhead > 0) {
				flip = true;
				sources = [target];
				target = src;
				axes = [axes[1], axes[0], axes[3], axes[2]];
			}
		}
		ensureAxes();
		if (unit.own === undefined) {
			const own = new Set<number>();
			const escRaw: IPoint[] = [];
			const pinRaw: IPoint[] = [];
			unit.far = new Buckets();
			const multiTree = unit.tree && unit.wires.length > 1;
			for (const wi of unit.wires) {
				for (const t of [wires[wi]!.from, wires[wi]!.to]) {
					own.add(t.owner);
					escRaw.push(t.escape);
					if (multiTree) pinRaw.push(t.point);
					if (t.far) unit.far.add(t, inflate(spanOf(t.point, t.point), 12_000));
				}
			}
			unit.own = own;
			unit.escapes = escRaw.sort(cmpPt);
			if (multiTree) unit.pins = pinRaw.sort(cmpPt);
		}
		const own = unit.own;
		const wire = wires[wireIndex]!;
		/* The price of a turn there on top of its bend. A marker 12 units long needs the run at it to be longer, so the wire
		   that carries it has no turn closer. The others of the net avoid one, as that wire may have to follow them. */
		const shut = (x: number, y: number): number => {
			const at = { x, y };
			return unit.far!.query(spanOf(at, at)).reduce((sum, t) => sum + (manDist(t.point, at) > 12_000 ? 0 : t === wire.from || t === wire.to ? Infinity : 2 * BEND), 0);
		};
		const esc = unit.escapes!;
		const cap = input.states ?? MAX_ROUTER_STATES;
		const searchWindow = (win: IRect): { path: IPoint[]; crossings: number; expanded: number; cost: number; priced: boolean } | undefined => {
			const hasHistory = history.size > 0;
			const kg = !hasHistory && labelIndex.items.length === 0 && fixed.items.length === 0 ? gapKeep : 0;
			const xs = axisCoordinates(specialsX!, win.minX, win.maxX, kg);
			const ys = axisCoordinates(specialsY!, win.minY, win.maxY, kg);
			const width = xs.length;
			const height = ys.length;
			const cells = width * height;
			beginScratch(cells, hasHistory);
			const idxOf = (arr: readonly number[], v: number): number => {
				const i = lowerBound(arr, v);
				return i < arr.length && arr[i] === v ? i : -1;
			};
			const col = (x: number): number => idxOf(xs, x);
			const row = (y: number): number => idxOf(ys, y);

			sRelaxed.clear();
			const relaxed = sRelaxed;
		const holdsEscape = (r: IRect): boolean => {
			for (let i = findX(esc, r.minX); i < esc.length && esc[i]!.x < r.maxX; i += 1) {
				if (esc[i]!.y > r.minY && esc[i]!.y < r.maxY) return true;
			}
			return false;
		};
		const grid = sGrid;
		const block = (r: IRect, soft = false): void => {
			if (r.maxX <= win.minX || r.minX >= win.maxX || r.maxY <= win.minY || r.minY >= win.maxY) return;
			const x0 = lowerBound(xs, r.minX + 1);
			const x1 = lowerBound(xs, r.maxX, x0);
			const y0 = lowerBound(ys, r.minY + 1);
			const y1 = lowerBound(ys, r.maxY, y0);
			const vb = soft ? BV_SOFT : BV_HARD;
			const v1 = Math.min(height - 2, y1 - 1);
			for (let sp = y0 > 0 ? y0 - 1 : 0; sp <= v1; sp += 1) {
				const base = sp * width;
				for (let l = x0; l < x1; l += 1) grid[base + l] = grid[base + l]! | vb;
			}
			const hb = soft ? BH_SOFT : BH_HARD;
			const h1 = Math.min(width - 2, x1 - 1);
			for (let l = y0; l < y1; l += 1) {
				const base = l * width;
				for (let sp = x0 > 0 ? x0 - 1 : 0; sp <= h1; sp += 1) grid[base + sp] = grid[base + sp]! | hb;
			}
		};
		const obs = obstacles.query(win);
		for (const ob of obs) if (ob.kind === 'expanded' && holdsEscape(ob.rect)) relaxed.add(ob.owner);
		for (const ob of obs) {
			if (ob.kind === 'body') {
				if (relaxed.has(ob.owner) || own.has(ob.owner)) block(ob.rect);
			} else if (ob.kind === 'node') {
				if (!own.has(ob.owner)) block(ob.rect);
			} else if (ob.kind === 'label') {
				if (!holdsEscape(ob.rect)) block(ob.rect);
			} else if (!relaxed.has(ob.owner)) block(ob.rect, own.has(ob.owner));
		}
		for (const lb of labelIndex.query(win)) {
			if (labels[-1 - lb.owner] === lb && !holdsEscape(lb.rect)) block(lb.rect);
		}

		const mark = (piece: Copper, role: number): void => {
			const horiz = piece.a.y === piece.b.y;
			const along = horiz ? xs : ys;
			const alen = along.length;
			const line = horiz ? row(piece.a.y) : col(piece.a.x);
			if (line < 0) return;
			const low = horiz ? Math.min(piece.a.x, piece.b.x) : Math.min(piece.a.y, piece.b.y);
			const high = horiz ? Math.max(piece.a.x, piece.b.x) : Math.max(piece.a.y, piece.b.y);
			let lo = lowerBound(along, low);
			if (lo >= alen || along[lo]! > high) return;
			let hi = lowerBound(along, high + 1, lo) - 1;
			if (along[lo]! !== low) lo -= 1;
			if (along[hi]! !== high) hi += 1;
			const i0 = lo > 0 ? lo : 0;
			const i1 = hi < alen ? hi : alen - 1;
			const sh = horiz ? 0 : 2;
			const flag = horiz ? OTHER_H : OTHER_V;
			const oClr = ~(OH_MASK << sh);
			const oSet = (role === 0 ? OH_OTHER : OH_SAME) << sh;
			const nBit = role === 3 ? AVOID : role === 1 ? OWN : SAME;
			const step = horiz ? 1 : width;
			let cell = horiz ? line * width + i0 : i0 * width + line;
			for (let idx = i0; idx <= i1; idx += 1, cell += step) {
				let v = grid[cell]! | (role === 0 ? (piece.stub || idx === lo || idx === hi ? OTHER_END : flag) : nBit);
				if (idx < hi && idx + 1 < alen) v = (v & oClr) | oSet;
				grid[cell] = v;
			}
		};
		const winStubs: Copper[] = [];
		for (const p of copper.query(win, contact !== Infinity)) {
			if (p.dead || (p.a.x < win.minX && p.b.x < win.minX) || (p.a.x > win.maxX && p.b.x > win.maxX) || (p.a.y < win.minY && p.b.y < win.minY) || (p.a.y > win.maxY && p.b.y > win.maxY)) continue;
			if (p.net !== unit.net) mark(p, 0);
			else {
				if (p.unit === unit.index && p.stub) winStubs.push(p);
				mark(p, mode === 'tree' && p.unit === unit.index && !p.stub ? 1 : 2);
			}
		}
		for (const p of winStubs) {
			if (conn !== undefined && conn[p.aId!] === 0 && !sameAs(p.a, freePt!)) mark(p, 3);
			const isEnd = sameAs(p.b, target) || (mode === 'point' && sameAs(p.b, sources[0]!));
			if (mode !== 'tree' && !isEnd) continue;
			const vert = p.a.x === p.b.x;
			const along = vert ? ys : xs;
			const line = vert ? col(p.a.x) : row(p.a.y);
			const from = vert ? p.a.y : p.a.x;
			const to = vert ? p.b.y : p.b.x;
			const lo = from < to ? from : to;
			const hi = from > to ? from : to;
			for (let idx = lowerBound(along, lo); idx < along.length && along[idx]! <= hi; idx += 1) {
				const cell = vert ? idx * width + line : line * width + idx;
				let v = grid[cell]!;
				if (mode === 'tree') v = (v & ~OWN) | SAME;
				if (isEnd && along[idx] !== to) v |= AVOID;
				grid[cell] = v;
			}
		}
		for (const f of fixed.query(win)) {
			if (f.net === unit.net) continue;
			const sp = spanOf(f.a, f.b);
			if (sp.maxX < win.minX || sp.minX > win.maxX || sp.maxY < win.minY || sp.minY > win.maxY) continue;
			const c0 = Math.max(0, lowerBound(xs, sp.minX) - 1);
			const c1 = Math.min(width - 1, lowerBound(xs, sp.maxX + 1));
			const r0 = Math.max(0, lowerBound(ys, sp.minY) - 1);
			const r1 = Math.min(height - 1, lowerBound(ys, sp.maxY + 1));
			for (let r = r0; r <= r1; r += 1) {
				for (let c = c0; c <= c1; c += 1) {
					const here = { x: xs[c]!, y: ys[r]! };
					const idx = r * width + c;
					if (c + 1 < width && segmentContact(here, { x: xs[c + 1]!, y: ys[r]! }, f.a, f.b) !== undefined) grid[idx] = (grid[idx]! & ~OH_MASK) | OH_OTHER;
					if (r + 1 < height && segmentContact(here, { x: xs[c]!, y: ys[r + 1]! }, f.a, f.b) !== undefined) grid[idx] = (grid[idx]! & ~OV_MASK) | OV_OTHER;
				}
			}
		}
		if (hasHistory) {
			for (const [key, val] of history) {
				const comma = key.indexOf(',');
				const c = col(Number(key.slice(0, comma)));
				const r = row(Number(key.slice(comma + 1)));
				if (c >= 0 && r >= 0) sHistory[r * width + c] = val;
			}
		}

		const targetCol = col(target.x);
		const targetRow = row(target.y);
		/* v8 ignore next */
		if (targetCol < 0 || targetRow < 0) return undefined;
		const targetCell = targetRow * width + targetCol;
		const targetX = target.x;
		const targetY = target.y;
		const startCells: number[] = [];
		if (mode === 'point') {
			for (const src of sources) startCells.push(row(src.y) * width + col(src.x));
		} else {
			const pins = unit.pins!;
			for (let cell = 0; cell < cells; cell += 1) {
				if ((grid[cell]! & OWN) === 0) continue;
				const c = cell % width;
				const r = (cell - c) / width;
				let deg = 0;
				if (c > 0 && (grid[cell - 1]! & OH_SAME) !== 0) deg += 1;
				if (c + 1 < width && (grid[cell]! & OH_SAME) !== 0) deg += 1;
				if (r > 0 && (grid[cell - width]! & OV_SAME) !== 0) deg += 1;
				if (r + 1 < height && (grid[cell]! & OV_SAME) !== 0) deg += 1;
				if (deg >= 3) continue;
				const x = xs[c]!;
				const y = ys[r]!;
				let near = false;
				for (let i = findX(pins, x - 2 * PITCH); i < pins.length && pins[i]!.x < x + 2 * PITCH; i += 1) {
					const pin = pins[i]!;
					if (Math.abs(pin.x - x) + Math.abs(pin.y - y) < 2 * PITCH) {
						near = true;
						break;
					}
				}
				if (!near) startCells.push(cell);
			}
		}

		const end = axes[1];
		const face = axes[2];
		const heading = mode === 'point' ? axes[0] : 0;
		const histArr = sHistory;
		const gArr = sG;
		const crossArr = sCross;
		const prevArr = sPrev;
		const stampArr = sStamp;
		const canShot = !hasHistory && contact === Infinity && (grid[targetCell]! & (OTHER_ANY | AVOID)) === 0;

		const run = (crossCost: number, limit: number, maxF = Infinity) => {
			const shoot = (from: number, to: number, stp: number, h: boolean): number => {
				const perp = h ? OTHER_V : OTHER_H;
				const eMask = (BH_HARD | BH_SOFT | OH_MASK) << (h ? 0 : 2);
				let cr = 0;
				for (let cur = from; cur !== to; cur += stp) {
					const cf = grid[cur]!;
					const nx = cur + stp;
					if ((cf & OTHER_END) !== 0 || (grid[stp < 0 ? nx : cur]! & eMask) !== 0 || (nx !== targetCell && (grid[nx]! & (AVOID | OWN | SAME)) !== 0)) return -1;
					if ((cf & perp) !== 0) {
						if (crossCost > 0) return -1;
						cr += 1;
					}
				}
				return cr;
			};
			const ep = ++sEpoch;
			hSize = 0;
			for (let i = 0; i < startCells.length; i += 1) {
				const cell = startCells[i]!;
				const st = (cell << 2) | heading;
				const r = (cell / width) | 0;
				const c = cell - r * width;
				gArr[st] = 0;
				crossArr[st] = 0;
				prevArr[st] = -1;
				stampArr[st] = ep;
				heapPush(st, 0, estimate(xs[c]! - targetX, ys[r]! - targetY, heading, end, face));
			}
			let expanded = 0;
			let found = -1;
			let shotCross = -1;
			let shotCorner = -1;
			let f = 0;
			let hotSt = -1;
			let hotG = 0;
			let hotF = 0;
			while (hotSt >= 0 || hSize > 0) {
				let st: number;
				let g: number;
				if (hotSt >= 0) {
					st = hotSt;
					g = hotG;
					f = hotF;
					hotSt = -1;
				} else {
					g = hG[0]!;
					f = hF[0]!;
					st = heapPop();
				}
				if (gArr[st] !== g) continue;
				const cell = st >>> 2;
				if (cell === targetCell) {
					found = st;
					break;
				}
				if (++expanded > limit) {
					if (crossCost > 0) return undefined;
					throw new RouterComplexityError(wireIndex);
				}
				const dir = st & 3;
				const r = (cell / width) | 0;
				const c = cell - r * width;
				const cx = xs[c]!;
				const ry = ys[r]!;
				const flags = grid[cell]!;
				const prevSt = prevArr[st]!;
				const prevCell = prevSt < 0 ? -1 : prevSt >>> 2;
				const cp = crossArr[st]!;
				const baseCross = cp >>> 1;
				const basePaid = cp & 1;

				if (canShot && dir !== 0 && (prevSt < 0 || (prevSt & 3) !== dir)) {
					const h = dir === 1;
					const aligned = h ? r === targetRow : c === targetCol;
					const isL = end === 3 - dir && r !== targetRow && c !== targetCol;
					if ((aligned && (end === 0 || end === dir)) || isL) {
						const hs = targetCol > c ? 1 : -1;
						const vs = targetRow > r ? width : -width;
						const stp = h ? hs : vs;
						const mid = isL ? (h ? r * width + targetCol : targetRow * width + c) : targetCell;
						if (cell + stp !== prevCell && (!isL || ((grid[mid]! & OTHER_ANY) === 0 && shut(h ? targetX : cx, h ? ry : targetY) === 0)) && g + Math.abs(targetX - cx) + Math.abs(targetY - ry) + (isL ? BEND : 0) === f) {
							const cr1 = shoot(cell, mid, stp, h);
							const cr2 = cr1 < 0 ? -1 : isL ? shoot(mid, targetCell, h ? vs : hs, !h) : 0;
							if (cr2 >= 0) {
								found = st;
								if (isL) shotCorner = mid;
								shotCross = baseCross + cr1 + cr2;
								break;
							}
						}
					}
				}

				for (let step = 0; step < 4; step += 1) {
					const horiz = step < 2;
					const neg = (step & 1) === 0;
					if (horiz ? (neg ? c === 0 : c + 1 === width) : neg ? r === 0 : r + 1 === height) continue;
					const next = horiz ? (neg ? cell - 1 : cell + 1) : neg ? cell - width : cell + width;
					if (next === prevCell) continue;
					const ge = grid[neg ? next : cell]! >>> (horiz ? 0 : 2);
					if ((ge & (BH_HARD | OH_SAME)) !== 0) continue;
					const nf = grid[next]!;
					if ((nf & AVOID) !== 0) continue;
					const ndir = horiz ? 1 : 2;
					const nx = horiz ? xs[neg ? c - 1 : c + 1]! : cx;
					const ny = horiz ? ry : ys[neg ? r - 1 : r + 1]!;
					const len = horiz ? (neg ? cx - nx : nx - cx) : neg ? ry - ny : ny - ry;
					const hist = hasHistory ? histArr[next]! : 0;
					let cost = g + len * ((ge & BH_SOFT) !== 0 ? 2 : 1) + hist;
					let crossed = baseCross;
					let pen = (ge & OH_OTHER) !== 0 ? contact : 0;
					if (dir + ndir === 3) {
						cost += BEND;
						pen += shut(cx, ry);
					}
					if ((flags & OTHER_ANY) !== 0) {
						if (dir !== ndir || (flags & OTHER_END) !== 0) pen += contact;
						else if ((flags & (horiz ? OTHER_V : OTHER_H)) !== 0) {
							crossed += 1;
							cost += crossCost;
						}
					}
					if ((nf & (OWN | SAME)) !== 0 && next !== targetCell) cost += SAME_NET_CROSSING;
					if (next === targetCell) {
						if ((nf & OTHER_ANY) !== 0) pen += contact;
						if (end + ndir === 3) {
							cost += BEND;
							pen += shut(nx, ny);
						}
					}
					if (pen > 0) {
						if (pen === Infinity) continue;
						cost += pen;
					}
					const nst = (next << 2) | ndir;
					if (stampArr[nst] === ep) {
						const known = gArr[nst]!;
						if (cost > known || (cost === known && crossed >= crossArr[nst]! >>> 1)) continue;
					}
					const fNext = cost + estimate(nx - targetX, ny - targetY, ndir, end, face);
					if (fNext > maxF) continue;
					gArr[nst] = cost;
					crossArr[nst] = (crossed << 1) | (pen > 0 || hist > 0 ? 1 : basePaid);
					prevArr[nst] = st;
					stampArr[nst] = ep;
					if ((fNext < f || (fNext === f && cost > g) || hSize === 0 || fNext < hF[0]!) && (hotSt < 0 || heapLt(fNext, cost, nst, hotF, hotG, hotSt))) {
						if (hotSt >= 0) heapPush(hotSt, hotG, hotF);
						hotSt = nst;
						hotG = cost;
						hotF = fNext;
					} else {
						heapPush(nst, cost, fNext);
					}
				}
			}
			if (found < 0) return undefined;
			const ptAt = (cell: number): IPoint => {
				const r = (cell / width) | 0;
				return { x: xs[cell - r * width]!, y: ys[r]! };
			};
			const rev: IPoint[] = [];
			for (let s = found; s !== -1; s = prevArr[s]!) rev.push(ptAt(s >>> 2));
			rev.reverse();
			if (shotCorner >= 0) rev.push(ptAt(shotCorner));
			if (shotCross >= 0) rev.push(target);
			return {
				path: compact(rev),
				crossings: shotCross >= 0 ? shotCross : crossArr[found]! >>> 1,
				expanded,
				cost: shotCross >= 0 ? f : gArr[found]!,
				priced: (crossArr[found]! & 1) === 1
			};
		};
		const first = run(0, cap);
		if (first === undefined) return undefined;
		if (!first.priced && first.crossings > 0 && first.crossings <= MAX_AVOIDABLE_CROSSINGS) {
			const better = run(CROSS, 1_000 + first.expanded, first.cost + first.crossings * CROSS);
			if (better !== undefined && better.crossings < first.crossings) return better;
		}
		return first;
	};

		const cv = canvas!;
		const box = emptyRect();
		growRect(box, target.x, target.y);
		for (const s of sources) growRect(box, s.x, s.y);
		const win: IRect = {
			minX: Math.min(box.minX, Math.max(cv.minX, box.minX - WINDOW_MARGIN)),
			minY: Math.min(box.minY, Math.max(cv.minY, box.minY - WINDOW_MARGIN)),
			maxX: Math.max(box.maxX, Math.min(cv.maxX, box.maxX + WINDOW_MARGIN)),
			maxY: Math.max(box.maxY, Math.min(cv.maxY, box.maxY + WINDOW_MARGIN))
		};
		const whole: IRect = {
			minX: Math.min(box.minX, cv.minX),
			minY: Math.min(box.minY, cv.minY),
			maxX: Math.max(box.maxX, cv.maxX),
			maxY: Math.max(box.maxY, cv.maxY)
		};
		let found = searchWindow(win) ?? searchWindow(whole);
		if (found === undefined) return undefined;
		if (found.priced) {
			const wide = searchWindow(whole)!;
			if (wide.cost < found.cost) found = wide;
		}
		return flip ? found.path.reverse() : found.path;
	};

	const commit = (index: number, path: readonly IPoint[], jStart: boolean, jEnd: boolean): boolean => {
		const unit = units[unitOf[index]!]!;
		const w = wires[index]!;
		let raw: IPoint[];
		if (jStart) raw = [...path, w.to.point];
		else if (jEnd) raw = [w.from.point, ...[...path].reverse()];
		else {
			const start = path[0]!;
			const oriented = sameAs(start, w.from.escape) || sameAs(start, w.from.point) ? path : [...path].reverse();
			raw = [w.from.point, ...oriented, w.to.point];
		}
		const points = assembleSimple(raw);
		if (points === undefined) return false;
		for (let i = 1; i < path.length; i += 1) lay({ a: path[i - 1]!, b: path[i]!, net: unit.net, unit: unit.index, stub: false });
		routes[index] = jStart ? { points, junction: points[0]! } : { points };
		const rect = w.label?.(points);
		if (rect === undefined) labels[index] = undefined;
		else {
			const lb: RouterObstacle = { owner: -1 - index, kind: 'label', rect };
			labels[index] = lb;
			labelIndex.add(lb, rect);
		}
		return true;
	};

	const copperPaths = (unit: Unit, ends: readonly IPoint[]) => {
		const pieces = unitCopper[unit.index]!;
		const pts = new Map<string, IPoint>();
		for (const p of pieces) {
			pts.set(pointKey(p.a), p.a);
			pts.set(pointKey(p.b), p.b);
		}
		for (const p of ends) pts.set(pointKey(p), p);
		const entries = [...pts.entries()].sort((a, b) => cmpText(a[0], b[0]));
		const n = entries.length;
		const ptArr = entries.map((e) => e[1]);
		const idOf = new Map(entries.map((e, i) => [e[0], i]));
		const edges: number[][] = Array.from({ length: n }, () => []);
		const axIdx = groupAxes(idOf.values(), ptArr);
		for (const p of pieces) {
			let prev = -1;
			let prevV = 0;
			walkSeg(axIdx, ptArr, p.a, p.b, (id, v) => {
				if (prev >= 0) {
					const len = v - prevV;
					edges[prev]!.push(id, len);
					edges[id]!.push(prev, len);
				}
				prev = id;
				prevV = v;
			});
		}
		const dist = new Float64Array(n);
		const prev = new Int32Array(n);
		const stamp = new Int32Array(n);
		let ep = 0;
		return (from: IPoint, to: IPoint): IPoint[] | undefined => {
			const start = idOf.get(pointKey(from))!;
			const goal = idOf.get(pointKey(to))!;
			ep += 1;
			hSize = 0;
			dist[start] = 0;
			prev[start] = -1;
			stamp[start] = ep;
			heapPush(start, 0, 0);
			while (hSize > 0) {
				const curD = hG[0]!;
				const cur = heapPop();
				if (dist[cur] !== curD) continue;
				if (cur === goal) {
					const path: IPoint[] = [];
					for (let k = cur; k !== -1; k = prev[k]!) path.push(ptArr[k]!);
					return compact(path.reverse());
				}
				const es = edges[cur]!;
				for (let i = 0; i < es.length; i += 2) {
					const toId = es[i]!;
					const nd = curD + es[i + 1]!;
					if (stamp[toId] !== ep || nd < dist[toId]!) {
						dist[toId] = nd;
						prev[toId] = cur;
						stamp[toId] = ep;
						heapPush(toId, nd, nd);
					}
				}
			}
			/* v8 ignore next */
			return undefined;
		};
	};

	const routeUnit = (unit: Unit): number => {
		const uw = unit.wires;
		const m = uw.length;
		if (m === 1) {
			const idx = uw[0]!;
			const w = wires[idx]!;
			if (!unit.tree || !sameAs(w.from.point, w.to.point)) {
				const swap = unit.tree && cmpPt(w.to.escape, w.from.escape) < 0;
				const a = swap ? w.to : w.from;
				const b = swap ? w.from : w.to;
				const path = facing(unit, w) ?? search(unit, [a.escape], b.escape, idx, 'point', undefined, undefined, axesOf(a, b));
				if (path === undefined || !commit(idx, path, false, false)) return idx;
				return -1;
			}
		}
		const ptMap = new Map<string, number>();
		const pts: IPoint[] = [];
		const adj: number[][] = [];
		const idOf = (p: IPoint): number => {
			const k = pointKey(p);
			let id = ptMap.get(k);
			if (id === undefined) {
				id = pts.length;
				ptMap.set(k, id);
				pts.push(p);
				adj.push([]);
			}
			return id;
		};
		const wFrom = new Int32Array(m);
		const wTo = new Int32Array(m);
		const meetIds = new Set<number>();
		let root: RouterTerminal | undefined;
		for (let k = 0; k < m; k += 1) {
			const w = wires[uw[k]!]!;
			if (root === undefined || cmpPt(w.from.escape, root.escape) < 0) root = w.from;
			if (cmpPt(w.to.escape, root.escape) < 0) root = w.to;
			const fi = idOf(w.from.point);
			const ti = idOf(w.to.point);
			wFrom[k] = fi;
			wTo[k] = ti;
			adj[fi]!.push(k);
			adj[ti]!.push(k);
			if (w.meetFrom) meetIds.add(fi);
			if (w.meetTo) meetIds.add(ti);
		}
		const stubOf: (Copper | undefined)[] = [];
		for (const p of unitCopper[unit.index]!) {
			const id = idOf(p.a);
			p.aId = id;
			stubOf[id] = p;
		}
		const meetIdx = meetIds.size > 0 ? groupAxes(meetIds, pts) : undefined;
		const cuBox = emptyRect();
		/* A wire with a marker 12 units long goes first, before the others take the sides of its point. If the net has no route
		   that way, the other wires that cannot join it beside a point go first instead, and if it still has none, both do. */
		const goesFirst = (w: RouterWire, join: boolean): number => +(w.from.far || w.to.far ? unit.first !== 2 : unit.first !== 1 && !join);
		const fLt = (a: number, b: number): boolean => {
			const af = (a & 1) === 1;
			const bf = (b & 1) === 1;
			const ai = uw[a >>> 1]!;
			const bi = uw[b >>> 1]!;
			const aw = wires[ai]!;
			const bw = wires[bi]!;
			const aF = af ? aw.to : aw.from;
			const bF = bf ? bw.to : bw.from;
			const aA = af ? aw.from : aw.to;
			const bA = bf ? bw.from : bw.to;
			return (
				(goesFirst(bw, bf ? bw.joinFrom : bw.joinTo) - goesFirst(aw, af ? aw.joinFrom : aw.joinTo) ||
					cmpPt(aF.escape, bF.escape) ||
					cmpPt(aA.escape, bA.escape) ||
					cmpPt(aF.point, bF.point) ||
					cmpPt(aA.point, bA.point) ||
					+bf - +af ||
					+(bf ? bw.joinFrom : bw.joinTo) - +(af ? aw.joinFrom : aw.joinTo) ||
					cmpText(aw.look, bw.look) ||
					ai - bi) < 0
			);
		};
		const frontier: number[] = [];
		const conn = new Uint8Array(pts.length);
		const done = new Uint8Array(m);
		const loops: number[] = [];
		let connCount = 0;
		const markConn = (vid: number): void => {
			if (conn[vid] === 1) return;
			conn[vid] = 1;
			connCount += 1;
			const st = stubOf[vid];
			if (st !== undefined) {
				growRect(cuBox, st.a.x, st.a.y);
				growRect(cuBox, st.b.x, st.b.y);
			}
			for (const k of adj[vid]!) {
				if (done[k] === 1) continue;
				const fIn = conn[wFrom[k]!] === 1;
				if (fIn && conn[wTo[k]!] === 1) {
					done[k] = 1;
					loops.push(uw[k]!);
				} else {
					const entry = (k << 1) | (fIn ? 1 : 0);
					frontier.splice(bsearch(frontier.length, (i) => fLt(entry, frontier[i]!)), 0, entry);
				}
			}
		};
		markConn(idOf(root!.point));
		while (frontier.length > 0) {
			const entry = frontier.pop()!;
			const k = entry >>> 1;
			if (done[k] === 1) continue;
			done[k] = 1;
			const chosen = uw[k]!;
			const w = wires[chosen]!;
			const freeIsTo = (entry & 1) === 1;
			const free = freeIsTo ? w.to : w.from;
			const anchor = freeIsTo ? w.from : w.to;
			const mayJoin = freeIsTo ? w.joinFrom : w.joinTo;
			const first = connCount === 1;
			const meet = Boolean(freeIsTo ? w.meetFrom : w.meetTo);
			let branch = mayJoin && !first && !meet;
			const grow = () =>
				search(unit, [{ x: cuBox.minX, y: cuBox.minY }, { x: cuBox.maxX, y: cuBox.maxY }], free.escape, chosen, 'tree', conn, free.point, axesOf(undefined, free));
			let path = branch
				? grow()
				: (facing(unit, w) ?? search(unit, [anchor.escape], free.escape, chosen, 'point', conn, free.point, axesOf(anchor, free)));
			if (path === undefined && meet && mayJoin && !first) {
				branch = true;
				path = grow();
			}
			if (path === undefined || !commit(chosen, path, branch && freeIsTo, branch && !freeIsTo)) return chosen;
			for (const pt of path) growRect(cuBox, pt.x, pt.y);
			markConn(freeIsTo ? wTo[k]! : wFrom[k]!);
			if (meetIdx !== undefined) {
				for (let at = 1; at < path.length; at += 1) walkSeg(meetIdx, pts, path[at - 1]!, path[at]!, markConn);
			}
		}
		if (loops.length > 0) {
			const along = copperPaths(
				unit,
				loops.flatMap((i) => [wires[i]!.from.point, wires[i]!.to.point])
			);
			for (const i of loops) {
				const w = wires[i]!;
				const path = along(w.from.point, w.to.point);
				/* v8 ignore next */
				if (path === undefined) return i;
				routes[i] = { points: path };
			}
		}
		return -1;
	};

	const contacts = (): Set<number> => {
		const involved = new Set<number>();
		const maps: [Map<number, Copper[]>, Map<number, Copper[]>] = [new Map(), new Map()];
		const live = copper.items.filter((p) => !p.dead);
		for (const p of live) {
			const h = p.a.y === p.b.y;
			append(maps[h ? 0 : 1], h ? p.a.y : p.a.x, p);
		}
		const flag = (l: Copper, r: Copper, at: IPoint): void => {
			involved.add(l.unit);
			involved.add(r.unit);
			contested.add(pointKey(at));
		};
		const lo = (p: Copper, h: boolean) => (h ? Math.min(p.a.x, p.b.x) : Math.min(p.a.y, p.b.y));
		const hi = (p: Copper, h: boolean) => (h ? Math.max(p.a.x, p.b.x) : Math.max(p.a.y, p.b.y));
		for (let m = 0; m < 2; m += 1) {
			const h = m === 0;
			for (const [line, list] of maps[m]!) {
				list.sort((a, b) => lo(a, h) - lo(b, h));
				for (let i = 0; i < list.length; i += 1) {
					const hiI = hi(list[i]!, h);
					for (let j = i + 1; j < list.length; j += 1) {
						const lj = lo(list[j]!, h);
						if (lj > hiI) break;
						if (list[i]!.net === list[j]!.net) continue;
						flag(list[i]!, list[j]!, h ? { x: lj, y: line } : { x: line, y: lj });
					}
				}
			}
		}
		for (const p of live) {
			const h = p.a.y === p.b.y;
			const perp = maps[h ? 1 : 0];
			for (const end of [p.a, p.b]) {
				const others = perp.get(h ? end.x : end.y);
				if (others === undefined) continue;
				const along = h ? end.y : end.x;
				for (const o of others) {
					if (o.net !== p.net && along >= lo(o, !h) && along <= hi(o, !h)) flag(p, o, end);
				}
			}
		}
		for (const f of input.fixed) {
			for (const p of copper.query(spanOf(f.a, f.b))) {
				if (!p.dead && p.net !== f.net && segmentContact(p.a, p.b, f.a, f.b) !== undefined) {
					involved.add(p.unit);
					contested.add(pointKey(p.a));
				}
			}
		}
		return involved;
	};

	const seen = new Set<string>();
	for (const u of units) {
		seen.clear();
		for (const i of u.wires) {
			const w = wires[i]!;
			for (const t of [w.from, w.to]) {
				if (sameAs(t.point, t.escape)) continue;
				const k = pointKey(t.point);
				if (seen.has(k)) continue;
				seen.add(k);
				lay({ a: t.point, b: t.escape, net: u.net, unit: u.index, stub: true });
			}
		}
	}

	const rippedUp: { wire: number; attempt: number }[] = [];
	const fail = (wire: number, reason: NonNullable<RouterResult['reason']>, attempts: number): RouterResult => ({
		wires: [],
		attempts,
		rippedUp,
		failed: wire,
		reason
	});

	for (let i = 0; i < wires.length; i += 1) {
		const w = wires[i]!;
		for (const t of [w.from, w.to]) {
			for (const ob of obstacles.query(spanOf(t.point, t.escape))) {
				if (ob.kind === 'body' && ob.owner !== w.from.owner && ob.owner !== w.to.owner && axisSegmentEntersRect(t.point, t.escape, ob.rect)) {
					return fail(i, 'unroutable', 0);
				}
			}
		}
	}

	try {
		const soft: Unit[] = [];
		for (const u of units) {
			let failed = 0;
			for (const first of [1, 2, 3]) {
				contact = first > 1 ? CONTACT : Infinity;
				u.first = first;
				failed = routeUnit(u);
				if (failed < 0) {
					if (first > 1) soft.push(u);
					break;
				}
				ripUp(u);
				if (input.attempts <= 1) return fail(failed, 'contention', 0);
			}
			if (failed >= 0) return fail(failed, 'unroutable', 0);
		}
		let involved = soft.length > 0 || input.fixed.length > 0 ? contacts() : new Set<number>();
		let attempt = 1;
		while (involved.size > 0) {
			if (attempt >= input.attempts) {
				const ws = [...involved].flatMap((u) => units[u]!.wires);
				return fail(Math.min(...ws), 'contention', attempt);
			}
			for (const k of contested) history.set(k, (history.get(k) ?? 0) + HISTORY * attempt);
			contested.clear();
			const redo = [...involved].sort((a, b) => a - b).map((i) => units[i]!);
			for (const u of redo) {
				ripUp(u);
				for (const w of u.wires) rippedUp.push({ wire: w, attempt });
			}
			contact = CONTACT * 2 ** attempt;
			for (const u of redo) {
				const failed = routeUnit(u);
				/* v8 ignore next */
				if (failed >= 0) return fail(failed, 'unroutable', attempt);
			}
			attempt += 1;
			involved = contacts();
		}
		return { wires: routes as RoutedWire[], attempts: attempt - 1, rippedUp };
	} catch (error) {
		/* v8 ignore else */
		if (error instanceof RouterComplexityError) return fail(error.wire, 'complexity', 0);
		/* v8 ignore next */
		throw error;
	}
}
