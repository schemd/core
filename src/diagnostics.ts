/**
 * Structured diagnostics, pure-geometry label-overlap auditing, and single-call
 * document auditing for editors, converters, and AI repair loops.
 *
 * Reachable only as `@schemd/core/diagnostics`; intentionally excluded from the
 * root entry so compile-only bundles pay zero bytes.
 *
 * @packageDocumentation
 */
import { contains, epKey, fromMilli, indexById, overlaps, segmentEntersRect, toMilli, type IPoint, type IRect } from './geom.js';
import {
	bodyRect,
	componentTextLayout,
	connectionLabelRectangle,
	labelRects,
	routeConnections,
	type RoutedConnection,
	type SchematicRectangle,
	type SchematicRoutingReport
} from './layout.js';
import { buildNetlist, verifyNetlist, type SchematicDiagnostic, type SchematicNetlist } from './netlist.js';
import { diagnoseSchematic, parseSchematic } from './parser.js';
import type { SchematicPlacement } from './placement.js';
import { parsedSchematicEvidence, parsedSchematicGeometry } from './route-cache.js';
import { describeComponentPorts, SCHEMATIC_COMPONENT_SCHEMAS } from './schema.js';
import { parseAttributes, scanDeclaration, splitDeclarationTail } from './syntax.js';
import {
	COMPONENT_KINDS,
	SchematicSyntaxError,
	type ComponentKind,
	type SchematicComponent,
	type SchematicDiagnosticCode,
	type SchematicDocument,
	type SchematicFence,
	type SchematicLabelPosition,
	type SchematicSheet,
	type SchematicSourceDiagnostic
} from './types.js';

/** Stable fine-grained diagnostic sub-codes parsed from compiler diagnostics. */
export const SCHEMATIC_DIAGNOSTIC_SUBCODES = [
	'overlap',
	'wire-against-body',
	'wire-against-free-pin',
	'wire-no-route',
	'wire-too-close',
	'wire-route-intersects',
	'wire-marker-intersects',
	'wire-bridge-crowded',
	'wire-crossing-limit',
	'wire-complexity-limit',
	'wire-out-of-bounds',
	'component-out-of-bounds',
	'sheet-too-large',
	'unknown-kind',
	'unknown-component',
	'invalid-port',
	'self-connection',
	'duplicate-id',
	'duplicate-option',
	'malformed-option',
	'invalid-color',
	'missing-color',
	'bus-width-required',
	'bus-width-mismatch',
	'placement-cycle',
	'placement-depth-limit',
	'placement-unknown-ref',
	'placement-invalid-port',
	'placement-self-ref',
	'placement-negative-gap',
	'subcircuit-error',
	'empty-document',
	'invalid-source',
	'invalid-options',
	'svg-byte-limit',
	'other'
] as const;

/** A stable fine-grained diagnostic identifier. */
export type SchematicDiagnosticSubcode = (typeof SCHEMATIC_DIAGNOSTIC_SUBCODES)[number];

/** Optional declared-component context used to enrich diagnostics with valid ports. */
export interface DiagnosticComponentContext {
	readonly kind: string;
	readonly options?: Readonly<Record<string, string>>;
}

/** Structured, machine-actionable view of one compiler diagnostic. */
export interface ClassifiedSchematicDiagnostic {
	readonly code: SchematicDiagnosticCode;
	readonly subcode: SchematicDiagnosticSubcode;
	readonly message: string;
	readonly line?: number;
	readonly column?: number;
	readonly endColumn?: number;
	readonly data: Readonly<Record<string, string | number | readonly string[]>>;
	readonly hint?: string;
}

/** Input accepted by {@link classifyDiagnostic}. */
export type DiagnosticInput =
	| SchematicSourceDiagnostic
	| SchematicSyntaxError
	| {
			readonly code?: SchematicDiagnosticCode;
			readonly message: string;
			readonly line?: number;
			readonly column?: number;
			readonly endColumn?: number;
	  };

const safePorts = (entry: DiagnosticComponentContext | undefined): readonly string[] | undefined => {
	if (entry === undefined || !Object.hasOwn(SCHEMATIC_COMPONENT_SCHEMAS, entry.kind)) return undefined;
	try {
		return describeComponentPorts(entry.kind, entry.options);
	} catch {
		return undefined;
	}
};

const stripLinePrefix = (input: DiagnosticInput): string => {
	if (input instanceof SchematicSyntaxError && input.line !== undefined) {
		return input.message.slice(`Line ${input.line}: `.length);
	}
	return input.message;
};

interface RuleMatch {
	readonly subcode: SchematicDiagnosticSubcode;
	readonly data: Readonly<Record<string, string | number | readonly string[]>>;
	readonly hint?: string;
}

const parseNum = (raw: string): number => Number(raw.replaceAll(',', ''));

const matchDiagnostic = (message: string, components?: ReadonlyMap<string, DiagnosticComponentContext>): RuleMatch => {
	let m: RegExpExecArray | null;
	if ((m = /^(\S+) overlaps (\S+) by (\d+) units? (horizontally|vertically); move (\S+) to (x|y) (>=|<=) (-?\d+)/.exec(message)) !== null) {
		return {
			subcode: 'overlap',
			data: { first: m[1]!, second: m[2]!, amount: Number(m[3]!), orientation: m[4]!, moveId: m[5]!, axis: m[6]!, operator: m[7]!, target: Number(m[8]!) },
			hint: `Move ${m[5]} so ${m[6]} ${m[7]} ${m[8]}.`
		};
	}
	if ((m = /^(\S+) sits against (\S+): the wire leaving it/.exec(message)) !== null) {
		return { subcode: 'wire-against-body', data: { endpoint: m[1]!, obstacle: m[2]! }, hint: `Increase spacing between ${m[1]} and ${m[2]}.` };
	}
	if ((m = /^(\S+) sits against (\S+), which nothing is wired to/.exec(message)) !== null) {
		return { subcode: 'wire-against-free-pin', data: { endpoint: m[1]!, freePin: m[2]! }, hint: `Separate ${m[1]} from ${m[2]}, or wire ${m[2]}.` };
	}
	if ((m = /^No orthogonal route from (\S+) to (\S+) clears every component/.exec(message)) !== null) {
		return { subcode: 'wire-no-route', data: { from: m[1]!, to: m[2]! }, hint: `Spread components apart between ${m[1]} and ${m[2]} or use bounds="auto".` };
	}
	if ((m = /^(\S+) and (\S+) sit too close to route apart/.exec(message)) !== null) {
		return { subcode: 'wire-too-close', data: { first: m[1]!, second: m[2]! }, hint: `Separate ${m[1]} and ${m[2]} or share a net.` };
	}
	if ((m = /^(Line|Bézier) route intersects (\S+);/.exec(message)) !== null) {
		return { subcode: 'wire-route-intersects', data: { curve: m[1] === 'Line' ? 'line' : 'bezier', obstacle: m[2]! }, hint: `Switch the wire to [ortho] or move ${m[2]}.` };
	}
	if ((m = /^(\S+) marker intersects (\S+);/.exec(message)) !== null) {
		return { subcode: 'wire-marker-intersects', data: { marker: m[1]!, obstacle: m[2]! }, hint: `Use [ortho] or move ${m[2]} away from the terminal.` };
	}
	if (message.startsWith('Wire crossings are too close')) return { subcode: 'wire-bridge-crowded', data: {}, hint: 'Spread crossing wires further apart.' };
	if ((m = /^Wire crossing complexity exceeds ([\d,]+) intersections/.exec(message)) !== null) {
		return { subcode: 'wire-crossing-limit', data: { limit: parseNum(m[1]!) }, hint: 'Reduce crossings or raise limits.wireCrossings.' };
	}
	if ((m = /^Orthogonal routing complexity exceeds ([\d,]+) search states/.exec(message)) !== null) {
		return { subcode: 'wire-complexity-limit', data: { limit: parseNum(m[1]!) }, hint: 'Simplify routing congestion or increase spacing.' };
	}
	if (message.startsWith('Connection trace exceeds')) return { subcode: 'wire-out-of-bounds', data: {}, hint: 'Widen bounds or omit bounds to use bounds="auto".' };
	if ((m = /^(\S+) exceeds the declared schematic bounds/.exec(message)) !== null) {
		return { subcode: 'component-out-of-bounds', data: { componentId: m[1]! }, hint: `Move ${m[1]} inside bounds or omit bounds to use bounds="auto".` };
	}
	if ((m = /^The drawing spans (\d+)x(\d+), which is more than the ([\d,]+) units/.exec(message)) !== null) {
		return { subcode: 'sheet-too-large', data: { width: Number(m[1]!), height: Number(m[2]!), maxBound: parseNum(m[3]!) }, hint: 'Bring components closer together.' };
	}
	if ((m = /^Unsupported component kind (\S+)\.$/.exec(message)) !== null) {
		return { subcode: 'unknown-kind', data: { kind: m[1]!, validKinds: COMPONENT_KINDS }, hint: `Check valid component kinds in @schemd/core/schema.` };
	}
	if ((m = /^Unknown component (\S+)\.$/.exec(message)) !== null) {
		return { subcode: 'unknown-component', data: { componentId: m[1]! }, hint: `Declare component ${m[1]} before wiring it.` };
	}
	if ((m = /^Port ([^.\s]+)\.(\S+) is invalid for (\S+)\.$/.exec(message)) !== null) {
		const validPorts = safePorts(components?.get(m[1]!) ?? { kind: m[3]! });
		return {
			subcode: 'invalid-port',
			data: { componentId: m[1]!, port: m[2]!, kind: m[3]!, ...(validPorts === undefined ? {} : { validPorts }) },
			hint: validPorts === undefined ? `Inspect valid ports for ${m[3]}.` : `Valid ports for ${m[1]} (${m[3]}): ${validPorts.join(', ')}.`
		};
	}
	if ((m = /^(\S+) cannot connect to itself/.exec(message)) !== null) {
		return { subcode: 'self-connection', data: { endpoint: m[1]! }, hint: 'Connect two distinct terminals.' };
	}
	if ((m = /^Duplicate component ID (\S+)\.$/.exec(message)) !== null) {
		return { subcode: 'duplicate-id', data: { componentId: m[1]! }, hint: `Rename the duplicate ${m[1]} declaration to a unique ID.` };
	}
	if ((m = /^Duplicate option (\S+)\.$/.exec(message)) !== null) {
		return { subcode: 'duplicate-option', data: { option: m[1]! }, hint: `Remove the repeated ${m[1]} option.` };
	}
	if (message === 'A declaration color is required.') {
		return { subcode: 'missing-color', data: {}, hint: 'Add a color token such as #amber, #blue, #cyan, #purple, #slate, or #emerald.' };
	}
	if (message.includes('color')) {
		return { subcode: 'invalid-color', data: {}, hint: 'Use a semantic token (#amber, #blue, #cyan, #purple, #slate, #emerald), hex color, or rgb()/hsl().' };
	}
	if (message === 'Bus connections require an explicit width option.') {
		return { subcode: 'bus-width-required', data: {}, hint: 'Add width=<N> inside the connection options bracket.' };
	}
	if ((m = /^Connection width (\d+) is incompatible with (\d+)-bit source and (\d+)-bit target/.exec(message)) !== null) {
		return { subcode: 'bus-width-mismatch', data: { width: Number(m[1]!), sourceWidth: Number(m[2]!), targetWidth: Number(m[3]!) }, hint: 'Match the connection width to both port widths.' };
	}
	if ((m = /^Placement cycle: ([^.]+)\./.exec(message)) !== null) {
		return { subcode: 'placement-cycle', data: { cycle: m[1]!.split(' -> ') }, hint: 'Anchor one component in the cycle with at (x, y).' };
	}
	if ((m = /^(\S+) sits (\d+) placements deep/.exec(message)) !== null) {
		return { subcode: 'placement-depth-limit', data: { componentId: m[1]!, depth: Number(m[2]!) }, hint: 'Anchor an intermediate component with at (x, y).' };
	}
	if ((m = /^(\S+) is placed relative to (\S+), which the document never declares/.exec(message)) !== null) {
		return { subcode: 'placement-unknown-ref', data: { componentId: m[1]!, ref: m[2]! }, hint: `Declare ${m[2]} or use at (x, y).` };
	}
	if ((m = /^(\S+) has no terminal named (\S+)/.exec(message)) !== null) {
		const validPorts = safePorts(components?.get(m[1]!));
		return {
			subcode: 'placement-invalid-port',
			data: { componentId: m[1]!, port: m[2]!, ...(validPorts === undefined ? {} : { validPorts }) },
			hint: validPorts === undefined ? `Use a valid terminal name on ${m[1]}.` : `Valid ports for ${m[1]}: ${validPorts.join(', ')}.`
		};
	}
	if ((m = /^(\S+) is placed relative to itself/.exec(message)) !== null) {
		return { subcode: 'placement-self-ref', data: { componentId: m[1]! }, hint: 'Reference another component or use at (x, y).' };
	}
	if ((m = /^(\S+) states a negative by distance of (-?[\d.]+)/.exec(message)) !== null) {
		return { subcode: 'placement-negative-gap', data: { componentId: m[1]!, gap: Number(m[2]!) }, hint: 'Use a non-negative gap with the opposite direction.' };
	}
	if (message.startsWith('Subcircuit ') || message.startsWith('Place subcircuit ') || message.startsWith('expose only belongs')) {
		return { subcode: 'subcircuit-error', data: {} };
	}
	if (message === 'A schematic must declare at least one component.') {
		return { subcode: 'empty-document', data: {}, hint: 'Add at least one component declaration.' };
	}
	if (message === 'Schematic source must be a string.') return { subcode: 'invalid-source', data: {} };
	if (message.endsWith('options must be an object.')) return { subcode: 'invalid-options', data: {} };
	if ((m = /^Compiled SVG exceeds the ([\d,]+) byte output limit/.exec(message)) !== null) {
		return { subcode: 'svg-byte-limit', data: { limit: parseNum(m[1]!) }, hint: 'Simplify the drawing or raise limits.svgOutputBytes.' };
	}
	if (message.startsWith('Malformed component options') || message.startsWith('Unsupported connection ')) {
		return { subcode: 'malformed-option', data: {} };
	}
	return { subcode: 'other', data: {} };
};

/** Classify a compiler diagnostic or `SchematicSyntaxError` into a stable sub-code and structured payload. */
export function classifyDiagnostic(
	input: DiagnosticInput,
	components?: ReadonlyMap<string, DiagnosticComponentContext>
): ClassifiedSchematicDiagnostic {
	const message = stripLinePrefix(input);
	const matched = matchDiagnostic(message, components);
	const code: SchematicDiagnosticCode = input.code ?? 'syntax';
	return {
		code,
		subcode: matched.subcode,
		message,
		...(input.line === undefined ? {} : { line: input.line }),
		...(input.column === undefined ? {} : { column: input.column }),
		...(input.endColumn === undefined ? {} : { endColumn: input.endColumn }),
		data: matched.data,
		...(matched.hint === undefined ? {} : { hint: matched.hint })
	};
}

const scanComponentKinds = (source: string): Map<string, DiagnosticComponentContext> => {
	const map = new Map<string, DiagnosticComponentContext>();
	const lines = source.split('\n');
	for (let i = 0; i < lines.length; i += 1) {
		const trimmed = lines[i]!.trim();
		if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;
		const decl = scanDeclaration(trimmed, false);
		if (decl === undefined || decl.form === 'connection') continue;
		let options: Record<string, string> | undefined;
		try {
			const tail = splitDeclarationTail(decl.tail.text, i + 1, true);
			const attrs = parseAttributes(tail.options, i + 1);
			if (attrs.size > 0) options = Object.fromEntries(attrs);
		} catch {
			/* Malformed options are already reported by `diagnoseSchematic`. */
		}
		map.set(decl.id.text, options === undefined ? { kind: decl.kind.text } : { kind: decl.kind.text, options });
	}
	return map;
};

const DEFAULT_FENCE: SchematicFence = Object.freeze({ bounds: 'auto', title: 'Schematic' });

/**
 * Diagnose `source` and enrich every diagnostic with a fine-grained sub-code,
 * structured payload, and port/option repair hints. Never throws.
 */
export function diagnoseSchematicStructured(source: unknown, options: unknown = DEFAULT_FENCE): readonly ClassifiedSchematicDiagnostic[] {
	if (typeof source !== 'string') {
		return [classifyDiagnostic({ code: 'syntax', message: 'Schematic source must be a string.' })];
	}
	if (typeof options !== 'object' || options === null) {
		return [classifyDiagnostic({ code: 'syntax', message: 'Parser options must be an object.' })];
	}
	const kinds = scanComponentKinds(source);
	try {
		return diagnoseSchematic(source, options as SchematicFence).map((diag) => classifyDiagnostic(diag, kinds));
	} catch (error) {
		return [classifyDiagnostic(error instanceof SchematicSyntaxError ? error : { code: 'syntax', message: String(error) }, kinds)];
	}
}

/** One detected text collision in a compiled or parsed document. */
export interface LabelOverlap {
	readonly kind: 'label-label' | 'label-component' | 'label-wire';
	readonly subject: {
		readonly owner: string;
		readonly role: 'designator' | 'value' | 'wire';
		readonly line: number;
		readonly rect: SchematicRectangle;
	};
	readonly target: {
		readonly owner: string;
		readonly role: 'designator' | 'value' | 'wire' | 'body';
		readonly line: number;
	};
	readonly suggestedLabelPos?: Exclude<SchematicLabelPosition, 'auto'>;
}

const UML_CONTAINERS = new Set<ComponentKind>([
	'package',
	'component',
	'node',
	'device',
	'system',
	'partition',
	'fragment',
	'interaction',
	'region'
]);

const CANDIDATE_SIDES: readonly Exclude<SchematicLabelPosition, 'auto'>[] = ['top', 'bottom', 'left', 'right'];

const toUnitRect = (r: IRect): SchematicRectangle => ({
	minX: fromMilli(r.minX),
	minY: fromMilli(r.minY),
	maxX: fromMilli(r.maxX),
	maxY: fromMilli(r.maxY)
});

interface LabelBox {
	readonly owner: string;
	readonly component?: SchematicComponent;
	readonly connectionIndex?: number;
	readonly role: 'designator' | 'value' | 'wire';
	readonly line: number;
	readonly rect: IRect;
}

interface WireSegment {
	readonly index: number;
	readonly owner: string;
	readonly line: number;
	readonly a: IPoint;
	readonly b: IPoint;
}

/**
 * Pure-geometry label collision audit using the compiler's exact Arial glyph
 * advances and routed traces. Catches overlapping labels, labels over bodies,
 * and labels crossed by wires without rendering to a browser.
 */
export function checkLabelOverlaps(document: SchematicDocument, fence: SchematicFence = DEFAULT_FENCE): readonly LabelOverlap[] {
	const bounds = fence.bounds ?? 'auto';
	const defaultLabels = fence.labels ?? 'both';
	const byId = indexById(document.components);
	const routes: readonly RoutedConnection[] =
		parsedSchematicGeometry(document, bounds, defaultLabels)?.routes ??
		routeConnections(document.connections, byId, bounds === 'auto' ? undefined : bounds);

	const bodies = document.components.map((component) => ({
		component,
		rect: bodyRect(component, 0)
	}));
	const bodyById = new Map(bodies.map((entry) => [entry.component.id, entry.rect]));

	const labels: LabelBox[] = [];
	for (const c of document.components) {
		const rects = labelRects(c, defaultLabels);
		if (rects.length === 0) continue;
		const layout = componentTextLayout(c, defaultLabels, false, false);
		let idx = 0;
		if (layout.id) labels.push({ owner: c.id, component: c, role: 'designator', line: c.line, rect: rects[idx++]! });
		if (layout.lb) labels.push({ owner: c.id, component: c, role: 'value', line: c.line, rect: rects[idx]! });
	}
	for (let i = 0; i < document.connections.length; i += 1) {
		const cn = document.connections[i]!;
		const rect = connectionLabelRectangle(cn, routes[i]!);
		if (rect === undefined) continue;
		labels.push({
			owner: `${epKey(cn.from)}->${epKey(cn.to)}`,
			connectionIndex: i,
			role: 'wire',
			line: cn.line,
			rect: { minX: toMilli(rect.minX), minY: toMilli(rect.minY), maxX: toMilli(rect.maxX), maxY: toMilli(rect.maxY) }
		});
	}

	const segments: WireSegment[] = [];
	for (let i = 0; i < routes.length; i += 1) {
		const cn = document.connections[i]!;
		const pts = routes[i]!.points;
		const owner = `${epKey(cn.from)}->${epKey(cn.to)}`;
		for (let s = 1; s < pts.length; s += 1) {
			const p0 = pts[s - 1]!;
			const p1 = pts[s]!;
			segments.push({
				index: i,
				owner,
				line: cn.line,
				a: { x: toMilli(p0.x), y: toMilli(p0.y) },
				b: { x: toMilli(p1.x), y: toMilli(p1.y) }
			});
		}
	}

	const isEnclosingContainer = (candidate: SchematicComponent, ownerId: string): boolean => {
		if (!UML_CONTAINERS.has(candidate.kind)) return false;
		const inner = bodyById.get(ownerId);
		return inner !== undefined && contains(bodyById.get(candidate.id)!, inner);
	};

	const suggestSide = (component: SchematicComponent): Exclude<SchematicLabelPosition, 'auto'> | undefined => {
		for (const side of CANDIDATE_SIDES) {
			if (side === component.labelPos) continue;
			const probe = labelRects({ ...component, labelPos: side }, defaultLabels);
			const clear = probe.every((r) => {
				for (const other of labels) if (other.owner !== component.id && overlaps(r, other.rect)) return false;
				for (const b of bodies) {
					if (b.component.id !== component.id && !isEnclosingContainer(b.component, component.id) && overlaps(r, b.rect)) return false;
				}
				for (const seg of segments) if (segmentEntersRect(seg.a, seg.b, r)) return false;
				return true;
			});
			if (clear) return side;
		}
		return undefined;
	};

	const sideCache = new Map<string, Exclude<SchematicLabelPosition, 'auto'> | undefined>();
	const suggestionFor = (component: SchematicComponent | undefined): Exclude<SchematicLabelPosition, 'auto'> | undefined => {
		if (component === undefined) return undefined;
		if (!sideCache.has(component.id)) sideCache.set(component.id, suggestSide(component));
		return sideCache.get(component.id);
	};

	const findings: LabelOverlap[] = [];
	const pushFinding = (
		kind: LabelOverlap['kind'],
		box: LabelBox,
		target: LabelOverlap['target']
	): void => {
		const suggested = suggestionFor(box.component);
		findings.push({
			kind,
			subject: { owner: box.owner, role: box.role, line: box.line, rect: toUnitRect(box.rect) },
			target,
			...(suggested === undefined ? {} : { suggestedLabelPos: suggested })
		});
	};

	for (let i = 0; i < labels.length; i += 1) {
		const a = labels[i]!;
		for (let j = i + 1; j < labels.length; j += 1) {
			const b = labels[j]!;
			if (a.owner !== b.owner && overlaps(a.rect, b.rect)) {
				pushFinding('label-label', a, { owner: b.owner, role: b.role, line: b.line });
			}
		}
		for (const b of bodies) {
			if (b.component.id === a.owner || isEnclosingContainer(b.component, a.owner)) continue;
			if (overlaps(a.rect, b.rect)) {
				pushFinding('label-component', a, { owner: b.component.id, role: 'body', line: b.component.line });
			}
		}
		for (const seg of segments) {
			if (a.connectionIndex === seg.index) continue;
			if (segmentEntersRect(seg.a, seg.b, a.rect)) {
				pushFinding('label-wire', a, { owner: seg.owner, role: 'wire', line: seg.line });
				break;
			}
		}
	}
	return findings;
}

/** Combined machine-readable audit report returned by {@link auditSchematic}. */
export type SchematicAuditResult =
	| {
			readonly ok: false;
			readonly diagnostics: readonly ClassifiedSchematicDiagnostic[];
			readonly labelOverlaps: readonly [];
	  }
	| {
			readonly ok: true;
			readonly diagnostics: readonly [];
			readonly sheet: SchematicSheet;
			readonly netlist: SchematicNetlist;
			readonly rules: readonly SchematicDiagnostic[];
			readonly labelOverlaps: readonly LabelOverlap[];
			readonly routing: SchematicRoutingReport;
			readonly placements: readonly SchematicPlacement[];
	  };

/**
 * Single-call verification oracle returning structured diagnostics, netlist,
 * design-rule findings, label collisions, routing telemetry, and placements.
 */
export function auditSchematic(source: unknown, options: unknown = DEFAULT_FENCE): SchematicAuditResult {
	const diagnostics = diagnoseSchematicStructured(source, options);
	if (diagnostics.length > 0) return { ok: false, diagnostics, labelOverlaps: [] };
	const fence = options as SchematicFence;
	const document = parseSchematic(source as string, fence);
	const bounds = fence.bounds ?? 'auto';
	const defaultLabels = fence.labels ?? 'both';
	const geom = parsedSchematicGeometry(document, bounds, defaultLabels)!;
	const evidence = parsedSchematicEvidence(document);
	const netlist = buildNetlist(document);
	const rules = verifyNetlist(netlist);
	const labelOverlaps = checkLabelOverlaps(document, fence);
	return {
		ok: true,
		diagnostics: [],
		sheet: geom.sheet,
		netlist,
		rules,
		labelOverlaps,
		routing: evidence.routing,
		placements: evidence.placements
	};
}
