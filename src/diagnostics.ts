/**
 * Structured diagnostics, pure-geometry label-overlap auditing, and single-call
 * document auditing for editors, converters, and AI repair loops.
 *
 * Reachable only as `@schemd/core/diagnostics`; intentionally excluded from the
 * root entry so compile-only bundles pay zero bytes.
 *
 * @packageDocumentation
 */
import { contains, epKey, fromMilli, indexById, overlaps, segmentEntersRect, spanOf, toMilli, type IPoint, type IRect } from './geom.js';
import {
	bodyRect,
	componentTextLayout,
	connectionLabelRectangle,
	CONTAINERS,
	labelRects,
	routeConnections,
	validateSchematicGeometry,
	type RoutedConnection,
	type SchematicRectangle,
	type SchematicRoutingReport
} from './layout.js';
import { buildNetlist, verifyNetlist, type SchematicDiagnostic, type SchematicNetlist } from './netlist.js';
import { diagnoseSchematic, parseSchematic } from './parser.js';
import type { SchematicPlacement } from './placement.js';
import { Buckets } from './route.js';
import { parsedSchematicEvidence, parsedSchematicGeometry } from './route-cache.js';
import { describeComponentPorts, SCHEMATIC_COMPONENT_SCHEMAS } from './schema.js';
import { parseAttributes, scanDeclaration, splitDeclarationTail } from './syntax.js';
import {
	COMPONENT_KINDS,
	SchematicSyntaxError,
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
	'self-annotation',
	'missing-current-branch',
	'ambiguous-current-branch',
	'competing-annotation',
	'annotation-limit',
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
const hit = (subcode: SchematicDiagnosticSubcode, data: RuleMatch['data'] = {}, hint?: string): RuleMatch =>
	hint === undefined ? { subcode, data } : { subcode, data, hint };
const TOKENS_HINT = '#amber, #blue, #cyan, #purple, #slate, or #emerald';
const RULES: readonly (readonly [RegExp, (m: RegExpExecArray, c?: ReadonlyMap<string, DiagnosticComponentContext>) => RuleMatch])[] = [
	[/^(\S+) overlaps (\S+) by (\d+) units? (horizontally|vertically); move (\S+) to (x|y) (>=|<=) (-?\d+)/, (m) =>
		hit('overlap', { first: m[1]!, second: m[2]!, amount: +m[3]!, orientation: m[4]!, moveId: m[5]!, axis: m[6]!, operator: m[7]!, target: +m[8]! }, `Move ${m[5]} so ${m[6]} ${m[7]} ${m[8]}.`)],
	[/^(\S+) sits against (\S+): the wire leaving it/, (m) => hit('wire-against-body', { endpoint: m[1]!, obstacle: m[2]! }, `Increase spacing between ${m[1]} and ${m[2]}.`)],
	[/^(\S+) sits against (\S+), which nothing is wired to/, (m) => hit('wire-against-free-pin', { endpoint: m[1]!, freePin: m[2]! }, `Separate ${m[1]} from ${m[2]}, or wire ${m[2]}.`)],
	[/^No orthogonal route from (\S+) to (\S+) clears every component/, (m) => hit('wire-no-route', { from: m[1]!, to: m[2]! }, `Spread components apart between ${m[1]} and ${m[2]} or use bounds="auto".`)],
	[/^(\S+) and (\S+) sit too close to route apart/, (m) => hit('wire-too-close', { first: m[1]!, second: m[2]! }, `Separate ${m[1]} and ${m[2]} or share a net.`)],
	[/^(Line|Bézier) route intersects (\S+);/, (m) => hit('wire-route-intersects', { curve: m[1] === 'Line' ? 'line' : 'bezier', obstacle: m[2]! }, `Switch the wire to [ortho] or move ${m[2]}.`)],
	[/^(\S+) marker intersects (\S+);/, (m) => hit('wire-marker-intersects', { marker: m[1]!, obstacle: m[2]! }, `Use [ortho] or move ${m[2]} away from the terminal.`)],
	[/^Wire crossings are too close/, () => hit('wire-bridge-crowded', {}, 'Spread crossing wires further apart.')],
	[/^Wire crossing complexity exceeds ([\d,]+) intersections/, (m) => hit('wire-crossing-limit', { limit: parseNum(m[1]!) }, 'Reduce crossings or raise limits.wireCrossings.')],
	[/^Orthogonal routing complexity exceeds ([\d,]+) search states/, (m) => hit('wire-complexity-limit', { limit: parseNum(m[1]!) }, 'Simplify routing congestion or increase spacing.')],
	[/^Connection trace exceeds/, () => hit('wire-out-of-bounds', {}, 'Widen bounds or omit bounds to use bounds="auto".')],
	[/^(\S+) (?:is outside|geometry exceeds) the declared (\d+)x(\d+) bounds:/, (m) =>
		hit('component-out-of-bounds', { componentId: m[1]!, width: +m[2]!, height: +m[3]! }, `Move ${m[1]} inside ${m[2]}x${m[3]} bounds or omit bounds to use bounds="auto".`)],
	[/^(\S+) exceeds the declared schematic bounds/, (m) => hit('component-out-of-bounds', { componentId: m[1]! }, `Move ${m[1]} inside bounds or omit bounds to use bounds="auto".`)],
	[/^The drawing spans (\d+)x(\d+), which is more than the ([\d,]+) units/, (m) => hit('sheet-too-large', { width: +m[1]!, height: +m[2]!, maxBound: parseNum(m[3]!) }, 'Bring components closer together.')],
	[/^Unsupported component kind (\S+)\.$/, (m) => hit('unknown-kind', { kind: m[1]!, validKinds: COMPONENT_KINDS }, 'Check valid component kinds in @schemd/core/schema.')],
	[/^Unknown component (\S+)\.$/, (m) => hit('unknown-component', { componentId: m[1]! }, `Declare component ${m[1]} before wiring it.`)],
	[/^Port ([^.\s]+)\.(\S+) is invalid for (\S+)\.$/, (m, c) => {
		const validPorts = safePorts(c?.get(m[1]!) ?? { kind: m[3]! });
		return hit('invalid-port', { componentId: m[1]!, port: m[2]!, kind: m[3]!, ...(validPorts === undefined ? {} : { validPorts }) },
			validPorts === undefined ? `Inspect valid ports for ${m[3]}.` : `Valid ports for ${m[1]} (${m[3]}): ${validPorts.join(', ')}.`);
	}],
	[/^(\S+) cannot connect to itself/, (m) => hit('self-connection', { endpoint: m[1]! }, 'Connect two distinct terminals.')],
	[/^(\S+) cannot annotate itself/, (m) => hit('self-annotation', { endpoint: m[1]! }, 'Annotate two distinct terminals.')],
	[/^Current annotation along (\S+) -> (\S+) requires a direct connection/, (m) => hit('missing-current-branch', { from: m[1]!, to: m[2]! }, `Connect ${m[1]} and ${m[2]}, or annotate a single component's ports.`)],
	[/^Current annotation along (\S+) -> (\S+) is ambiguous: (\d+) connections/, (m) => hit('ambiguous-current-branch', { from: m[1]!, to: m[2]!, count: +m[3]! }, `Remove duplicate connections between ${m[1]} and ${m[2]}.`)],
	[/^Competing (voltage|current) annotation on (\S+) -> (\S+) duplicates line (\d+)/, (m) => hit('competing-annotation', { quantity: m[1]!, from: m[2]!, to: m[3]!, duplicateLine: +m[4]! }, 'Use a different side or pos, or remove the duplicate annotation.')],
	[/^Schematic exceeds the ([\d,]+) annotation limit/, (m) => hit('annotation-limit', { limit: parseNum(m[1]!) }, 'Reduce annotation count or raise limits.maxAnnotations.')],
	[/^Duplicate component ID (\S+)\.$/, (m) => hit('duplicate-id', { componentId: m[1]! }, `Rename the duplicate ${m[1]} declaration to a unique ID.`)],
	[/^Duplicate option (\S+)\.$/, (m) => hit('duplicate-option', { option: m[1]! }, `Remove the repeated ${m[1]} option.`)],
	[/^A declaration color is required\.$/, () => hit('missing-color', {}, `Add a color token such as ${TOKENS_HINT}.`)],
	[/color/, () => hit('invalid-color', {}, `Use a semantic token (${TOKENS_HINT.replace('or ', '')}), hex color, or rgb()/hsl().`)],
	[/^Bus connections require an explicit width option\.$/, () => hit('bus-width-required', {}, 'Add width=<N> inside the connection options bracket.')],
	[/^Connection width (\d+) is incompatible with (\d+)-bit source and (\d+)-bit target/, (m) => hit('bus-width-mismatch', { width: +m[1]!, sourceWidth: +m[2]!, targetWidth: +m[3]! }, 'Match the connection width to both port widths.')],
	[/^Placement cycle: ([^.]+)\./, (m) => hit('placement-cycle', { cycle: m[1]!.split(' -> ') }, 'Anchor one component in the cycle with at (x, y).')],
	[/^(\S+) sits (\d+) placements deep/, (m) => hit('placement-depth-limit', { componentId: m[1]!, depth: +m[2]! }, 'Anchor an intermediate component with at (x, y).')],
	[/^(\S+) is placed relative to (\S+), which the document never declares/, (m) => hit('placement-unknown-ref', { componentId: m[1]!, ref: m[2]! }, `Declare ${m[2]} or use at (x, y).`)],
	[/^(\S+) has no terminal named (\S+)/, (m, c) => {
		const validPorts = safePorts(c?.get(m[1]!));
		return hit('placement-invalid-port', { componentId: m[1]!, port: m[2]!, ...(validPorts === undefined ? {} : { validPorts }) },
			validPorts === undefined ? `Use a valid terminal name on ${m[1]}.` : `Valid ports for ${m[1]}: ${validPorts.join(', ')}.`);
	}],
	[/^(\S+) is placed relative to itself/, (m) => hit('placement-self-ref', { componentId: m[1]! }, 'Reference another component or use at (x, y).')],
	[/^(\S+) states a negative by distance of (-?[\d.]+)/, (m) => hit('placement-negative-gap', { componentId: m[1]!, gap: +m[2]! }, 'Use a non-negative gap with the opposite direction.')],
	[/^(?:Subcircuit |Place subcircuit |expose only belongs)/, () => hit('subcircuit-error')],
	[/^A schematic must declare at least one component\.$/, () => hit('empty-document', {}, 'Add at least one component declaration.')],
	[/^Schematic source must be a string\.$/, () => hit('invalid-source')],
	[/options must be an object\.$/, () => hit('invalid-options')],
	[/^Compiled SVG exceeds the ([\d,]+) byte output limit/, (m) => hit('svg-byte-limit', { limit: parseNum(m[1]!) }, 'Simplify the drawing or raise limits.svgOutputBytes.')],
	[/^(?:Malformed component options|Unsupported connection )/, () => hit('malformed-option')]
];

const matchDiagnostic = (message: string, components?: ReadonlyMap<string, DiagnosticComponentContext>): RuleMatch => {
	for (const [re, build] of RULES) {
		const m = re.exec(message);
		if (m !== null) return build(m, components);
	}
	return hit('other');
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
		if (decl === undefined || decl.form === 'connection' || decl.form === 'annotation') continue;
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
	try {
		const diags = diagnoseSchematic(source, options as SchematicFence);
		if (diags.length === 0) return [];
		const kinds = scanComponentKinds(source);
		return diags.map((diag) => classifyDiagnostic(diag, kinds));
	} catch (error) {
		return [classifyDiagnostic(error instanceof SchematicSyntaxError ? error : { code: 'syntax', message: String(error) })];
	}
}

/** One detected label or directed-reference collision in a compiled or parsed document. */
export interface LabelOverlap {
	readonly kind: 'label-label' | 'label-component' | 'label-wire';
	readonly subject: {
		readonly owner: string;
		/** `annotation` covers the arrow or signs of a directed reference as well as its text. */
		readonly role: 'designator' | 'value' | 'wire' | 'annotation';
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

const CANDIDATE_SIDES: readonly Exclude<SchematicLabelPosition, 'auto'>[] = ['top', 'bottom', 'left', 'right'];

const toUnitRect = (r: IRect): SchematicRectangle => ({
	minX: fromMilli(r.minX),
	minY: fromMilli(r.minY),
	maxX: fromMilli(r.maxX),
	maxY: fromMilli(r.maxY)
});

interface LabelBox {
	readonly id: number;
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
 * and labels crossed by wires without rendering to a browser. Directed voltage
 * and current references are checked the same way, arrow and signs included.
 */
export function checkLabelOverlaps(document: SchematicDocument, fence: SchematicFence = DEFAULT_FENCE): readonly LabelOverlap[] {
	const bounds = fence.bounds ?? 'auto';
	const defaultLabels = fence.labels ?? 'both';
	const byId = indexById(document.components);
	const geometry = parsedSchematicGeometry(document, bounds, defaultLabels);
	const routes: readonly RoutedConnection[] =
		geometry?.routes ??
		routeConnections(document.connections, byId, bounds === 'auto' ? undefined : bounds);

	const bodyIdx = new Buckets<{ readonly component: SchematicComponent; readonly rect: IRect }>();
	const bodyById = new Map<string, IRect>();
	for (const component of document.components) {
		const rect = bodyRect(component, 0);
		bodyIdx.add({ component, rect }, rect);
		bodyById.set(component.id, rect);
	}

	const labelIdx = new Buckets<LabelBox>();
	const labels = labelIdx.items;
	const addLabel = (box: Omit<LabelBox, 'id'>): void => {
		labelIdx.add({ id: labels.length, ...box }, box.rect);
	};
	for (const c of document.components) {
		const rects = labelRects(c, defaultLabels);
		if (rects.length === 0) continue;
		const layout = componentTextLayout(c, defaultLabels, false, false);
		let idx = 0;
		if (layout.id) addLabel({ owner: c.id, component: c, role: 'designator', line: c.line, rect: rects[idx++]! });
		if (layout.lb) addLabel({ owner: c.id, component: c, role: 'value', line: c.line, rect: rects[idx]! });
	}
	for (let i = 0; i < document.connections.length; i += 1) {
		const cn = document.connections[i]!;
		const rect = connectionLabelRectangle(cn, routes[i]!);
		if (rect === undefined) continue;
		addLabel({
			owner: `${epKey(cn.from)}->${epKey(cn.to)}`,
			connectionIndex: i,
			role: 'wire',
			line: cn.line,
			rect: { minX: toMilli(rect.minX), minY: toMilli(rect.minY), maxX: toMilli(rect.maxX), maxY: toMilli(rect.maxY) }
		});
	}

	const segIdx = new Buckets<WireSegment>();
	for (let i = 0; i < routes.length; i += 1) {
		const cn = document.connections[i]!;
		const pts = routes[i]!.points;
		const owner = `${epKey(cn.from)}->${epKey(cn.to)}`;
		for (let s = 1; s < pts.length; s += 1) {
			const p0 = pts[s - 1]!;
			const p1 = pts[s]!;
			const a = { x: toMilli(p0.x), y: toMilli(p0.y) };
			const b = { x: toMilli(p1.x), y: toMilli(p1.y) };
			segIdx.add({ index: i, owner, line: cn.line, a, b }, spanOf(a, b));
		}
	}

	const isEnclosingContainer = (candidate: SchematicComponent, ownerId: string): boolean => {
		if (!CONTAINERS.has(candidate.kind)) return false;
		const inner = bodyById.get(ownerId);
		return inner !== undefined && contains(bodyById.get(candidate.id)!, inner);
	};

	const raw: { readonly kind: LabelOverlap['kind']; readonly box: LabelBox; readonly target: LabelOverlap['target'] }[] = [];
	for (let i = 0; i < labels.length; i += 1) {
		const a = labels[i]!;
		for (const b of labelIdx.query(a.rect, true)) {
			if (b.id > i && a.owner !== b.owner && overlaps(a.rect, b.rect)) {
				raw.push({ kind: 'label-label', box: a, target: { owner: b.owner, role: b.role, line: b.line } });
			}
		}
		for (const b of bodyIdx.query(a.rect, true)) {
			if (b.component.id === a.owner || isEnclosingContainer(b.component, a.owner)) continue;
			if (overlaps(a.rect, b.rect)) {
				raw.push({ kind: 'label-component', box: a, target: { owner: b.component.id, role: 'body', line: b.component.line } });
			}
		}
		for (const seg of segIdx.query(a.rect, true)) {
			if (a.connectionIndex === seg.index) continue;
			if (segmentEntersRect(seg.a, seg.b, a.rect)) {
				raw.push({ kind: 'label-wire', box: a, target: { owner: seg.owner, role: 'wire', line: seg.line } });
				break;
			}
		}
	}

	const marks = document.annotations && (geometry ?? validateSchematicGeometry(document, fence, routes)).marks!;
	const references: LabelOverlap[] = [];
	document.annotations?.forEach((a, i) => {
		const { boxes, rect } = marks![i]!;
		const seen = new Set<string>();
		const report = (kind: LabelOverlap['kind'], target: LabelOverlap['target']): void => {
			const key = `${target.role} ${target.owner}`;
			if (seen.has(key)) return;
			seen.add(key);
			references.push({ kind, subject: { owner: `${epKey(a.from)}->${epKey(a.to)}`, role: 'annotation', line: a.line, rect: toUnitRect(rect) }, target });
		};
		for (const box of boxes) {
			for (const b of labelIdx.query(box, true)) {
				if (overlaps(box, b.rect)) report('label-label', { owner: b.owner, role: b.role, line: b.line });
			}
			for (const b of bodyIdx.query(box, true)) {
				if (!CONTAINERS.has(b.component.kind) && overlaps(box, b.rect)) report('label-component', { owner: b.component.id, role: 'body', line: b.component.line });
			}
			for (const seg of segIdx.query(box, true)) {
				if (segmentEntersRect(seg.a, seg.b, box)) report('label-wire', { owner: seg.owner, role: 'wire', line: seg.line });
			}
		}
	});

	const suggestSide = (component: SchematicComponent): Exclude<SchematicLabelPosition, 'auto'> | undefined => {
		for (const side of CANDIDATE_SIDES) {
			if (side === component.labelPos) continue;
			const probe = labelRects({ ...component, labelPos: side }, defaultLabels);
			const clear = probe.every((r) => {
				for (const other of labelIdx.query(r)) if (other.owner !== component.id && overlaps(r, other.rect)) return false;
				for (const b of bodyIdx.query(r)) {
					if (b.component.id !== component.id && !isEnclosingContainer(b.component, component.id) && overlaps(r, b.rect)) return false;
				}
				for (const seg of segIdx.query(r)) if (segmentEntersRect(seg.a, seg.b, r)) return false;
				return true;
			});
			if (clear) return side;
		}
		return undefined;
	};

	const sideCache = new Map<string, Exclude<SchematicLabelPosition, 'auto'> | undefined>();
	const texts = raw.map(({ kind, box, target }): LabelOverlap => {
		let suggested: Exclude<SchematicLabelPosition, 'auto'> | undefined;
		if (box.component !== undefined) {
			if (!sideCache.has(box.component.id)) sideCache.set(box.component.id, suggestSide(box.component));
			suggested = sideCache.get(box.component.id);
		}
		return {
			kind,
			subject: { owner: box.owner, role: box.role, line: box.line, rect: toUnitRect(box.rect) },
			target,
			...(suggested === undefined ? {} : { suggestedLabelPos: suggested })
		};
	});
	return [...texts, ...references];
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
	let document: SchematicDocument;
	try {
		document = parseSchematic(source as string, options as SchematicFence);
	} catch {
		return { ok: false, diagnostics: diagnoseSchematicStructured(source, options), labelOverlaps: [] };
	}
	const fence = options as SchematicFence;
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
