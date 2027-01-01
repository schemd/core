import { epKey, fromMilli, parseMilli, unions } from './geom.js';
import {
	fail,
	fmtCount,
	normalizeSchematicBounds,
	normalizeSchematicFence,
	normalizeSchematicLabels,
	normalizeSchematicStandard,
	normalizeSchematicTitle,
	type SchematicResolvedLimits
} from './limits.js';
import { isUmlKind, validateSchematicGeometry } from './layout.js';
import { draftPlacements } from './draft.js';
import { fitComponents } from './fit.js';
import { resolvePlacements, type PendingPlacement } from './placement.js';
import { cacheParsedSchematic, isParsedSchematic } from './route-cache.js';
import { canonicalName, KINDS } from './symbols/index.js';
import { enumOption, only } from './symbols/common.js';
import {
	COMP_FAST,
	optionTokens,
	parseAttributes,
	parseConnectionOptions,
	parseSchematicColor as parseColor,
	scanDeclaration,
	splitDeclarationTail,
	type AnnotationSyntax,
	type ConnectionSyntax,
	type DeclarationSyntax,
	type Token
} from './syntax.js';
import {
	ANNOTATION_DEFAULTS,
	ANNOTATION_POSITIONS,
	ANNOTATION_SIDES,
	ANNOTATION_STYLES,
	CLASSICAL_GATE_KINDS,
	SCHEMATIC_LABEL_MODES,
	SCHEMATIC_LABEL_POSITIONS,
	SCHEMATIC_MIRRORS,
	SCHEMATIC_ORIENTATIONS,
	SchematicSyntaxError,
	type AnnotationQuantity,
	type SchematicAnnotation,
	type SchematicBounds,
	type SchematicColor,
	type SchematicComponent,
	type SchematicConnection,
	type SchematicDiagnosticCode,
	type SchematicDocument,
	type SchematicEndpoint,
	type SchematicFence,
	type SchematicLabelMode,
	type SchematicOrientation,
	type SchematicPlacementRelation,
	type SchematicSourceDiagnostic,
	type SchematicStandard
} from './types.js';

export const parseSchematicColor: (input: string, line?: number) => SchematicColor = parseColor;

const FENCE_LEAD = /^(?:schemd|schematic)(?:\s|$)/i;
const FENCE_ATTR = /^(bounds|title|labels|standard)="([^"]*)"(?:\s+|$)/i;
const FENCE_BOUNDS = /^(?:(\d+)x(\d+)|auto)$/i;
const FENCE_USAGE =
	'A schemd fence is: schemd bounds="WIDTHxHEIGHT" title="Optional title" labels="both|value|id|none" standard="ieee|iec". Leave bounds out, or write bounds="auto", to have the sheet measured from the drawing.';
const COMP_CACHE = new Map<string, SchematicComponent>();
const coord = (t: string, d = 0): number => (d === 0 && !t.includes('.') ? +t || 0 : fromMilli(parseMilli(t) + d));

function freezeDocument(document: SchematicDocument, hasNested: boolean): SchematicDocument {
	const F = Object.freeze;
	for (const c of document.components) {
		if (c.color.kind !== 'token') F(c.color);
		if (hasNested) {
			if (c.kind === 'ic') {
				for (const side of Object.values(c.pins)) F(side);
				F(c.pins);
			}
			if ('attributes' in c) {
				F(c.attributes);
				F(c.operations);
			}
			if (c.kind === 'state') F(c.details);
			if ('rails' in c && c.rails) F(c.rails);
			if ('rows' in c && c.rows) {
				F(c.rows.left);
				F(c.rows.right);
				F(c.rows);
			}
		}
		F(c);
	}
	for (const list of document.annotations === undefined ? [document.connections] : [document.connections, document.annotations]) {
		for (const x of list) {
			F(x.from);
			F(x.to);
			if (x.color.kind !== 'token') F(x.color);
			F(x);
		}
		F(list);
	}
	F(document.components);
	return F(document);
}

export function assertParsedSchematicDocument(document: SchematicDocument): void {
	if (!isParsedSchematic(document)) {
		throw new TypeError('This operation requires an immutable document returned by parseSchematic.');
	}
}

interface NormalizedFence extends SchematicFence {
	readonly bounds: SchematicBounds | 'auto';
	readonly labels: SchematicLabelMode;
	readonly standard: SchematicStandard;
	readonly limits: SchematicResolvedLimits;
}

const normalizeFence = (value: unknown): NormalizedFence => normalizeSchematicFence(value, 'Schematic', 'Parser');

export function parseSchematicFence(info: string | undefined, defaultTitle = 'Engineering schematic'): SchematicFence | undefined {
	if (info === undefined) return undefined;
	const trimmed = info.trim();
	if (!FENCE_LEAD.test(trimmed)) return undefined;
	let rest = trimmed.replace(/^(?:schemd|schematic)/i, '').trim();
	const attrs = new Map<string, string>();
	while (rest.length > 0) {
		const m = FENCE_ATTR.exec(rest);
		if (m === null) fail(FENCE_USAGE);
		const key = m[1]!.toLowerCase();
		if (attrs.has(key)) fail(`Fence attribute ${key} is set twice.`);
		attrs.set(key, m[2]!);
		rest = rest.slice(m[0].length);
	}
	const rawBounds = attrs.get('bounds');
	let bounds: SchematicBounds | 'auto' = 'auto';
	if (rawBounds !== undefined) {
		const bm = FENCE_BOUNDS.exec(rawBounds);
		if (bm === null) fail(FENCE_USAGE);
		if (bm[1] !== undefined) bounds = normalizeSchematicBounds(+bm[1], +bm[2]!, 'Schematic');
	}
	const fence: SchematicFence = {
		bounds,
		title: normalizeSchematicTitle(attrs.get('title') ?? defaultTitle, 'Schematic')
	};
	const rawLabels = attrs.get('labels');
	if (rawLabels !== undefined) fence.labels = normalizeSchematicLabels(rawLabels, 'Schematic');
	const rawStd = attrs.get('standard');
	if (rawStd !== undefined) fence.standard = normalizeSchematicStandard(rawStd, 'Schematic');
	return fence;
}

interface SourceLine {
	readonly text: string;
	readonly line: number;
	readonly indent: number;
	readonly shifted?: boolean;
}

const HEADER = /^subcircuit\s+([A-Za-z][A-Za-z0-9_-]*)(?:\s*\[(.*)\])?\s*\{$/;
const INSTANCE = /^([A-Za-z][A-Za-z0-9_-]*):([A-Za-z][A-Za-z0-9_-]*)\s+at\s+\((-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\)\s*(?:\[(.*)\])?$/;
const EXPOSE = /^expose\s+([A-Za-z][A-Za-z0-9_+-]*)\s*=\s*([A-Za-z][A-Za-z0-9_-]*)\.([A-Za-z][A-Za-z0-9_+-]*)$/;
const PARAMETER = /^([A-Za-z][A-Za-z0-9_-]*)(?:=(?:"([^"]*)"|([^\s"]+)))?$/;
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9_-]*)\}\}/g;

interface Definition {
	readonly line: number;
	readonly parameters: ReadonlyMap<string, string | undefined>;
	readonly body: readonly SourceLine[];
	used: boolean;
}

interface Elaborated {
	readonly syntax: DeclarationSyntax | undefined;
	readonly source: SourceLine;
	readonly prefix: string;
	readonly dx: number;
	readonly dy: number;
}

function parameters(raw: string | undefined, line: number, requireValues: boolean): Map<string, string | undefined> {
	const result = new Map<string, string | undefined>();
	if (raw === undefined || raw.trim() === '') return result;
	if ((raw.match(/"/g)?.length ?? 0) % 2 !== 0) fail('Subcircuit parameters have an unclosed quote.', line);
	for (const token of optionTokens(raw.trim(), line)) {
		const m = PARAMETER.exec(token);
		if (m === null) fail(`Subcircuit parameters are written name="value"; ${token} is not one.`, line);
		const name = m[1]!;
		if (result.has(name)) fail(`Subcircuit parameter ${name} is set twice.`, line);
		const val = m[2] ?? m[3];
		if (requireValues && val === undefined) fail(`Parameter ${name} needs a value: ${name}="...".`, line);
		result.set(name, val);
	}
	return result;
}

function elaborate(
	lines: readonly SourceLine[],
	budget: number
): { declarations: Elaborated[]; instances: Map<string, string>; exposures: Map<string, { id: string; port: string }> } {
	const definitions = new Map<string, Definition>();
	const top: SourceLine[] = [];
	let open: { name: string; line: number; parameters: Map<string, string | undefined>; body: SourceLine[] } | undefined;
	for (const source of lines) {
		const h = HEADER.exec(source.text);
		if (h !== null) {
			const name = h[1]!;
			if (open !== undefined) {
				fail(`Subcircuit ${name} is declared inside subcircuit ${open.name}; close ${open.name} with } first. Definitions do not nest, though instances may.`, source.line);
			}
			if (Object.hasOwn(KINDS, name)) fail(`Subcircuit ${name} would shadow the built-in ${name} component; choose another name.`, source.line);
			const existing = definitions.get(name);
			if (existing !== undefined) fail(`Subcircuit ${name} is already declared on line ${existing.line}.`, source.line);
			open = { name, line: source.line, parameters: parameters(h[2], source.line, false), body: [] };
		} else if (open === undefined) top.push(source);
		else if (source.text === '}') {
			definitions.set(open.name, { line: open.line, parameters: open.parameters, body: open.body, used: false });
			open = undefined;
		} else open.body.push(source);
	}
	if (open !== undefined) fail(`Subcircuit ${open.name} is never closed; end it with a line holding only }.`, open.line);

	const instances = new Map<string, string>();
	const exposures = new Map<string, { id: string; port: string }>();
	const declarations: Elaborated[] = [];
	let characters = 0;
	const expand = (body: readonly SourceLine[], prefix: string, dx: number, dy: number, values: ReadonlyMap<string, string>, stack: readonly string[]): void => {
		for (const source of body) {
			const text =
				prefix === ''
					? source.text
					: source.text.replace(PLACEHOLDER, (_, key: string) => {
							const v = values.get(key);
							if (v === undefined) fail(`{{${key}}} is not a parameter of subcircuit ${stack.at(-1)}; declare it in the header as ${key}="default".`, source.line);
							return v;
						});
			if (text === '' || text.startsWith('//')) continue;
			const colon = text.indexOf(':');
			const kind = colon > 0 ? text.slice(0, colon) : undefined;
			const def = kind === undefined ? undefined : definitions.get(kind);
			if (def !== undefined) {
				const inst = INSTANCE.exec(text);
				if (inst === null) {
					fail(`Place subcircuit ${kind} as ${kind}:ID at (x, y), optionally followed by [name="value"]; an instance has no label or colour of its own.`, source.line);
				}
				const id = prefix + inst[2]!;
				if (stack.includes(kind!)) {
					fail(`Subcircuit ${kind} contains itself through ${[...stack.slice(stack.indexOf(kind!)), kind].join(' -> ')}; a subcircuit cannot contain itself.`, source.line);
				}
				if (instances.has(id)) fail(`Duplicate component ID ${id}.`, source.line);
				const supplied = parameters(inst[5], source.line, true);
				const bound = new Map<string, string>();
				for (const [param, fb] of def.parameters) {
					const v = supplied.get(param) ?? fb;
					if (v === undefined) fail(`${id} must set ${param}: subcircuit ${kind} declares it without a default.`, source.line);
					bound.set(param, v);
				}
				for (const param of supplied.keys()) {
					if (!def.parameters.has(param)) {
						fail(
							`Subcircuit ${kind} has no parameter ${param}; it declares ${def.parameters.size === 0 ? 'none' : [...def.parameters.keys()].join(', ')}.`,
							source.line
						);
					}
				}
				instances.set(id, kind!);
				def.used = true;
				expand(def.body, `${id}_`, dx + parseMilli(inst[3]!), dy + parseMilli(inst[4]!), bound, [...stack, kind!]);
				continue;
			}
			const exp = EXPOSE.exec(text);
			if (exp !== null) {
				if (prefix === '') fail('expose only belongs inside a subcircuit definition.', source.line);
				const key = `${prefix.slice(0, -1)}.${exp[1]}`;
				if (exposures.has(key)) fail(`Subcircuit ${stack.at(-1)} exposes ${exp[1]} twice.`, source.line);
				exposures.set(key, { id: prefix + exp[2]!, port: exp[3]! });
				continue;
			}
			characters += text.length + prefix.length;
			if (characters > budget) {
				fail(
					`Expanding subcircuits produces more than the ${fmtCount(budget)} character source limit; place fewer instances, or raise limits.sourceCharacters.`,
					source.line,
					undefined,
					'limit'
				);
			}
			declarations.push({ syntax: scanDeclaration(text), source: text === source.text ? source : { ...source, text, shifted: true }, prefix, dx, dy });
		}
	};
	expand(top, '', 0, 0, new Map(), []);
	for (const [name, def] of definitions) {
		if (!def.used) fail(`Subcircuit ${name} is declared but never placed; add ${name}:ID at (x, y), or remove it.`, def.line);
	}
	return { declarations, instances, exposures };
}

class Reporter {
	readonly diagnostics: SchematicSourceDiagnostic[] = [];
	constructor(readonly strict: boolean) {}

	report(error: unknown, code?: SchematicDiagnosticCode, fallback?: { column: number; endColumn: number }): void {
		/* v8 ignore next -- every compiler failure is a SchematicSyntaxError; anything else is a defect. */
		if (!(error instanceof SchematicSyntaxError)) throw error;
		const finalCode = error.code !== 'syntax' ? error.code : (code ?? 'syntax');
		const finalSpan = error.column !== undefined ? { column: error.column, endColumn: error.endColumn! } : error.line === undefined ? undefined : fallback;
		const message = error.line === undefined ? error.message : error.message.slice(`Line ${error.line}: `.length);
		if (this.strict) {
			throw finalCode === error.code && finalSpan?.column === error.column ? error : new SchematicSyntaxError(message, error.line, finalSpan, finalCode);
		}
		this.diagnostics.push({
			code: finalCode,
			message,
			...(error.line === undefined ? {} : { line: error.line }),
			...(finalSpan === undefined ? {} : finalSpan),
			severity: 'error'
		});
	}

	err(msg: string, line?: number, sp?: Span, code?: SchematicDiagnosticCode): void {
		this.report(new SchematicSyntaxError(msg, line, sp, code));
	}

	get failed(): boolean {
		return this.diagnostics.length > 0;
	}
}

type Span = { column: number; endColumn: number } | undefined;

const srcLine = (line: SourceLine | undefined, text: string, num: number, raw: string): SourceLine =>
	line ?? { text, line: num, indent: raw.indexOf(text) };

function span(source: SourceLine, item: Token | undefined, pick?: (s: DeclarationSyntax) => Token): Span {
	if (source.shifted === true) return undefined;
	let t = item;
	if ((t === undefined || t.end === 0) && pick !== undefined) {
		const exact = scanDeclaration(source.text);
		/* v8 ignore next */
		if (exact === undefined) return undefined;
		t = pick(exact);
	}
	return t === undefined
		? { column: source.indent + 1, endColumn: source.indent + source.text.length + 1 }
		: { column: source.indent + t.start + 1, endColumn: source.indent + t.end + 1 };
}

function terminal(id: string, port: string, line: number, expanded: ReturnType<typeof elaborate> | undefined): SchematicEndpoint {
	while (expanded?.instances.has(id)) {
		const { exposures, instances } = expanded;
		const target = exposures.get(`${id}.${port}`);
		if (target === undefined) {
			const offered = [...exposures.keys()].filter((k) => k.startsWith(`${id}.`)).map((k) => k.slice(id.length + 1));
			fail(
				`${id} is a ${instances.get(id)} subcircuit, which exposes ${offered.length === 0 ? 'no terminals' : offered.join(', ')}; it has no terminal ${port}.`,
				line,
				undefined,
				'reference'
			);
		}
		id = target.id;
		port = target.port;
	}
	return { componentId: id, port };
}

function endpointWidth(ep: SchematicEndpoint, components: ReadonlyMap<string, SchematicComponent>): number {
	const c = components.get(ep.componentId)!;
	if (c.kind === 'port') return c.width ?? 1;
	if (c.kind === 'classical-register') return c.width;
	if (c.kind === 'register' && (ep.port === 'in' || ep.port === 'out')) return c.width;
	if (c.kind === 'bus' && ep.port === 'bus') return c.width;
	return 1;
}

function assignNets(connections: SchematicConnection[], reporter: Reporter): void {
	const uf = unions(connections.length);
	const terminals = new Map<string, number>();
	const names = new Map<string, number>();
	for (let i = 0; i < connections.length; i += 1) {
		const c = connections[i]!;
		if (c.relation !== 'signal') {
			if (c.net !== undefined) reporter.err('Only signal connections may declare a net.', c.line, undefined, 'topology');
			continue;
		}
		uf.tie(terminals, epKey(c.from), i);
		uf.tie(terminals, epKey(c.to), i);
		if (c.net !== undefined) uf.tie(names, c.net, i);
	}
	// Union roots are the earliest signal segments in source order. Their
	// width and domain already define the net, even if its name comes later.
	const ids: (string | undefined)[] = [];
	for (let i = 0; i < connections.length; i += 1) {
		const c = connections[i]!;
		if (c.relation !== 'signal') continue;
		const root = uf.find(i);
		if (c.net !== undefined) {
			const ex = ids[root];
			if (ex !== undefined && ex !== c.net) {
				reporter.err(`Terminal joins conflicting nets ${ex} and ${c.net}.`, c.line, undefined, 'topology');
				continue;
			}
			ids[root] = c.net;
		}
		if (root === i) continue;
		const first = connections[root]!;
		const signalKind = first.signalKind ?? 'electrical';
		const width = first.width ?? 1;
		if (signalKind !== (c.signalKind ?? 'electrical') || width !== (c.width ?? 1)) {
			reporter.err(`Net segments must share one signal kind and width; expected ${signalKind} width ${width}.`, c.line, undefined, 'topology');
		}
	}
	let generated = 0;
	for (let i = 0; i < connections.length; i += 1) {
		const c = connections[i]!;
		if (c.relation !== 'signal') continue;
		const root = uf.find(i);
		c.netId = (ids[root] ??= `$${++generated}`);
	}
}

function resolveTrunks(connections: readonly SchematicConnection[], reporter: Reporter): void {
	const wired = new Set<string>();
	for (const c of connections) {
		const from = epKey(c.from);
		const to = epKey(c.to);
		if (c.trunk !== undefined) {
			const fail = (msg: string) => reporter.err(msg, c.line, undefined, 'topology');
			if (c.relation !== 'signal' || c.curve !== 'ortho') {
				fail(`${from} -> ${to} is marked trunk, which only applies to orthogonal signal wires; add ortho, or drop trunk.`);
			} else {
				const fW = wired.has(from);
				if (fW === wired.has(to)) {
					fail(
						fW
							? `${from} -> ${to} is marked trunk, but both terminals are already wired above it, so there is nothing new to branch out to; drop trunk.`
							: `${from} -> ${to} is marked trunk, but neither terminal is wired above it, so there is no copper to branch from; declare a connection that reaches ${from} or ${to} first, or drop trunk.`
					);
				} else {
					c.trunk = fW ? 'from' : 'to';
					if ((fW ? c.markerStart : c.markerEnd) !== 'none') {
						const joined = fW ? from : to;
						fail(`${from} -> ${to} branches off the trunk at ${joined}'s end, so its ${fW ? 'marker-start' : 'marker-end'} has no terminal to sit on; move the marker to the connection that reaches ${joined}.`);
					}
				}
			}
		}
		if (c.relation === 'signal') {
			wired.add(from);
			wired.add(to);
		}
	}
}

function checkBounds(c: SchematicComponent, fence: NormalizedFence, reporter: Reporter): void {
	if (fence.bounds === 'auto') return undefined;
	const { width: w, height: h } = fence.bounds;
	const bx = c.x < 0 || c.x > w;
	const by = c.y < 0 || c.y > h;
	if (!bx && !by) return;
	const off = [bx && `x is ${c.x}, and must be between 0 and ${w}`, by && `y is ${c.y}, and must be between 0 and ${h}`].filter(Boolean);
	reporter.err(`${c.id} is outside the declared ${w}x${h} bounds: ${off.join('; ')}.`, c.line, undefined, 'geometry');
}

function analyze(source: string, fence: SchematicFence, reporter: Reporter): SchematicDocument | undefined {
	if (typeof source !== 'string') fail('Schematic source must be a string.');
	const normalized = normalizeFence(fence);
	const limits = normalized.limits;
	if (source.length > limits.sourceCharacters) {
		fail(`Schematic source exceeds the ${fmtCount(limits.sourceCharacters)} character limit.`, undefined, undefined, 'limit');
	}
	const rawText = source.includes('\r') ? source.replace(/\r\n?/g, '\n') : source;
	let expanded: ReturnType<typeof elaborate> | undefined;
	if (rawText.includes('subcircuit')) {
		const rawLines = rawText.split('\n');
		if (rawLines.some((raw) => HEADER.test(raw.trim()))) {
			const lines = rawLines.map((raw, i) => ({ text: raw.trim(), line: i + 1, indent: raw.length - raw.trimStart().length }));
			try {
				expanded = elaborate(lines, limits.sourceCharacters);
			} catch (error) {
				reporter.report(error);
				return undefined;
			}
		}
	}

	const components: SchematicComponent[] = [];
	const connections: SchematicConnection[] = [];
	const annotations: SchematicAnnotation[] = [];
	const connMeta: { line: SourceLine; syn: ConnectionSyntax }[] = [];
	const annoMeta: { line: SourceLine; syn: AnnotationSyntax }[] = [];
	const byId = new Map<string, SchematicComponent>();
	const poisoned = new Set<string>();
	const pending: PendingPlacement[] = [];
	const drafted = new Set<SchematicComponent>();
	const declarations = expanded?.declarations;
	let hasTrunk = false;
	let hasNested = false;

	const rawLen = rawText.length;
	let pos = 0;
	let rawIdx = 0;
	let declIdx = 0;
	const strict = reporter.strict;
	let lastKind = '';
	let lastTail = '';
	let lastHit: SchematicComponent | undefined;
	for (;;) {
		let syntax: DeclarationSyntax | undefined;
		let line: SourceLine | undefined;
		let lineNum: number;
		let rawLine = '';
		let textLine = '';
		let prefix = '';
		let dx = 0;
		let dy = 0;
		let component: SchematicComponent | undefined;
		let id = '';
		if (declarations !== undefined) {
			if (declIdx >= declarations.length) break;
			({ syntax, source: line, prefix, dx, dy } = declarations[declIdx++]!);
			lineNum = line.line;
		} else {
			if (pos > rawLen) break;
			const nl = rawText.indexOf('\n', pos);
			rawLine = nl < 0 ? rawText.slice(pos) : rawText.slice(pos, nl);
			pos = nl < 0 ? rawLen + 1 : nl + 1;
			lineNum = ++rawIdx;
			textLine = rawLine.trim();
			if (textLine === '' || textLine.startsWith('//')) continue;
			if (strict && components.length < limits.components) {
				const m = COMP_FAST.exec(textLine);
				if (m !== null) {
					const mk = m[1]!;
					const mt = m[6]!;
					const hit = mk === lastKind && mt === lastTail ? lastHit : COMP_CACHE.get(`${mk}\0${normalized.standard}\0${mt}`);
					if (hit !== undefined) {
						id = m[2]!;
						component = { ...hit, id, label: m[3] ?? '', x: coord(m[4]!), y: coord(m[5]!), line: lineNum } as SchematicComponent;
						lastKind = mk;
						lastTail = mt;
						lastHit = hit;
					}
				}
			}
			if (component === undefined) syntax = scanDeclaration(textLine, !strict);
		}
		if (syntax !== undefined) {
			if (syntax.form === 'connection') {
				if (connections.length >= limits.connections) {
					reporter.err(`Schematic exceeds the ${fmtCount(limits.connections)} connection limit.`, lineNum, undefined, 'limit');
					break;
				}
				try {
					const tail = splitDeclarationTail(syntax.tail.text, lineNum);
					const options = parseConnectionOptions(tail.options, lineNum);
					const color = parseColor(tail.color, lineNum);
					const connection: SchematicConnection = {
						from: terminal(prefix + syntax.fromId.text, syntax.fromPort.text, lineNum, expanded),
						to: terminal(prefix + syntax.toId.text, syntax.toPort.text, lineNum, expanded),
						color,
						curve: options.curve,
						markerStart: options.markerStart,
						markerEnd: options.markerEnd,
						relation: options.relation,
						dashed: options.dashed,
						line: lineNum
					};
					if (options.label !== undefined) connection.label = options.label;
					if (options.signalKind !== undefined) connection.signalKind = options.signalKind;
					if (options.net !== undefined) connection.net = options.net;
					if (options.width !== undefined) connection.width = options.width;
					if (options.trunk) {
						connection.trunk = 'from';
						hasTrunk = true;
					}
					connections.push(connection);
					connMeta.push({ line: srcLine(line, textLine, lineNum, rawLine), syn: syntax });
				} catch (error) {
					reporter.report(error, undefined, span(srcLine(line, textLine, lineNum, rawLine), syntax.tail, (s) => s.tail));
				}
				continue;
			}
			if (syntax.form === 'annotation') {
				if (annotations.length >= limits.maxAnnotations) {
					reporter.err(`Schematic exceeds the ${fmtCount(limits.maxAnnotations)} annotation limit.`, lineNum, undefined, 'limit');
					break;
				}
				const quantity = syntax.quantity.text as AnnotationQuantity;
				const expectedPrep = quantity === 'voltage' ? 'across' : 'along';
				if (syntax.prep.text !== expectedPrep) {
					reporter.err(`${quantity} annotations use ${expectedPrep}, not ${syntax.prep.text}.`, lineNum, span(srcLine(line, textLine, lineNum, rawLine), syntax.prep, (s) => (s as AnnotationSyntax).prep), 'syntax');
					continue;
				}
				try {
					const label = syntax.label?.text ?? '';
					if (syntax.label && (!label || label.length > 256)) {
						fail('Annotation labels require 1 through 256 characters.', lineNum, span(srcLine(line, textLine, lineNum, rawLine), syntax.label, (s) => (s as AnnotationSyntax).label!), 'option');
					}
					const tail = splitDeclarationTail(syntax.tail.text, lineNum, true);
					const color = parseColor(tail.color === '' ? 'slate' : tail.color, lineNum);
					const attrs = parseAttributes(tail.options, lineNum);
					only(attrs, quantity === 'voltage' ? 'side style' : 'side pos', lineNum);
					const side = enumOption(attrs, ANNOTATION_SIDES, lineNum, 'side');
					annotations.push({
						label,
						from: terminal(prefix + syntax.fromId.text, syntax.fromPort.text, lineNum, expanded),
						to: terminal(prefix + syntax.toId.text, syntax.toPort.text, lineNum, expanded),
						color,
						side,
						...(quantity === 'voltage'
							? { quantity, style: enumOption(attrs, ANNOTATION_STYLES, lineNum, 'style') }
							: { quantity, pos: enumOption(attrs, ANNOTATION_POSITIONS, lineNum, 'pos', ANNOTATION_DEFAULTS.pos) }),
						line: lineNum
					});
					annoMeta.push({ line: srcLine(line, textLine, lineNum, rawLine), syn: syntax });
				} catch (error) {
					reporter.report(error, 'option', span(srcLine(line, textLine, lineNum, rawLine), syntax.tail, (s) => s.tail));
				}
				continue;
			}
			if (components.length >= limits.components) {
				reporter.err(`Schematic exceeds the ${fmtCount(limits.components)} component limit.`, lineNum, undefined, 'limit');
				break;
			}
			id = prefix + syntax.id.text;
			if (expanded?.instances.has(id)) {
				reporter.err(`${id} names both a component and a subcircuit instance; rename one of them.`, lineNum, span(srcLine(line, textLine, lineNum, rawLine), syntax.id));
				continue;
			}
		} else if (component === undefined) {
			reporter.err('Unrecognized schematic declaration.', lineNum, span(srcLine(line, textLine, lineNum, rawLine), undefined));
			continue;
		}
		if (syntax !== undefined) try {
			const rawKind = syntax.kind.text;
			const kind = KINDS[rawKind] !== undefined ? rawKind : rawKind.toLowerCase();
			const def = KINDS[kind];
			if (def === undefined) {
				fail(`Unsupported component kind ${rawKind}.`, lineNum, span(srcLine(line, textLine, lineNum, rawLine), syntax.kind, (s) => (s as Exclude<DeclarationSyntax, { form: 'connection' | 'annotation' }>).kind), 'reference');
			}
			const x = syntax.form === 'absolute' ? coord(syntax.x.text, dx) : 0;
			const y = syntax.form === 'absolute' ? coord(syntax.y.text, dy) : 0;
			const label = syntax.label?.text ?? '';
			const tailRaw = syntax.tail.text;
			const useIec = normalized.standard === 'iec' && (kind === 'resistor' || kind === 'inductor' || (CLASSICAL_GATE_KINDS as readonly string[]).includes(kind));
			const uml = isUmlKind(kind);
			const ck = kind !== 'ic' && !uml ? `${kind}\0${normalized.standard}\0${tailRaw}` : '';
			const hit = ck !== '' ? COMP_CACHE.get(ck) : undefined;
			if (hit !== undefined) {
				component = { ...hit, id, label, x, y, line: lineNum } as SchematicComponent;
			} else {
				const tail = splitDeclarationTail(tailRaw, lineNum, kind === 'ic');
				const color = parseColor(tail.color === '' ? 'slate' : tail.color, lineNum);
				const attrs = parseAttributes(tail.options, lineNum);
				const pop = <const T extends readonly string[]>(k: string, vals: T): T[number] | undefined => {
					if (!attrs.has(k)) return undefined;
					const value = enumOption(attrs, vals, lineNum, k);
					attrs.delete(k);
					return value;
				};
				const labels = !uml ? pop('labels', SCHEMATIC_LABEL_MODES) : undefined;
				const labelPos = !uml ? pop('label-pos', SCHEMATIC_LABEL_POSITIONS) : undefined;
				const orient = !uml && kind !== 'junction' && kind !== 'testpoint' ? pop('orientation', SCHEMATIC_ORIENTATIONS) : undefined;
				const mirror = kind === 'transistor' || kind === 'amplifier' ? pop('mirror', SCHEMATIC_MIRRORS) : undefined;
				const parsedAttrs =
					useIec && !attrs.has('standard') && (kind !== 'inductor' || (attrs.get('type') ?? 'fixed') === 'fixed')
						? new Map([...attrs, ['standard', 'iec']])
						: attrs;
				// Digital variants and gate details follow orientation in the legacy SVG ID hash.
				const rotation = orient === undefined ? undefined : { orientation: orient };
				component = def.parse({ kind, id, label, x, y, color, line: lineNum }, parsedAttrs, lineNum, rotation);
				if (rotation) {
					if ('fit' in component && component.fit !== undefined) {
						fail('fit=wires lines terminals up with their wires vertically; remove orientation or fit.', lineNum, undefined, 'option');
					}
					(component as { orientation?: SchematicOrientation }).orientation = rotation.orientation;
				}
				if (mirror === 'true') (component as { mirror?: boolean }).mirror = true;
				if (labels !== undefined) component.labels = labels;
				if (labelPos !== undefined) component.labelPos = labelPos;
				if (ck !== '' && !('fit' in component)) {
					if (COMP_CACHE.size >= 128) COMP_CACHE.clear();
					const snap = { ...component };
					COMP_CACHE.set(ck, snap);
					lastKind = kind;
					lastTail = tailRaw;
					lastHit = snap;
				}
			}
			if (uml || kind === 'ic' || ('fit' in component && component.fit === 'wires')) hasNested = true;
		} catch (error) {
			poisoned.add(id);
			reporter.report(error, 'option', span(srcLine(line, textLine, lineNum, rawLine), syntax.tail, (s) => s.tail));
			continue;
		}
		if (strict ? byId.set(id, component!).size === components.length : byId.has(id)) {
			reporter.err(`Duplicate component ID ${id}.`, lineNum, span(srcLine(line, textLine, lineNum, rawLine), undefined, (s) => (s as Exclude<DeclarationSyntax, { form: 'connection' | 'annotation' }>).id), 'reference');
			continue;
		}
		if (!strict) byId.set(id, component!);
		components.push(component!);
		if (syntax === undefined || syntax.form === 'absolute') {
			checkBounds(component!, normalized, reporter);
		} else if (syntax.form === 'unplaced') {
			drafted.add(component!);
		} else {
			let relations: SchematicPlacementRelation[];
			try {
				relations = syntax.relations.map((rel) => {
					const ref = prefix + rel.ref;
					if (!expanded?.instances.has(ref)) return { ...rel, ref };
					if (rel.port === undefined) {
						fail(
							`Place ${id} relative to a terminal of ${ref}, such as ${rel.kind} ${ref}.TERMINAL; a subcircuit instance has no body of its own to measure from.`,
							lineNum,
							undefined,
							'placement'
						);
					}
					const target = terminal(ref, rel.port, lineNum, expanded);
					return { ...rel, ref: target.componentId, port: target.port } satisfies SchematicPlacementRelation;
				});
			} catch (error) {
				reporter.report(error, 'placement');
				poisoned.add(id);
				continue;
			}
			const sourceLine = srcLine(line, textLine, lineNum, rawLine);
			pending.push({ component: component!, relations, spans: syntax.references.map((r) => span(sourceLine, r)) });
		}
	}
	if (components.length === 0 && !reporter.failed) {
		reporter.err('A schematic must declare at least one component.');
		return undefined;
	}

	const waiting: PendingPlacement[] = [];
	const settled: PendingPlacement[] = drafted.size === 0 ? pending : [];
	if (drafted.size > 0) {
		const late = new Set([...drafted].map((c) => c.id));
		for (let grew = true; grew; ) {
			grew = false;
			for (const e of pending) {
				if (late.has(e.component.id) || !e.relations.some((r) => late.has(r.ref))) continue;
				late.add(e.component.id);
				grew = true;
			}
		}
		for (const e of pending) (late.has(e.component.id) ? waiting : settled).push(e);
	}
	const checkPlaced = (entries: readonly PendingPlacement[]): void => {
		for (const entry of entries) checkBounds(entry.component, normalized, reporter);
	};
	let placements: ReturnType<typeof resolvePlacements> = [];
	if (settled.length > 0) {
		placements = resolvePlacements(components, settled, limits.placementDepth, (e) => reporter.report(e), poisoned);
		checkPlaced(settled);
	}

	const checkEndpoints = (
		from: SchematicEndpoint,
		to: SchematicEndpoint,
		lineNum: number,
		meta: { line: SourceLine; syn: ConnectionSyntax | AnnotationSyntax }
	): void => {
		const epSpan = (pick: (s: ConnectionSyntax | AnnotationSyntax) => Token): Span =>
			span(meta.line, pick(meta.syn), pick as (s: DeclarationSyntax) => Token);
		const checkEnd = (ep: SchematicEndpoint, isTo: boolean): string => {
			const comp = byId.get(ep.componentId);
			if (comp === undefined) {
				fail(`Unknown component ${ep.componentId}.`, lineNum, epSpan((s) => (isTo ? s.toId : s.fromId)), 'reference');
			}
			const canon = canonicalName(comp, ep.port);
			if (canon === undefined) {
				fail(`Port ${ep.componentId}.${ep.port} is invalid for ${comp.kind}.`, lineNum, epSpan((s) => (isTo ? s.toPort : s.fromPort)), 'reference');
			}
			return canon;
		};
		from.port = checkEnd(from, false);
		to.port = checkEnd(to, true);
	};

	const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

	// A skipped or invalid connection always has a diagnostic. Only a clean
	// pass reaches net assignment, so no second connection array is needed.
	// One-based wire index for a unique pair, negative multiplicity otherwise.
	const connPairs = annotations.some((a) => a.quantity === 'current' && a.from.componentId !== a.to.componentId) ? new Map<string, number>() : undefined;
	for (let ci = 0; ci < connections.length; ci += 1) {
		const cn = connections[ci]!;
		if (poisoned.has(cn.from.componentId) || poisoned.has(cn.to.componentId)) continue;
		try {
			checkEndpoints(cn.from, cn.to, cn.line, connMeta[ci]!);
			if (cn.from.componentId === cn.to.componentId && cn.from.port === cn.to.port) {
				fail(`${epKey(cn.from)} cannot connect to itself; a connection needs two distinct terminals.`, cn.line, undefined, 'reference');
			}
			const sw = endpointWidth(cn.from, byId);
			const tw = endpointWidth(cn.to, byId);
			const w = cn.width ?? 1;
			if ((sw > 1 || tw > 1) && cn.width === undefined) {
				fail('Bus connections require an explicit width option.', cn.line, undefined, 'topology');
			}
			if (sw !== tw || w !== sw) {
				fail(`Connection width ${w} is incompatible with ${sw}-bit source and ${tw}-bit target ports.`, cn.line, undefined, 'topology');
			}
			if (connPairs !== undefined) {
				const pk = pairKey(epKey(cn.from), epKey(cn.to));
				const prior = connPairs.get(pk);
				connPairs.set(pk, prior === undefined ? ci + 1 : prior > 0 ? -2 : prior - 1);
			}
		} catch (error) {
			reporter.report(error);
		}
	}
	if (annotations.length > 0) {
		const seenAnnos = new Map<string, number>();
		for (let ai = 0; ai < annotations.length; ai += 1) {
			const a = annotations[ai]!;
			if (poisoned.has(a.from.componentId) || poisoned.has(a.to.componentId)) continue;
			try {
				checkEndpoints(a.from, a.to, a.line, annoMeta[ai]!);
				const fk = epKey(a.from);
				const tk = epKey(a.to);
				if (fk === tk) {
					fail(`${fk} cannot annotate itself; an annotation needs two distinct terminals.`, a.line, undefined, 'reference');
				}
				const pk = pairKey(fk, tk);
				if (a.quantity === 'current' && a.from.componentId !== a.to.componentId) {
					const branch = connPairs!.get(pk) ?? 0;
					if (branch === 0) {
						fail(`Current annotation along ${fk} -> ${tk} requires a direct connection between those terminals.`, a.line, undefined, 'reference');
					}
					if (branch < 0) {
						fail(`Current annotation along ${fk} -> ${tk} is ambiguous: ${-branch} connections join those terminals.`, a.line, undefined, 'topology');
					}
					Object.assign(a, { connectionIndex: branch - 1 });
				}
				// Normalize longitudinal positions against the unordered terminal pair.
				const pos = a.pos === 'mid' || !a.pos ? 0 : Number((a.pos === 'before') === (fk < tk)) + 1;
				const slot = `${a.quantity}|${pk}|${a.side}|${pos}`;
				const prev = seenAnnos.get(slot);
				if (prev !== undefined) {
					fail(
						`Competing ${a.quantity} annotation on ${fk} -> ${tk} duplicates line ${prev}; change side${a.quantity === 'current' ? ', pos,' : ''} or remove one.`,
						a.line,
						undefined,
						'topology'
					);
				}
				seenAnnos.set(slot, a.line);
			} catch (error) {
				reporter.report(error);
			}
		}
	}
	if (reporter.failed) return undefined;
	if (connections.length > 0) {
		assignNets(connections, reporter);
		if (hasTrunk) resolveTrunks(connections, reporter);
		if (reporter.failed) return undefined;
	}
	if (drafted.size > 0) {
		const all = [...placements, ...draftPlacements(components, drafted, new Set(waiting.map((e) => e.component)), connections)];
		if (waiting.length > 0) {
			all.push(...resolvePlacements(components, waiting, limits.placementDepth, (e) => reporter.report(e), poisoned));
			checkPlaced(waiting);
			if (reporter.failed) return undefined;
		}
		placements = all.sort((l, r) => l.line - r.line);
	}
	fitComponents(components, connections, (e) => reporter.report(e, 'geometry'));
	if (reporter.failed) return undefined;

	const document: SchematicDocument = {
		components,
		connections,
		...(annotations.length === 0 ? {} : { annotations }),
		...(normalized.standard === 'ieee' ? {} : { standard: normalized.standard })
	};
	let geometry: ReturnType<typeof validateSchematicGeometry>;
	try {
		geometry = validateSchematicGeometry(document, normalized, undefined, byId);
	} catch (error) {
		reporter.report(error, 'geometry');
		return undefined;
	}
	const parsed = freezeDocument(document, hasNested);
	cacheParsedSchematic(parsed, normalized.bounds, geometry.routes, geometry.sheet, placements, geometry.report, normalized.labels, geometry.marks);
	return parsed;
}

export function parseSchematic(source: string, fence: SchematicFence): SchematicDocument {
	return analyze(source, fence, new Reporter(true))!;
}

export function diagnoseSchematic(source: string, fence: SchematicFence): readonly SchematicSourceDiagnostic[] {
	const reporter = new Reporter(false);
	analyze(source, fence, reporter);
	return reporter.diagnostics.sort((l, r) => l.line! - r.line!);
}
