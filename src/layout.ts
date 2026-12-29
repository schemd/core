import {
	append,
	bsearch,
	cmpText,
	contains,
	emptyRect,
	epKey,
	fmt,
	fromMilli,
	growRect,
	indexById,
	inflate,
	overlaps,
	rotate,
	roundDiv,
	segmentContact,
	segmentEntersRect,
	spanOf,
	toMilli,
	unions,
	type IPoint,
	type IRect
} from './geom.js';
import { mathLabelTextWidthAt } from './math-label.js';
import {
	fail,
	fmtCount,
	MAX_SCHEMATIC_BOUND,
	MAX_SCHEMATIC_ROUTING_ATTEMPTS,
	MAX_SCHEMATIC_WIRE_CROSSINGS,
	MIN_SCHEMATIC_BOUND,
	resolveSchematicLimits
} from './limits.js';
import { EMPTY_ROUTING_REPORT } from './route-cache.js';
import { Buckets, MAX_ROUTER_STATES, routeWires, type RouterFixed, type RouterObstacle, type RouterTerminal, type RouterWire } from './route.js';
import { canonicalName, definition, halfExtents, placedPort, placedPorts, resolvePlaced, TURNS, type PlacedPort } from './symbols/index.js';
import { gateHeight } from './symbols/logic.js';
import { gateDimensions } from './symbols/quantum.js';
import { distributed, includesValue } from './symbols/common.js';
import { icPin } from './symbols/electrical.js';
import {
	DIGITAL_COMPONENT_KINDS,
	QUANTUM_SPECIAL_KINDS,
	UML_COMPONENT_KINDS,
	type AnnotationSide,
	type ClassicalGateComponent,
	type DigitalComponent,
	type IntegratedCircuitComponent,
	type QuantumGateComponent,
	type QuantumSpecialComponent,
	type SchematicAnnotation,
	type SchematicBounds,
	type SchematicComponent,
	type SchematicConnection,
	type SchematicDocument,
	type SchematicEndpoint,
	type SchematicFence,
	type SchematicLabelMode,
	type SchematicOrientation,
	type SchematicPoint,
	type SchematicQuarterTurn,
	type SchematicSheet,
	type UmlComponent
} from './types.js';

export interface SchematicRectangle {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export interface SchematicHalfExtents {
	halfWidth: number;
	halfHeight: number;
}

export interface RoutedConnection {
	readonly curve: SchematicConnection['curve'];
	d: string;
	points: readonly [SchematicPoint, SchematicPoint, ...SchematicPoint[]];
	readonly junction?: SchematicPoint;
	readonly joins?: readonly SchematicPoint[];
}

export interface ComponentTextAnchors {
	designatorY: number;
	labelY: number;
	designatorWidth: number;
	labelWidth: number;
	textX?: number;
}

export interface ComponentPort {
	readonly id: string;
	readonly point: SchematicPoint;
	readonly normal: SchematicPoint;
}

export type IcPinSide = 'left' | 'right' | 'top' | 'bottom';

export interface SchematicCongestionCell {
	readonly x: number;
	readonly y: number;
	readonly load: number;
}

export interface SchematicRoutingReport {
	readonly attempts: number;
	readonly rippedUp: readonly { readonly connectionIndex: number; readonly attempt: number }[];
	readonly congestion: readonly SchematicCongestionCell[];
	readonly nudged: boolean;
}

export const PORT_HOTSPOT_RADIUS = 4;
export const SCHEMATIC_OBSTACLE_CLEARANCE = 12;
export const SCHEMATIC_BRIDGE_RADIUS = 5;
export const SCHEMATIC_CONGESTION_CELL_SIZE = 64;

const TEXT_ASCENT_GUTTER = 12;
const TEXT_DESCENT_GUTTER = 5;
const TEXT_SIZE = 12;
const TEXT_HORIZONTAL_GUTTER = 4;
const TEXT_WIRE_CLEARANCE = 4_000;

export const orientationQuarterTurn = (orientation: SchematicOrientation): SchematicQuarterTurn => TURNS[orientation]!;
export const composeQuarterTurns = (a: SchematicQuarterTurn, b: SchematicQuarterTurn): SchematicQuarterTurn => ((a + b) & 3) as SchematicQuarterTurn;
export const inverseQuarterTurn = (t: SchematicQuarterTurn): SchematicQuarterTurn => ((4 - t) & 3) as SchematicQuarterTurn;
export const rotateQuarterPoint = (p: SchematicPoint, t: SchematicQuarterTurn): SchematicPoint => rotate(p, t);
export const rotateQuarterExtents = (e: SchematicHalfExtents, t: SchematicQuarterTurn): SchematicHalfExtents =>
	t % 2 === 0 ? { halfWidth: e.halfWidth + 0, halfHeight: e.halfHeight + 0 } : { halfWidth: e.halfHeight + 0, halfHeight: e.halfWidth + 0 };

export const formatNumber = (value: number): string => (Number.isInteger(value) ? String(value + 0) : fmt(toMilli(value)));
export const distributedCoordinate = (index: number, count: number, span: number): number => fromMilli(distributed(index, count, toMilli(span)));
export const classicalGateHeight: (component: ClassicalGateComponent) => number = gateHeight;
export const quantumGateDimensions: (component: QuantumGateComponent) => { bodyWidth: number; bodyHeight: number; stubExtent: number } = gateDimensions;

const UML = new Set<string>(UML_COMPONENT_KINDS);

export const isDigitalComponent = (c: SchematicComponent): c is DigitalComponent => includesValue(DIGITAL_COMPONENT_KINDS, c.kind);
export const isQuantumSpecial = (c: SchematicComponent): c is QuantumSpecialComponent => includesValue(QUANTUM_SPECIAL_KINDS, c.kind);
export const isUmlKind = (kind: string): boolean => UML.has(kind);
export const isUmlComponent = (c: SchematicComponent): c is UmlComponent => UML.has(c.kind);

const milliPoint = (p: SchematicPoint): IPoint => ({ x: toMilli(p.x), y: toMilli(p.y) });
const unitPoint = (p: IPoint): SchematicPoint => ({ x: fromMilli(p.x), y: fromMilli(p.y) });
const rectUnits = (r: IRect): SchematicRectangle => ({ minX: fromMilli(r.minX), minY: fromMilli(r.minY), maxX: fromMilli(r.maxX), maxY: fromMilli(r.maxY) });

export function positionIcPin(component: IntegratedCircuitComponent, side: IcPinSide, index: number): SchematicPoint {
	if (!Number.isInteger(index) || index < 0 || index >= component.pins[side].length) {
		throw new RangeError(`IC pin index ${index} is outside ${component.id}.${side}.`);
	}
	return unitPoint(placedPort(component, icPin(component, side, index)).point);
}

const missingPort = (c: SchematicComponent, port: string): never => {
	throw new Error(`Validated port ${c.id}.${port} is missing.`);
};

function requirePort(component: SchematicComponent, port: string): PlacedPort {
	return resolvePlaced(component, port) ?? missingPort(component, port);
}

const portGeom = (p: PlacedPort) => ({ point: unitPoint(p.point), normal: { x: p.normal.x, y: p.normal.y } });
export const resolvePortPoint = (c: SchematicComponent, port: string): SchematicPoint => unitPoint(requirePort(c, port).point);
export const resolvePortGeometry = (c: SchematicComponent, port: string): { readonly point: SchematicPoint; readonly normal: SchematicPoint } => portGeom(requirePort(c, port));
export const enumerateComponentPorts = (c: SchematicComponent): readonly ComponentPort[] => placedPorts(c).map((p) => ({ id: p.id, ...portGeom(p) }));
export const canonicalPortName = (component: SchematicComponent, port: string): string => canonicalName(component, port) ?? missingPort(component, port);

export function bodyRect(component: SchematicComponent, clearance: number): SchematicRectangle {
	const [w, h] = halfExtents(component);
	const x = toMilli(component.x);
	const y = toMilli(component.y);
	return { minX: x - w - clearance, minY: y - h - clearance, maxX: x + w + clearance, maxY: y + h + clearance };
}

export function componentObstacleRectangle(component: SchematicComponent, clearance = SCHEMATIC_OBSTACLE_CLEARANCE): SchematicRectangle {
	if (!Number.isFinite(clearance) || clearance < 0) throw new RangeError('Component obstacle clearance must be a finite non-negative number.');
	return rectUnits(bodyRect(component, toMilli(clearance)));
}

export interface ResolvedComponentText {
	readonly id: boolean;
	readonly lb: boolean;
	readonly x: number;
	readonly dy: number;
	readonly ly: number;
	readonly iw: number;
	readonly lw: number;
	readonly a?: 'start' | 'end';
}

/** Whether the text of `c` stands at its upper right. Relative placement measures that of a junction above and below it, as it always has. */
const textBeside = (c: SchematicComponent, centred: boolean): boolean => c.kind === 'testpoint' || (!centred && c.kind === 'junction');

export function componentTextLayout(c: SchematicComponent, defaultLabels: SchematicLabelMode = 'both', centred = false, measure = true): ResolvedComponentText {
	const mode = c.labels ?? defaultLabels;
	const id = mode === 'both' || mode === 'id';
	const lb = c.label !== '' && (mode === 'both' || mode === 'value');
	const iw = measure && id ? mathLabelTextWidthAt(c.id, TEXT_SIZE) : 0;
	const lw = measure && lb ? mathLabelTextWidthAt(c.label, TEXT_SIZE) : 0;
	const pos = c.labelPos ?? 'auto';
	const [hwM, hhM] = halfExtents(c);
	const hh = fromMilli(hhM);
	if (pos === 'auto') {
		return textBeside(c, centred)
			? { id, lb, x: 10, dy: -27, ly: -10, iw, lw, a: 'start' }
			: { id, lb, x: 0, dy: -hh - 10, ly: hh + 19, iw, lw };
	}
	const both = id && lb;
	if (pos === 'top' || pos === 'bottom') {
		const top = pos === 'top';
		const base = top ? -hh - 10 : hh + 19;
		return { id, lb, x: 0, dy: top && both ? base - 17 : base, ly: !top && both ? base + 17 : base, iw, lw };
	}
	const left = pos === 'left';
	return { id, lb, x: (left ? -1 : 1) * (fromMilli(hwM) + 8), dy: both ? -4 : 4, ly: both ? 13 : 4, iw, lw, a: left ? 'end' : 'start' };
}

export function componentTextAnchors(component: SchematicComponent, centred = false): ComponentTextAnchors {
	const t = componentTextLayout(component, 'both', centred);
	return { designatorY: t.dy, labelY: t.ly, designatorWidth: t.iw, labelWidth: t.lw, ...(t.x === 0 ? {} : { textX: t.x }) };
}

export function labelRects(c: SchematicComponent, defaultLabels: SchematicLabelMode = 'both', centred = false): readonly SchematicRectangle[] {
	if (UML.has(c.kind) || (c.labels ?? defaultLabels) === 'none') return [];
	const t = componentTextLayout(c, defaultLabels, centred);
	const row = (w: number, base: number): IRect => {
		const left = c.x + t.x - (t.a === 'start' ? 0 : t.a === 'end' ? w : w / 2);
		return {
			minX: toMilli(left - TEXT_HORIZONTAL_GUTTER),
			minY: toMilli(c.y + base - TEXT_ASCENT_GUTTER),
			maxX: toMilli(left + w + TEXT_HORIZONTAL_GUTTER),
			maxY: toMilli(c.y + base + TEXT_DESCENT_GUTTER)
		};
	};
	return [...(t.id ? [row(t.iw, t.dy)] : []), ...(t.lb ? [row(t.lw, t.ly)] : [])];
}

function includeRect(box: SchematicRectangle, r: IRect): void {
	growRect(box, r.minX, r.minY, r.maxX, r.maxY);
}

export function componentExtent(c: SchematicComponent, centred = false, defaultLabels: SchematicLabelMode = 'both'): SchematicRectangle {
	const box = bodyRect(c, 0);
	const bot = box.maxY;
	if (!UML.has(c.kind)) {
		for (const t of labelRects(c, defaultLabels, centred)) includeRect(box, t);
		if ((c.labels ?? defaultLabels) === 'both' && (c.labelPos ?? 'auto') === 'auto' && c.label === '' && !textBeside(c, centred)) {
			box.maxY = Math.max(box.maxY, bot + toMilli(19 + TEXT_DESCENT_GUTTER));
		}
	}
	const r = PORT_HOTSPOT_RADIUS * 1000;
	for (const p of placedPorts(c)) growRect(box, p.point.x - r, p.point.y - r, p.point.x + r, p.point.y + r);
	return box;
}

export const componentRectangle = (c: SchematicComponent): SchematicRectangle => rectUnits(componentExtent(c));

// Wires are single lines or right-angled, so axis distance keeps their label
// arithmetic in integers. Only a flattened cubic needs true segment lengths.
function samplePolyline(pts: readonly IPoint[], frac: number, curved = false): { readonly pt: IPoint; readonly ux: number; readonly uy: number } {
	const size = (i: number): number => {
		const dx = pts[i]!.x - pts[i - 1]!.x;
		const dy = pts[i]!.y - pts[i - 1]!.y;
		return curved ? Math.hypot(dx, dy) : Math.abs(dx) + Math.abs(dy);
	};
	let total = 0;
	for (let i = 1; i < pts.length; i += 1) total += size(i);
	let rem = total * frac;
	for (let i = 1; ; i += 1) {
		const len = size(i);
		// A degenerate route has no length anywhere, so the last segment always answers.
		if ((len > 0 && rem <= len) || i === pts.length - 1) {
			const a = pts[i - 1]!;
			const dx = pts[i]!.x - a.x;
			const dy = pts[i]!.y - a.y;
			const mag = Math.hypot(dx, dy);
			return { pt: { x: a.x + roundDiv(dx * rem, len || 1), y: a.y + roundDiv(dy * rem, len || 1) }, ux: dx / mag, uy: dy / mag };
		}
		rem -= len;
	}
}

const midpoint = (points: readonly IPoint[]): IPoint => samplePolyline(points, 0.5).pt;

export function connectionLabelPoint(route: RoutedConnection): SchematicPoint {
	if (route.curve === 'bezier' && route.points.length >= 4) {
		const [a, b, c, d] = route.points as unknown as [SchematicPoint, SchematicPoint, SchematicPoint, SchematicPoint];
		return { x: (a.x + 3 * b.x + 3 * c.x + d.x) / 8, y: (a.y + 3 * b.y + 3 * c.y + d.y) / 8 };
	}
	return unitPoint(midpoint(route.points.map(milliPoint)));
}

function labelRectAt(connection: SchematicConnection, pt: IPoint): IRect | undefined {
	if (connection.label === undefined) return undefined;
	const half = toMilli(mathLabelTextWidthAt(connection.label, 11) / 2 + 3);
	return { minX: pt.x - half, minY: pt.y - 20_000, maxX: pt.x + half, maxY: pt.y };
}

function wireLabelRect(connection: SchematicConnection, route: RoutedConnection): IRect | undefined {
	return labelRectAt(connection, milliPoint(connectionLabelPoint(route)));
}

export function connectionLabelRectangle(connection: SchematicConnection, route: RoutedConnection): SchematicRectangle | undefined {
	const r = wireLabelRect(connection, route);
	return r === undefined ? undefined : rectUnits(r);
}

const EMPTY_REPORT: SchematicRoutingReport = EMPTY_ROUTING_REPORT;
export { EMPTY_REPORT as EMPTY_ROUTING_REPORT };

function contactIdentities(connections: readonly SchematicConnection[], fromKeys: readonly string[], toKeys: readonly string[], wired: Map<string, number>): Int32Array {
	const set = unions(connections.length);
	const seen = new Map<string, number>();
	for (let i = 0; i < connections.length; i += 1) {
		const c = connections[i]!;
		if (c.netId !== undefined) set.tie(seen, `n:${c.netId}`, i);
		if (c.net !== undefined) set.tie(seen, `m:${c.net}`, i);
		set.tie(wired, fromKeys[i]!, i);
		set.tie(wired, toKeys[i]!, i);
		if (c.from.componentId === c.to.componentId) set.tie(seen, `i:${c.from.componentId}`, i);
	}
	return Int32Array.from(connections, (_, i) => set.find(i));
}

function cubicEntersRect(pts: readonly [IPoint, IPoint, IPoint, IPoint], rect: IRect): boolean {
	const [a, b, c, d] = pts;
	const box = emptyRect();
	for (const p of pts) growRect(box, p.x, p.y);
	if (!overlaps(box, rect)) return false;
	if (box.maxX - box.minX <= 250 && box.maxY - box.minY <= 250) return true;
	const mid = (l: IPoint, r: IPoint): IPoint => ({ x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 });
	const ab = mid(a, b);
	const bc = mid(b, c);
	const cd = mid(c, d);
	const abc = mid(ab, bc);
	const bcd = mid(bc, cd);
	const ctr = mid(abc, bcd);
	return cubicEntersRect([a, ab, abc, ctr], rect) || cubicEntersRect([ctr, bcd, cd, d], rect);
}

function flattenCubic(a: IPoint, b: IPoint, c: IPoint, d: IPoint): IPoint[] {
	const out: IPoint[] = new Array(25);
	for (let step = 0; step <= 24; step += 1) {
		const t = step / 24;
		const s = 1 - t;
		out[step] = {
			x: Math.round(s * s * s * a.x + 3 * s * s * t * b.x + 3 * s * t * t * c.x + t * t * t * d.x),
			y: Math.round(s * s * s * a.y + 3 * s * s * t * b.y + 3 * s * t * t * c.y + t * t * t * d.y)
		};
	}
	return out;
}

// The two interior cubic points are controls, never points on the trace.
const tracePoints = (route: RoutedConnection): readonly IPoint[] => {
	const pts = route.points.map(milliPoint);
	return route.curve === 'bezier' ? flattenCubic(pts[0]!, pts[1]!, pts[2]!, pts[3]!) : pts;
};

const MARKER_SIZES: Readonly<Record<string, readonly [number, number]>> = {
	dot: [4, 4], arrow: [8, 4], 'open-arrow': [9, 5], triangle: [12, 6], diamond: [12, 6], 'diamond-filled': [12, 6]
};

function checkMarkers(c: SchematicConnection, pts: readonly IPoint[], occupied: Buckets<{ owner: string; rect: IRect; body?: boolean }>): void {
	if (c.markerStart === 'none' && c.markerEnd === 'none') return;
	for (let k = 0; k < 2; k += 1) {
		const marker = k === 0 ? c.markerStart : c.markerEnd;
		const size = MARKER_SIZES[marker];
		if (size === undefined) continue;
		const end = k === 0 ? pts[0]! : pts[pts.length - 1]!;
		const next = k === 0 ? pts[1]! : pts[pts.length - 2]!;
		const dx = next.x - end.x;
		const dy = next.y - end.y;
		const mag = Math.hypot(dx, dy);
		const inward = { x: end.x + Math.round((dx / mag) * size[0] * 1000), y: end.y + Math.round((dy / mag) * size[0] * 1000) };
		const pad = size[1] * 1000;
		const span = inflate(spanOf(end, inward), pad);
		for (const body of occupied.query(span, true)) {
			if (!body.body || body.owner === c.from.componentId || body.owner === c.to.componentId) continue;
			if (segmentEntersRect(end, inward, inflate(body.rect, pad))) {
				fail(`${marker} marker intersects ${body.owner}; use ortho or move the obstacle.`, c.line, undefined, 'routing');
			}
		}
	}
}

function orthogonalPathData(
	pts: readonly IPoint[],
	crossings: ReadonlyMap<number, readonly number[]> | undefined,
	roomFor: (net: number, x: number) => (y: number) => number,
	net: number,
	line: number
): { d: string; extrema: IPoint[] } {
	let d = `M ${fmt(pts[0]!.x)} ${fmt(pts[0]!.y)}`;
	const extrema: IPoint[] = [pts[0]!];
	for (let i = 1; i < pts.length; i += 1) {
		const a = pts[i - 1]!;
		const b = pts[i]!;
		if (a.y === b.y) {
			d += ` H ${fmt(b.x)}`;
			extrema.push(b);
			continue;
		}
		const dir = b.y > a.y ? 1 : -1;
		const list = crossings?.get(i - 1);
		if (list !== undefined) {
			const ys = dir > 0 ? list : [...list].reverse();
			const room = roomFor(net, a.x);
			let cur = a.y;
			for (let pos = 0; pos < ys.length; pos += 1) {
				const y = ys[pos]!;
				const r = Math.min(
					room(y),
					Math.abs(y - a.y),
					Math.abs(b.y - y),
					pos === 0 ? Infinity : Math.floor(Math.abs(y - ys[pos - 1]!) / 2),
					pos === ys.length - 1 ? Infinity : Math.floor(Math.abs(ys[pos + 1]! - y) / 2)
				);
				if (r < 1) fail('Wire crossings are too close to render distinct bridge arcs.', line, undefined, 'routing');
				const dr = dir * r;
				if (y - dr !== cur) d += ` V ${fmt(y - dr)}`;
				d += ` A ${fmt(r)} ${fmt(r)} 0 0 ${dir > 0 ? 0 : 1} ${fmt(a.x)} ${fmt(y + dr)}`;
				cur = y + dr;
				extrema.push({ x: a.x, y: y - dr }, { x: a.x - r, y }, { x: a.x, y: y + dr });
			}
			if (cur !== b.y) d += ` V ${fmt(b.y)}`;
		} else {
			d += ` V ${fmt(b.y)}`;
		}
		extrema.push(b);
	}
	return { d, extrema };
}

/** Whether wires meet `c` at its centre, from any side: its one port is there, and has no lead. */
const isMeetingPoint = (c: SchematicComponent): boolean => c.kind === 'junction' || c.kind === 'testpoint';

/**
 * The order in which the connections are painted. A net with a loop, as a connection written twice makes one, has wires that lie on
 * each other, so there the color decides which is on top. All other nets keep the order of the source.
 */
export function paintOrder(connections: readonly SchematicConnection[]): number[] {
	const wires = unions(connections.length);
	const pins = new Map<string, number>();
	const order = [...connections.keys()];
	const closing = order.filter((i) => {
		wires.tie(pins, epKey(connections[i]!.from), i);
		return wires.tie(pins, epKey(connections[i]!.to), i);
	});
	/* A UML connector has no net, so there the connectors that share their ends stand for it. */
	const net = (i: number) => connections[i]!.netId ?? wires.find(i);
	const nets = new Set(closing.map(net));
	const looped = (i: number) => nets.has(net(i));
	const sorted = order.filter(looped).sort((a, b) => cmpText(connections[a]!.color.value, connections[b]!.color.value));
	return order.map((i) => (looped(i) ? sorted.shift()! : i));
}

export function routeSchematicConnections(
	connections: readonly SchematicConnection[],
	components: ReadonlyMap<string, SchematicComponent>,
	bounds?: SchematicBounds,
	wireCrossings: number = MAX_SCHEMATIC_WIRE_CROSSINGS,
	routingAttempts: number = MAX_SCHEMATIC_ROUTING_ATTEMPTS,
	defaultLabels: SchematicLabelMode = 'both',
	preBodies?: readonly SchematicRectangle[],
	preList?: readonly SchematicComponent[]
): { readonly routes: readonly RoutedConnection[]; readonly report: SchematicRoutingReport } {
	if (connections.length === 0) return { routes: [], report: EMPTY_REPORT };

	const list = preList ?? [...components.values()];
	const owners = new Map<string, number>();
	const clearance = SCHEMATIC_OBSTACLE_CLEARANCE * 1000;
	const obstacles: RouterObstacle[] = [];
	const testPointLabels = new Buckets<IRect>();
	const hasNonOrtho = connections.some((c) => c.curve !== 'ortho');
	const occupied = new Buckets<{ owner: string; rect: IRect; body?: boolean; comp?: SchematicComponent; pin?: string; point?: IPoint }>();
	const wired = new Map<string, number>();
	const fromKeys = connections.map((c) => epKey(c.from));
	const toKeys = connections.map((c) => epKey(c.to));
	const identity = contactIdentities(connections, fromKeys, toKeys, wired);
	const netTerminals = new Map<number, Set<string>>();
	if (hasNonOrtho) {
		for (let i = 0; i < connections.length; i += 1) {
			let set = netTerminals.get(identity[i]!);
			if (set === undefined) netTerminals.set(identity[i]!, (set = new Set()));
			set.add(fromKeys[i]!).add(toKeys[i]!);
		}
	}
	for (let i = 0; i < list.length; i += 1) {
		const c = list[i]!;
		owners.set(c.id, i);
		const body = preBodies?.[i] ?? bodyRect(c, 0);
		obstacles.push({ owner: i, kind: isMeetingPoint(c) ? 'node' : 'body', rect: body }, { owner: i, kind: 'expanded', rect: inflate(body, clearance) });
		/* The net of a test point enters its circle along the lines through its centre alone. */
		if (c.kind === 'testpoint' && wired.has(`${c.id}.node`)) {
			const centre = milliPoint(c);
			for (const x of [body.minX, body.maxX]) {
				for (const y of [body.minY, body.maxY]) obstacles.push({ owner: i, kind: 'body', rect: spanOf(centre, { x, y }) });
			}
		}
		occupied.add({ owner: c.id, rect: body, body: true, comp: c }, body);
		for (const rect of labelRects(c, defaultLabels)) {
			occupied.add({ owner: c.id, rect }, rect);
			/* A pin inside the padding of a test point's text may give up the gap, but the text itself must still block the wire. */
			for (const gap of c.kind === 'testpoint' ? [TEXT_WIRE_CLEARANCE, 0] : [TEXT_WIRE_CLEARANCE]) {
				const padded = inflate(rect, gap);
				if (c.kind === 'testpoint') testPointLabels.add(padded, padded);
				obstacles.push({ owner: i, kind: 'label', rect: padded });
			}
		}
		for (const local of definition(c).ports(c)) {
			const key = `${c.id}.${local.id}`;
			if (wired.has(key)) continue;
			const pt = placedPort(c, local).point;
			const rect = inflate(spanOf(pt, pt), 1);
			obstacles.push({ owner: i, kind: 'label', rect });
			occupied.add({ owner: c.id, rect, pin: key, point: pt }, rect);
		}
	}

	const endpoint = ({ componentId: cid, port }: SchematicEndpoint): PlacedPort => {
		const c = components.get(cid);
		if (c === undefined) throw new Error(`Validated component ${cid} is missing.`);
		return requirePort(c, port);
	};

	const routes: RoutedConnection[] = new Array(connections.length);
	const points: IPoint[][] = new Array(connections.length);
	const fixed: RouterFixed[] = [];
	const chordIdx = new Buckets<{ index: number; a: IPoint; b: IPoint }>();
	const stride = connections.length;
	let bestCross = Infinity;
	const orthogonal: number[] = [];

	for (let i = 0; i < connections.length; i += 1) {
		const c = connections[i]!;
		if (c.curve === 'ortho') {
			orthogonal.push(i);
			continue;
		}
		const start = endpoint(c.from).point;
		const end = endpoint(c.to).point;
		let chords: IPoint[];
		const reach = spanOf(start, end);
		const candidates = occupied.query(reach, true);
		const isBez = c.curve === 'bezier';
		const routeKind = isBez ? 'Bézier' : 'Line';
		const mx = roundDiv(start.x + end.x, 2);
		const cA = { x: mx, y: start.y };
		const cB = { x: mx, y: end.y };
		for (const e of candidates) {
			if (
				e.pin === undefined &&
				e.owner !== c.from.componentId &&
				e.owner !== c.to.componentId &&
				(isBez ? cubicEntersRect([start, cA, cB, end], e.rect) : segmentEntersRect(start, end, e.rect))
			) {
				fail(`${routeKind} route intersects ${e.owner}; use an orthogonal route or move the obstacle.`, c.line, undefined, 'routing');
			}
		}
		if (isBez) {
			points[i] = [start, cA, cB, end];
			routes[i] = {
				curve: 'bezier',
				d: `M ${fmt(start.x)} ${fmt(start.y)} C ${fmt(cA.x)} ${fmt(cA.y)}, ${fmt(cB.x)} ${fmt(cB.y)}, ${fmt(end.x)} ${fmt(end.y)}`,
				points: [unitPoint(start), unitPoint(cA), unitPoint(cB), unitPoint(end)]
			};
			chords = flattenCubic(start, cA, cB, end);
		} else {
			points[i] = [start, end];
			routes[i] = { curve: 'line', d: `M ${fmt(start.x)} ${fmt(start.y)} L ${fmt(end.x)} ${fmt(end.y)}`, points: [unitPoint(start), unitPoint(end)] };
			chords = [start, end];
		}
		checkMarkers(c, points[i]!, occupied);
		const myNet = netTerminals.get(identity[i]!)!;
		// checkMarkers reuses the bucket query buffer, invalidating candidates.
		for (const e of occupied.query(reach, true)) {
			const comp = e.comp;
			if (comp === undefined || comp.id === c.from.componentId || comp.id === c.to.componentId) continue;
			for (const p of placedPorts(comp)) {
				const at = p.point;
				if (at.x < reach.minX || at.x > reach.maxX || at.y < reach.minY || at.y > reach.maxY) continue;
				if (myNet.has(`${comp.id}.${p.id}`)) continue;
				for (let s = 1; s < chords.length; s += 1) {
					if (segmentContact(chords[s - 1]!, chords[s]!, at, at) !== undefined) {
						fail(
							`${routeKind} route passes through ${comp.id}.${p.id}, which it does not connect; use an orthogonal route or move ${comp.id}.`,
							c.line,
							undefined,
							'routing'
						);
					}
				}
			}
		}
		for (let s = 1; s < chords.length; s += 1) {
			const a = chords[s - 1]!;
			const b = chords[s]!;
			if (a.x === b.x && a.y === b.y) continue;
			const rect = spanOf(a, b);
			for (const prev of chordIdx.query(rect)) {
				if (prev.index !== i && identity[prev.index] !== identity[i] && segmentContact(prev.a, prev.b, a, b) !== undefined) {
					bestCross = Math.min(bestCross, prev.index * stride + i);
				}
			}
			chordIdx.add({ index: i, a, b }, rect);
			fixed.push({ net: identity[i]!, a, b });
		}
	}

	if (bestCross < Infinity) {
		fail(
			'Separate nets touch or cross without an orthogonal bridge; use ortho, a shared net, or an explicit junction.',
			connections[bestCross % stride]!.line,
			undefined,
			'routing'
		);
	}

	if (orthogonal.length === 0) return { routes, report: EMPTY_REPORT };

	const groups = unions(connections.length);
	const termOwner = new Map<string, number>();
	const termCache = new Map<string, { placed: PlacedPort; term: RouterTerminal; comp: SchematicComponent }>();
	const getTerm = (at: SchematicEndpoint, key: string): { placed: PlacedPort; term: RouterTerminal; comp: SchematicComponent } => {
		const hit = termCache.get(key);
		if (hit !== undefined) return hit;
		const placed = endpoint(at);
		const cid = at.componentId;
		const comp = components.get(cid)!;
		const owner = owners.get(cid) ?? -1;
		if (isMeetingPoint(comp)) {
			const res = { placed, comp, term: { owner, point: placed.point, escape: placed.point } };
			termCache.set(key, res);
			return res;
		}
		const body = preBodies?.[owner] ?? bodyRect(comp, 0);
		let esc = {
			x: placed.normal.x < 0 ? body.minX - clearance : placed.normal.x > 0 ? body.maxX + clearance : placed.point.x,
			y: placed.normal.y < 0 ? body.minY - clearance : placed.normal.y > 0 ? body.maxY + clearance : placed.point.y
		};
		const orig = esc;
		if (placed.normal.x === 0) {
			for (const t of labelRects(comp, defaultLabels)) {
				const r = inflate(t, TEXT_WIRE_CLEARANCE);
				if (esc.x <= r.minX || esc.x >= r.maxX) continue;
				if (placed.normal.y < 0 && r.minY < esc.y && r.maxY > esc.y - clearance) esc = { x: esc.x, y: r.minY };
				if (placed.normal.y > 0 && r.maxY > esc.y && r.minY < esc.y + clearance) esc = { x: esc.x, y: r.maxY };
			}
		}
		if (esc !== orig) {
			const exit = spanOf(esc, esc);
			if ((bounds !== undefined && (esc.x < 0 || esc.y < 0 || esc.x > toMilli(bounds.width) || esc.y > toMilli(bounds.height))) || occupied.query(exit).some((e) => e.pin === undefined && e.owner !== cid && overlaps(exit, e.rect))) {
				esc = orig;
			}
		}
		/* Stop the lead at the near edge. A label containing its exit would be
		   relaxed by the grid, letting the entire wire cross the text. */
		const point = placed.point;
		for (const r of testPointLabels.query(spanOf(point, esc))) {
			if (!segmentEntersRect(point, esc, r)) continue;
			if (point.x <= r.minX) esc.x = r.minX;
			if (point.x >= r.maxX) esc.x = r.maxX;
			if (point.y <= r.minY) esc.y = r.minY;
			if (point.y >= r.maxY) esc.y = r.maxY;
		}
		const res = { placed, comp, term: { owner, point, escape: esc } };
		termCache.set(key, res);
		return res;
	};

	const stubs: { index: number; owner: string; name: string; a: IPoint; b: IPoint; rect: IRect }[] = [];
	const wireEnds: { from: { placed: PlacedPort; term: RouterTerminal; comp: SchematicComponent }; to: { placed: PlacedPort; term: RouterTerminal; comp: SchematicComponent } }[] = new Array(orthogonal.length);
	const pushStub = (index: number, name: string, { comp, term: { point: a, escape: b } }: { term: RouterTerminal; comp: SchematicComponent }) =>
		stubs.push({ index, owner: comp.id, name, a, b, rect: spanOf(a, b) });
	for (let p = 0; p < orthogonal.length; p += 1) {
		const i = orthogonal[p]!;
		const c = connections[i]!;
		const fk = fromKeys[i]!;
		const tk = toKeys[i]!;
		const f = getTerm(c.from, fk);
		const t = getTerm(c.to, tk);
		wireEnds[p] = { from: f, to: t };
		if (c.relation === 'signal') {
			groups.tie(termOwner, fk, i);
			groups.tie(termOwner, tk, i);
		}
		pushStub(i, fk, f);
		pushStub(i, tk, t);
	}

	const sortedStubs = [...stubs].sort((l, r) => l.rect.minX - r.rect.minX || l.index - r.index);
	const stubIdx = new Buckets<(typeof stubs)[number]>();
	for (const s of sortedStubs) {
		for (const o of stubIdx.query(s.rect, true)) {
			if (identity[o.index] !== identity[s.index] && segmentContact(s.a, s.b, o.a, o.b) !== undefined) {
				const [first, second] = s.index > o.index ? [o, s] : [s, o];
				fail(
					`${first.name} and ${second.name} sit too close to route apart as separate nets: the wires leaving them would touch. Move one of them away, or join them with a shared net.`,
					connections[second.index]!.line,
					undefined,
					'routing'
				);
			}
		}
		stubIdx.add(s, s.rect);
	}

	/* Stubs are already in source order! */
	for (let si = 0; si < stubs.length; si += 1) {
		const s = stubs[si]!;
		const c = connections[s.index]!;
		const pair = wireEnds[si >> 1]!;
		const p0 = pair.from.placed;
		const p1 = pair.to.placed;
		const facing =
			(p0.point.x === p1.point.x || p0.point.y === p1.point.y) &&
			Math.sign(p1.point.x - p0.point.x) === p0.normal.x &&
			Math.sign(p1.point.y - p0.point.y) === p0.normal.y &&
			p1.normal.x === -p0.normal.x &&
			p1.normal.y === -p0.normal.y;
		let freeHit: string | undefined;
		for (const e of occupied.query(s.rect, true)) {
			if (e.owner === s.owner) continue;
			if (e.body) {
				if (!(facing && (e.owner === c.from.componentId || e.owner === c.to.componentId)) && segmentEntersRect(s.a, s.b, e.rect)) {
					fail(`${s.name} sits against ${e.owner}: the wire leaving it would run straight through ${e.owner}. Move one of them away.`, c.line, undefined, 'routing');
				}
			} else if (e.pin !== undefined && freeHit === undefined && segmentContact(s.a, s.b, e.point!, e.point!) !== undefined) {
				freeHit = e.pin;
			}
		}
		if (freeHit !== undefined) {
			fail(
				`${s.name} sits against ${freeHit}, which nothing is wired to: the wire leaving ${s.name} would read as joined to it. Move one of them away, or wire ${freeHit}.`,
				c.line,
				undefined,
				'routing'
			);
		}
	}

	/* A triangle and a diamond are as long as the run inside the circle of a test point, so their wire turns further out. */
	const ended = ({ term, comp }: { term: RouterTerminal; comp: SchematicComponent }, marker: string): RouterTerminal => ({ ...term, far: comp.kind === 'testpoint' && (marker === 'triangle' || marker === 'diamond') });
	const wires: RouterWire[] = orthogonal.map((i, pos) => {
		const c = connections[i]!;
		const sig = c.relation === 'signal';
		const ends = wireEnds[pos]!;
		return {
			from: ended(ends.from, c.markerStart),
			to: ended(ends.to, c.markerEnd),
			net: identity[i]!,
			group: sig ? groups.find(i) : -1,
			joinFrom: sig && c.markerStart === 'none',
			joinTo: sig && c.markerEnd === 'none',
			meetFrom: isMeetingPoint(ends.from.comp),
			meetTo: isMeetingPoint(ends.to.comp),
			label: (route) => labelRectAt(c, midpoint(route)),
			look: [c.label, c.markerStart, c.markerEnd, c.color.value, c.width, c.dashed].join('\0')
		};
	});

	const result = routeWires({
		bounds: bounds === undefined ? undefined : { width: bounds.width * 1000, height: bounds.height * 1000 },
		obstacles,
		wires,
		fixed,
		attempts: routingAttempts
	});
	if (result.failed !== undefined) {
		const oi = orthogonal[result.failed]!;
		const c = connections[oi]!;
		if (result.reason === 'complexity') {
			fail(`Orthogonal routing complexity exceeds ${fmtCount(MAX_ROUTER_STATES)} search states.`, c.line, undefined, 'routing');
		}
		fail(
			`No orthogonal route from ${fromKeys[oi]} to ${toKeys[oi]} clears every component and earlier trace: move one of them apart, widen the fence bounds, or join the traces that meet with a shared net.`,
			c.line,
			undefined,
			'routing'
		);
	}

	const junctions = new Map<number, IPoint>();
	const horizontals: { index: number; y: number; low: number; high: number }[] = [];
	const verticals: { index: number; x: number; low: number; high: number }[] = [];
	const cells = new Map<number, { x: number; y: number; load: number }>();
	const cellSize = SCHEMATIC_CONGESTION_CELL_SIZE * 1000;

	for (let pos = 0; pos < orthogonal.length; pos += 1) {
		const i = orthogonal[pos]!;
		const routed = result.wires[pos]!;
		const pts = routed.points as IPoint[];
		points[i] = pts;
		if (routed.junction !== undefined) junctions.set(i, routed.junction);
		checkMarkers(connections[i]!, pts, occupied);
		for (let s = 1; s < pts.length; s += 1) {
			const a = pts[s - 1]!;
			const b = pts[s]!;
			const { minX: x0, maxX: x1, minY: y0, maxY: y1 } = spanOf(a, b);
			if (a.y === b.y) horizontals.push({ index: i, y: a.y, low: x0, high: x1 });
			else verticals.push({ index: i, x: a.x, low: y0, high: y1 });
			const c0 = Math.floor(x0 / cellSize);
			const c1 = Math.floor(x1 / cellSize);
			const r0 = Math.floor(y0 / cellSize);
			const r1 = Math.floor(y1 / cellSize);
			for (let col = c0; col <= c1; col += 1) {
				const base = (col + 1_048_576) * 2_097_152 + 1_048_576;
				for (let row = r0; row <= r1; row += 1) {
					const k = base + row;
					const e = cells.get(k);
					if (e === undefined) cells.set(k, { x: col * SCHEMATIC_CONGESTION_CELL_SIZE, y: row * SCHEMATIC_CONGESTION_CELL_SIZE, load: 1 });
					else e.load += 1;
				}
			}
		}
	}

	const joins = new Map<number, IPoint[]>();
	const allCrossings = new Map<number, Map<number, number[]>>();
	let crossingCount = 0;
	if (verticals.length > 0 && horizontals.length > 0) {
		const rank: number[] = [];
		const order = paintOrder(connections);
		order.forEach((w, at) => {
			rank[w] = at;
		});
		const dots = new Map<string, IPoint & { top: number }>();
		horizontals.sort((l, r) => l.y - r.y || l.index - r.index);
		for (const i of orthogonal) {
			const route = points[i]!;
			const myNet = identity[i]!;
			for (let s = 1; s < route.length; s += 1) {
				const a = route[s - 1]!;
				const b = route[s]!;
				if (a.x !== b.x) continue;
				const { minY: lo, maxY: hi } = spanOf(a, b);
				const first = bsearch(horizontals.length, (m) => horizontals[m]!.y <= lo);
				let segList: number[] | undefined;
				let lastY = NaN;
				for (let cur = first; cur < horizontals.length && horizontals[cur]!.y < hi; cur += 1) {
					const run = horizontals[cur]!;
					if (!(run.low < a.x && a.x < run.high)) continue;
					/* v8 ignore next -- routeWires rejects self-intersecting wires; guard prevents self-junction dots. */
					if (run.index === i) continue;
					if (identity[run.index] === myNet) {
						const key = `${a.x},${run.y}`;
						const dot = dots.get(key) ?? { x: a.x, y: run.y, top: 0 };
						dot.top = Math.max(dot.top, rank[i]!, rank[run.index]!);
						dots.set(key, dot);
						continue;
					}
					if (run.y === lastY) continue;
					if (++crossingCount > wireCrossings) {
						fail(`Wire crossing complexity exceeds ${fmtCount(wireCrossings)} intersections.`, connections[i]!.line, undefined, 'routing');
					}
					lastY = run.y;
					if (segList === undefined) {
						segList = [];
						let byWire = allCrossings.get(i);
						if (byWire === undefined) allCrossings.set(i, (byWire = new Map()));
						byWire.set(s - 1, segList);
					}
					segList.push(run.y);
				}
			}
		}
		for (const dot of dots.values()) append(joins, order[dot.top]!, dot);
	}

	const radius = SCHEMATIC_BRIDGE_RADIUS * 1000;
	const ends = new Map<number, Map<number, number[]>>();
	if (crossingCount > 0) {
		verticals.sort((l, r) => l.x - r.x);
		const addEnd = (net: number, x: number, y: number): void => {
			let byX = ends.get(net);
			if (byX === undefined) ends.set(net, (byX = new Map()));
			append(byX, x, y);
		};
		for (const i of orthogonal) {
			const pts = points[i]!;
			const net = identity[i]!;
			addEnd(net, pts[0]!.x, pts[0]!.y);
			addEnd(net, pts.at(-1)!.x, pts.at(-1)!.y);
		}
	}
	const roomFor = (myNet: number, x: number): ((y: number) => number) => {
		const segEnds = ends.get(myNet)?.get(x);
		const minX = x - 2 * radius;
		const vStart = bsearch(verticals.length, (m) => verticals[m]!.x <= minX);
		let vEnd = vStart;
		while (vEnd < verticals.length && verticals[vEnd]!.x < x) vEnd += 1;
		return (y: number): number => {
			let limit = radius;
			if (segEnds !== undefined) {
				for (let j = 0; j < segEnds.length; j += 1) {
					const d = Math.abs(segEnds[j]! - y);
					if (d <= radius) limit = Math.min(limit, Math.floor((d - 1) / 1000) * 1000);
				}
			}
			for (let k = vStart; k < vEnd; k += 1) {
				const run = verticals[k]!;
				if (identity[run.index] !== myNet && run.low < y + radius && run.high > y - radius) {
					limit = Math.min(limit, Math.floor((x - run.x) / 2));
				}
			}
			return limit;
		};
	};
	for (const i of orthogonal) {
		const { d, extrema } = orthogonalPathData(points[i]!, allCrossings.get(i), roomFor, identity[i]!, connections[i]!.line);
		const junction = junctions.get(i);
		const dots = joins.get(i);
		routes[i] = {
			curve: 'ortho',
			d,
			points: extrema.map(unitPoint) as unknown as [SchematicPoint, SchematicPoint, ...SchematicPoint[]],
			...(junction === undefined ? {} : { junction: unitPoint(junction) }),
			...(dots === undefined ? {} : { joins: dots.map(unitPoint) })
		};
	}

	return {
		routes,
		report: {
			attempts: result.attempts,
			rippedUp: result.rippedUp.map((e) => ({ connectionIndex: orthogonal[e.wire]!, attempt: e.attempt })),
			congestion: [...cells.values()].sort((l, r) => l.x - r.x || l.y - r.y),
			nudged: false
		}
	};
}

export const routeConnections = (
	connections: readonly SchematicConnection[],
	components: ReadonlyMap<string, SchematicComponent>,
	bounds?: SchematicBounds,
	wireCrossings: number = MAX_SCHEMATIC_WIRE_CROSSINGS
): readonly RoutedConnection[] => routeSchematicConnections(connections, components, bounds, wireCrossings).routes;

export const routeConnection = (connection: SchematicConnection, components: ReadonlyMap<string, SchematicComponent>, bounds?: SchematicBounds): RoutedConnection =>
	routeSchematicConnections([connection], components, bounds).routes[0]!;

export const CONTAINERS = new Set('package component node device system partition fragment interaction region'.split(' '));
const PINNED = new Set('activation execution destruction'.split(' '));

function overlapAllowed(l: { component: SchematicComponent; rect: IRect }, r: { component: SchematicComponent; rect: IRect }): boolean {
	for (const [box, child] of [[l, r], [r, l]] as const) {
		if (!CONTAINERS.has(box.component.kind)) continue;
		if (contains(box.rect, child.rect)) return true;
		if (child.component.kind === 'component-port' || child.component.kind === 'gate') {
			const x = toMilli(child.component.x);
			const y = toMilli(child.component.y);
			if (x >= box.rect.minX && x <= box.rect.maxX && y >= box.rect.minY && y <= box.rect.maxY) return true;
		}
	}
	return (l.component.kind === 'lifeline' && PINNED.has(r.component.kind)) || (r.component.kind === 'lifeline' && PINNED.has(l.component.kind));
}

/** Whole units, away from the limit, so that the position in a message is one that fits. */
const wholeUnits = (v: number, up: boolean): number => Math.floor((up ? v + 999 : v) / 1000);

function separationAdvice(m: IRect, f: IRect, origin: SchematicComponent): string {
	const ox = (m.minX + m.maxX - f.minX - f.maxX) / 2;
	const oy = (m.minY + m.maxY - f.minY - f.maxY) / 2;
	const h = Math.abs(ox) >= Math.abs(oy);
	const shift = h ? (ox >= 0 ? f.maxX - m.minX : f.minX - m.maxX) : oy >= 0 ? f.maxY - m.minY : f.minY - m.maxY;
	const ov = h ? Math.min(m.maxX, f.maxX) - Math.max(m.minX, f.minX) : Math.min(m.maxY, f.maxY) - Math.max(m.minY, f.minY);
	const amt = wholeUnits(ov, true);
	const target = wholeUnits(toMilli(h ? origin.x : origin.y) + shift, shift > 0);
	return `by ${amt} unit${amt === 1 ? '' : 's'} ${h ? 'horizontally' : 'vertically'}; move ${origin.id} to ${h ? 'x' : 'y'} ${shift > 0 ? '>=' : '<='} ${target}`;
}

export const SCHEMATIC_SHEET_MARGIN = 24;

const insideBox = (c: SchematicComponent, r: IRect, x0: number, y0: number, x1: number, y1: number, defaultLabels: SchematicLabelMode): boolean => {
	const meets = isMeetingPoint(c);
	const bare = meets && (c.labels ?? defaultLabels) === 'none';
	const x = bare ? 0 : Math.max(c.id.length, c.label.length) * 7_000 + 8_000;
	const y = bare ? 0 : 30_000;
	return (bare || (!meets && c.kind !== 'ic' && c.labelPos === undefined)) && r.minX >= x0 + x && r.maxX <= x1 - x && r.minY >= y0 + y && r.maxY <= y1 - y;
};

/** Coordinates and extents are in thousandths of a sheet unit. */
export interface ResolvedAnnotation {
	readonly side: Exclude<AnnotationSide, 'auto'>;
	readonly p0: Readonly<SchematicPoint>;
	readonly p1: Readonly<SchematicPoint>;
	readonly labelPt: Readonly<SchematicPoint>;
	readonly anchor?: 'start' | 'end';
	/** Extent of the whole reference. */
	readonly rect: IRect;
	/** Painted areas alone. A diagonal arrow leaves the corners of `rect` empty. */
	readonly boxes: readonly IRect[];
}

const SIDES = ['top', 'bottom', 'right', 'left'] as const;

export function resolveAnnotationGeometry(
	a: SchematicAnnotation,
	byId: ReadonlyMap<string, SchematicComponent>,
	connections: readonly SchematicConnection[],
	routes: readonly RoutedConnection[],
	defaultLabels: SchematicLabelMode = 'both',
	offset = 0,
	flip = false
): ResolvedAnnotation {
	const part = byId.get(a.from.componentId)!;
	const isSigns = a.style === 'signs';
	const isVoltage = a.quantity === 'voltage';
	const frac = a.pos === 'before' ? 0.25 : a.pos === 'after' ? 0.75 : 0.5;
	// The stroke runs `half` each way from `at` along (ux, uy), then moves `reach` to one side.
	let at: IPoint;
	let ux: number;
	let uy: number;
	let half = 12_000;
	let reach = [12_000, 12_000, 12_000, 12_000];
	let slack = -1;
	if (!isVoltage && a.connectionIndex !== undefined) {
		const forward = connections[a.connectionIndex]!.from.componentId === a.from.componentId;
		const route = routes[a.connectionIndex]!;
		({ pt: at, ux, uy } = samplePolyline(tracePoints(route), forward ? frac : 1 - frac, route.curve === 'bezier'));
		if (!forward) half = -half;
	} else {
		const from = resolvePlaced(part, a.from.port)!.point;
		const to = resolvePlaced(byId.get(a.to.componentId)!, a.to.port)!.point;
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const len = Math.hypot(dx, dy);
		ux = dx / len;
		uy = dy / len;
		at = { x: from.x + dx * frac, y: from.y + dy * frac };
		half = isVoltage ? len / 2 - Math.min(8_000, len * 0.15) : Math.min(12_000, Math.max(6_000, len * 0.22));
		// A voltage arrow points at its positive end.
		if (isVoltage && !isSigns) half = -half;
		reach = [18_000, 18_000, 18_000, 18_000];
		if (a.from.componentId === a.to.componentId) {
			const box = bodyRect(part, 0);
			for (const r of labelRects(part, defaultLabels)) includeRect(box, r);
			const x = toMilli(part.x);
			const y = toMilli(part.y);
			reach = [y - box.minY, box.maxY - y, box.maxX - x, x - box.minX].map((r) => r + 10_000);
			// Prefer below, where the value line reaches barely further than the designator above.
			slack = 2_000;
		}
	}
	if (!Number.isFinite(ux)) fail('Annotation terminals coincide. Move the parts apart.', a.line, undefined, 'geometry');
	const first = Math.abs(ux) >= Math.abs(uy) ? 0 : 2;
	const k = a.side === 'auto' ? first + Number(reach[first + 1]! <= reach[first]! + (first ? -1 : slack) !== flip) : SIDES.indexOf(a.side);
	const side = SIDES[k]!;
	const nx = k < 2 ? 0 : 5 - 2 * k;
	const ny = k < 2 ? 2 * k - 1 : 0;
	if (Math.abs(nx ? uy : ux) < 0.5) {
		fail(`side=${side} runs along this annotation. Use ${nx ? 'top or bottom' : 'left or right'}.`, a.line, undefined, 'geometry');
	}
	const away = reach[k]! + offset;
	const mid = { x: at.x + nx * away, y: at.y + ny * away };
	const p0 = { x: Math.round(mid.x - ux * half), y: Math.round(mid.y - uy * half) };
	const p1 = { x: Math.round(mid.x + ux * half), y: Math.round(mid.y + uy * half) };
	const sx = Math.abs(p1.x - p0.x);
	const sy = Math.abs(p1.y - p0.y);
	const anchor = nx ? (nx < 0 ? 'end' : 'start') : undefined;
	const boxes: IRect[] = [];
	const stroke = (s: number, e: number): void => {
		const point = (t: number): IPoint => ({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t });
		boxes.push(inflate(spanOf(point(s), point(e)), 5_000));
	};
	if (isSigns) {
		stroke(0, 0);
		stroke(1, 1);
	} else {
		const n = sx && sy ? Math.min(64, Math.ceil(Math.abs(half) / 5_000)) : 1;
		for (let i = 0; i < n; i += 1) stroke(i / n, (i + 1) / n);
	}
	const label = (x: number, y: number): IPoint => ({ x: Math.round(mid.x + nx * x), y: Math.round(mid.y + (nx ? 4_000 : y)) });
	let labelPt = label(-4_000, 4_000);
	if (a.label) {
		const lw = toMilli(mathLabelTextWidthAt(a.label, 11));
		const area = (): IRect => {
			const left = labelPt.x - (nx ? (nx < 0 ? lw : 0) : lw / 2);
			return { minX: left - 3_000, minY: labelPt.y - 11_000, maxX: left + lw + 3_000, maxY: labelPt.y + 4_000 };
		};
		// Signs keep the label between them while it fits. Everything else sits
		// outside the stroke, clear of its slope.
		if (!isSigns || boxes.some((b) => overlaps(b, area()))) {
			const lean = nx ? (8_000 * sx) / sy : (Math.min(lw + 6_000, sx) / 2) * (sy / sx) + (isSigns ? 2_000 : 0);
			labelPt = label(8_000 + lean, ny < 0 ? -7_000 - lean : 15_000 + lean);
		}
		boxes.push(area());
	}
	const rect = emptyRect();
	for (const b of boxes) includeRect(rect, b);
	return { side, p0, p1, labelPt, ...(anchor && { anchor }), rect, boxes };
}

// Resolve once per canvas. Reserve explicit positions first, keeping the
// returned array in declaration order for source mapping and SVG recovery.
function placeAnnotations(
	document: SchematicDocument, routes: readonly RoutedConnection[], labels: SchematicLabelMode,
	byId: ReadonlyMap<string, SchematicComponent>, bounds: SchematicBounds | 'auto'
): ResolvedAnnotation[] {
	const marks = document.annotations!;
	const placed: ResolvedAnnotation[] = [];
	const sheet = bounds === 'auto' ? undefined : { minX: 0, minY: 0, maxX: toMilli(bounds.width), maxY: toMilli(bounds.height) };
	const taken = new Buckets<{ rect: IRect; line: number }>();
	const obstacles = new Buckets<{ rect: IRect; solid: boolean; a: IPoint | undefined; b: IPoint | undefined }>();
	const block = (rect: IRect, solid: boolean, a?: IPoint, b?: IPoint): void => obstacles.add({ rect, solid, a, b }, rect);
	for (const c of document.components) {
		if (!CONTAINERS.has(c.kind)) block(bodyRect(c, 0), true);
		for (const rect of labelRects(c, labels)) block(rect, false);
	}
	routes.forEach((route, i) => {
		const text = wireLabelRect(document.connections[i]!, route);
		if (text) block(text, false);
		const pts = tracePoints(route);
		for (let s = 1; s < pts.length; s += 1) {
			const a = pts[s - 1]!;
			const b = pts[s]!;
			block(spanOf(a, b), true, a, b);
		}
	});
	for (const auto of [false, true]) {
		for (let i = 0; i < marks.length; i++) {
			const a = marks[i]!;
			if ((a.side === 'auto') !== auto) continue;
			let best: ResolvedAnnotation | undefined;
			let bestCost = Infinity;
			let clash: number | undefined;
			let outside = false;
			const passed = [0, 0];
			// Nearest band first, trying the opposite side before moving out. The
			// first clear position wins, otherwise the one that hits least.
			for (let step = 0; step < 14; step += 1) {
				const flip = step % 2;
				if ((flip && !auto) || passed[flip]! >= bestCost) continue;
				const g = resolveAnnotationGeometry(a, byId, document.connections, routes, labels, (step >> 1) * 15_000, flip > 0);
				if (sheet && !contains(sheet, g.rect)) {
					outside = true;
					continue;
				}
				let cost = passed[flip]!;
				let free = true;
				for (const box of g.boxes) {
					for (const t of taken.query(box)) {
						if (overlaps(t.rect, box)) {
							free = false;
							clash = t.line;
						}
					}
					for (const o of obstacles.query(box)) {
						if (!overlaps(o.rect, box) || (o.a && !segmentEntersRect(o.a, o.b!, box))) continue;
						cost += 1;
						// Beyond another part or wire, a reference would read as belonging
						// to it. Only a voltage between two parts may step over one.
						if (o.solid && (a.quantity === 'current' || a.from.componentId === a.to.componentId)) passed[flip] = 1_000;
					}
				}
				if (free && cost < bestCost) {
					best = g;
					bestCost = cost;
				}
			}
			if (!best) {
				fail(
					outside
						? `Annotation exceeds the declared ${(bounds as SchematicBounds).width}x${(bounds as SchematicBounds).height} bounds. Use bounds="auto" or change side.`
						: `Annotation overlaps line ${clash}. Change side or position.`,
					a.line,
					undefined,
					'geometry'
				);
			}
			placed[i] = best;
			for (const rect of best.boxes) taken.add({ rect, line: a.line }, rect);
		}
	}
	return placed;
}

function measureSheet(
	document: SchematicDocument,
	routes: readonly RoutedConnection[],
	rects: readonly IRect[],
	defaultLabels: SchematicLabelMode,
	marks?: readonly ResolvedAnnotation[]
): SchematicSheet {
	const box = emptyRect();
	for (const r of rects) includeRect(box, r);
	for (let i = 0; i < document.components.length; i += 1) {
		const c = document.components[i]!;
		if (insideBox(c, rects[i]!, box.minX, box.minY, box.maxX, box.maxY, defaultLabels)) continue;
		includeRect(box, componentExtent(c, false, defaultLabels));
	}
	for (let i = 0; i < routes.length; i += 1) {
		const route = routes[i]!;
		for (const p of route.points) growRect(box, toMilli(p.x), toMilli(p.y));
		const cn = document.connections[i]!;
		if (cn.label !== undefined) includeRect(box, wireLabelRect(cn, route)!);
	}
	if (marks) for (const g of marks) includeRect(box, g.rect);
	const margin = SCHEMATIC_SHEET_MARGIN * 1000;
	let x = Math.floor((box.minX - margin) / 1000);
	let y = Math.floor((box.minY - margin) / 1000);
	let width = Math.ceil((box.maxX + margin) / 1000) - x;
	let height = Math.ceil((box.maxY + margin) / 1000) - y;
	const wider = Math.max(0, MIN_SCHEMATIC_BOUND - width);
	const taller = Math.max(0, MIN_SCHEMATIC_BOUND - height);
	x -= Math.floor(wider / 2);
	y -= Math.floor(taller / 2);
	width += wider;
	height += taller;
	if (width > MAX_SCHEMATIC_BOUND || height > MAX_SCHEMATIC_BOUND) {
		fail(
			`The drawing spans ${width}x${height}, which is more than the ${fmtCount(MAX_SCHEMATIC_BOUND)} units a sheet may measure on a side; move the parts closer together.`,
			undefined,
			undefined,
			'geometry'
		);
	}
	return { x, y, width, height };
}

export function validateSchematicGeometry(
	document: SchematicDocument,
	fence: SchematicFence,
	routedConnections?: readonly RoutedConnection[],
	byId?: ReadonlyMap<string, SchematicComponent>
): { readonly routes: readonly RoutedConnection[]; readonly report: SchematicRoutingReport; readonly sheet: SchematicSheet; readonly marks?: readonly ResolvedAnnotation[] } {
	const comps = document.components;
	const n = comps.length;
	const rects: IRect[] = new Array(n);
	const ordered: { component: SchematicComponent; rect: IRect }[] = new Array(n);
	for (let i = 0; i < n; i += 1) {
		const component = comps[i]!;
		const rect = bodyRect(component, 0);
		rects[i] = rect;
		ordered[i] = { component, rect };
	}
	ordered.sort((l, r) => l.rect.minX - r.rect.minX || l.rect.minY - r.rect.minY || l.component.line - r.component.line);
	const seenBodies = new Buckets<{ component: SchematicComponent; rect: IRect }>();
	for (const cur of ordered) {
		for (const prev of seenBodies.query(cur.rect, true)) {
			if (overlaps(prev.rect, cur.rect) && !overlapAllowed(prev, cur)) {
				fail(
					`${cur.component.id} overlaps ${prev.component.id} ${separationAdvice(cur.rect, prev.rect, cur.component)}, or use a UML container.`,
					cur.component.line,
					undefined,
					'geometry'
				);
			}
		}
		seenBodies.add(cur, cur.rect);
	}
	const bounds = fence.bounds ?? 'auto';
	const defaultLabels = fence.labels ?? 'both';
	const limits = resolveSchematicLimits(fence.limits);
	const route = () =>
		routedConnections !== undefined
			? { routes: routedConnections, report: EMPTY_REPORT }
			: document.connections.length === 0
				? { routes: [], report: EMPTY_REPORT }
				: routeSchematicConnections(
						document.connections,
						byId ?? indexById(comps),
						bounds === 'auto' ? undefined : bounds,
						limits.wireCrossings,
						limits.routingAttempts,
						defaultLabels,
						rects,
						comps
					);
	const finish = (routed: ReturnType<typeof route>) => {
		const marks = document.annotations && placeAnnotations(document, routed.routes, defaultLabels, byId ?? indexById(comps), bounds);
		const sheet = bounds === 'auto' ? measureSheet(document, routed.routes, rects, defaultLabels, marks) : { x: 0, y: 0, ...bounds };
		return marks ? { ...routed, sheet, marks } : { ...routed, sheet };
	};
	if (bounds === 'auto') return finish(route());
	const width = toMilli(bounds.width);
	const height = toMilli(bounds.height);
	for (let i = 0; i < n; i += 1) {
		const c = comps[i]!;
		if (insideBox(c, rects[i]!, 0, 0, width, height, defaultLabels)) continue;
		const ext = componentExtent(c, false, defaultLabels);
		if (ext.minX >= 0 && ext.minY >= 0 && ext.maxX <= width && ext.maxY <= height) continue;
		const ov: string[] = [];
		const add = (delta: number, desc: string, axis: 'x' | 'y', low: boolean) => {
			if (delta > 0) ov.push(`extends ${wholeUnits(delta, true)} ${desc}; move ${c.id} to ${axis} ${low ? '>=' : '<='} ${wholeUnits(toMilli(c[axis]) + (low ? delta : -delta), low)}`);
		};
		add(-ext.minX, 'left of x=0', 'x', true);
		add(ext.maxX - width, `past x=${bounds.width}`, 'x', false);
		add(-ext.minY, 'above y=0', 'y', true);
		add(ext.maxY - height, `past y=${bounds.height}`, 'y', false);
		fail(
			`${c.id} geometry exceeds the declared ${bounds.width}x${bounds.height} bounds: ${ov.join(', and ')}. Widen the fence bounds if the diagram needs the room.`,
			c.line,
			undefined,
			'geometry'
		);
	}
	const routed = route();
	if (routed.routes.length !== document.connections.length) throw new TypeError('Routed connection count does not match the schematic document.');
	for (let i = 0; i < document.connections.length; i += 1) {
		if (!routed.routes[i]!.points.every((p) => p.x >= 0 && p.y >= 0 && p.x <= bounds.width && p.y <= bounds.height)) {
			fail('Connection trace exceeds the declared schematic bounds.', document.connections[i]!.line, undefined, 'routing');
		}
	}
	return finish(routed);
}

export const validateDocumentGeometry = (
	document: SchematicDocument,
	fence: SchematicFence,
	routedConnections?: readonly RoutedConnection[]
): readonly RoutedConnection[] => validateSchematicGeometry(document, fence, routedConnections).routes;
