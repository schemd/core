/**
 * Recover a document from the SVG this compiler produced.
 *
 * `full` mode already stamps every node group with its id, kind, label, source
 * line, orientation and reflection, positions it with a `translate`, and paints it with a
 * colour token; every wire group carries its endpoints, net, signal kind and bus
 * width. That is most of a declaration, sitting unread. This module reads it
 * back and writes canonical DSL.
 *
 * **It is a scanner, not an XML parser.** The only inputs that need to work are
 * documents this renderer emitted, so matching the attribute set it writes is
 * both sufficient and far smaller than a general parser — which would be a
 * correctness liability and a size disaster for no gain.
 *
 * **Recovery is partial, and says so.** Some things genuinely are not in the
 * markup: a resistor and a thermistor are both `data-node-kind="resistor"`, and
 * their `type=` option survives only as prose inside an `aria-label`. Reading
 * that back would be guessing, and guessing is not what this compiler does — so
 * such fields are named in {@link SchematicRecovery.lost} instead. A recovered
 * document is a faithful account of topology, placement and paint; it is not a
 * promise that recompiling it reproduces the original bytes.
 *
 * @packageDocumentation
 */
import { annotationLine, parseSchematicColor } from './syntax.js';
import {
	SEMANTIC_COLORS,
	SchematicSyntaxError,
	type SchematicColor,
	type SemanticColor
} from './types.js';

/** What a recovery could not get back, and why it matters. */
export interface SchematicRecoveryLoss {
	/** Stable identifier, safe to assert against. */
	readonly code: 'component-variant' | 'net-name';
	/** One sentence naming what is missing and where it went. */
	readonly detail: string;
}

/** One recovered component declaration, before it is written as DSL. */
export interface RecoveredComponent {
	readonly id: string;
	readonly kind: string;
	readonly label: string;
	readonly x: number;
	readonly y: number;
	readonly line: number;
	readonly orientation?: string;
	/** Present, and true, only when the part was declared `mirror=true`. */
	readonly mirror?: boolean;
	/** `wires` when the part was declared `fit=wires`; its recovered position is the fitted one. */
	readonly fit?: string;
	readonly color: SchematicColor;
}

/** One recovered connection declaration. */
export interface RecoveredConnection {
	readonly from: string;
	readonly to: string;
	readonly line: number;
	readonly curve: 'line' | 'bezier' | 'ortho';
	readonly color: SchematicColor;
	readonly markerStart: string;
	readonly markerEnd: string;
	readonly net?: string;
	readonly signalKind?: string;
	readonly width?: number;
	/** Whether the wire was declared `trunk`, branching off its net's copper. */
	readonly trunk?: boolean;
}

/** One recovered directed voltage or current annotation. */
export interface RecoveredAnnotation {
	readonly quantity: 'voltage' | 'current';
	readonly label: string;
	readonly from: string;
	readonly to: string;
	readonly line: number;
	readonly side: string;
	readonly style?: string;
	readonly pos?: string;
	readonly color: SchematicColor;
}

/** The result of reading a compiled diagram back into declarations. */
export interface SchematicRecovery {
	/** Components in the order the markup carried them, which is source order. */
	readonly components: readonly RecoveredComponent[];
	/** Connections in source order. */
	readonly connections: readonly RecoveredConnection[];
	/** Directed voltage and current annotations in source order; omitted when empty. */
	readonly annotations?: readonly RecoveredAnnotation[];
	/** Canonical DSL, ready to paste into a playground. */
	readonly source: string;
	/**
	 * Everything the markup does not carry, named rather than approximated.
	 *
	 * There is no `fidelity: 'exact'` companion to this, because there is no such
	 * recovery: family options are never stamped, so any document with a component
	 * loses something. A flag that can only hold one value tells a caller nothing;
	 * this list tells them what.
	 */
	readonly lost: readonly SchematicRecoveryLoss[];
}

/** Node groups, wire groups, and the pieces of each that matter. */
const NODE_GROUP =
	/<g class="schematic-component"([^<>]*)transform="translate\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)"/g;
const WIRE_GROUP = /<g class="schematic-wire[^<>"]*"([^<>]*)>/g;
const ANNO_GROUP = /<g class="schematic-annotation"([^<>]*)>/g;

const ATTR_RE = new Map<string, RegExp>();

/** Read one attribute out of a tag's attribute text. */
function attribute(source: string, name: string): string | undefined {
	let re = ATTR_RE.get(name);
	if (re === undefined) ATTR_RE.set(name, (re = new RegExp(`\\s${name}="([^"]*)"`)));
	return re.exec(source)?.[1];
}

const XML_ENTITIES: Readonly<Record<string, string>> = {
	'&lt;': '<',
	'&gt;': '>',
	'&quot;': '"',
	'&apos;': "'",
	'&#39;': "'",
	'&amp;': '&'
};

/** Undo XML entities emitted by `escapeXml` (and `&apos;`) in a single pass. */
function unescapeXml(value: string): string {
	return value.replace(/&(?:lt|gt|quot|apos|#39|amp);/g, (entity) => XML_ENTITIES[entity]!);
}

/** Slice the inner markup of a `<g>` element with monotonic open/close cursors (no rescanning). */
function groupBody(svg: string, start: number): string {
	let depth = 1;
	let open = svg.indexOf('<g', start);
	let close = svg.indexOf('</g>', start);
	while (close >= 0) {
		if (open >= 0 && open < close) {
			if (/[\s>]/.test(svg[open + 2]!)) depth += 1;
			open = svg.indexOf('<g', open + 2);
		} else {
			depth -= 1;
			if (depth === 0) return svg.slice(start, close);
			close = svg.indexOf('</g>', close + 4);
		}
	}
	return svg.slice(start);
}

/** Find the first opening tag inside `body` whose `class` list carries `cls` (and not `skip`). */
function findTag(body: string, cls: string, skip?: string): string | undefined {
	let pos = 0;
	while (pos < body.length) {
		const lt = body.indexOf('<', pos);
		if (lt < 0) return undefined;
		const gt = body.indexOf('>', lt + 1);
		if (gt < 0) return undefined;
		const tag = body.slice(lt, gt + 1);
		const raw = attribute(tag, 'class');
		if (raw !== undefined) {
			const list = raw.split(/\s+/);
			if (list.includes(cls) && (skip === undefined || !list.includes(skip))) return tag;
		}
		pos = gt + 1;
	}
	return undefined;
}

/** Extract `--schematic-vector:<value>` from one element's `style` attribute linearly. */
function cssVarVector(style: string): string | undefined {
	const idx = style.indexOf('--schematic-vector:');
	if (idx < 0) return undefined;
	const start = idx + 19;
	const semi = style.indexOf(';', start);
	const val = (semi < 0 ? style.slice(start) : style.slice(start, semi)).trim();
	return val === '' ? undefined : val;
}

/** Validate a recovered CSS colour literal; reject aliases, tokens, or malformed values. */
function parseCssColor(raw: string | undefined): SchematicColor | undefined {
	if (raw === undefined) return undefined;
	try {
		const parsed = parseSchematicColor(unescapeXml(raw.trim()));
		return parsed.kind === 'css' ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Recover the colour a group's painted vector element carried.
 *
 * Scoped strictly to the first `schematic-token` tag inside the group body so
 * literal labels, `aria-label` prose, port hotspots, and neighbouring groups
 * can never shadow the actual paint.
 */
function recoverColor(body: string): SchematicColor {
	const tag = findTag(body, 'schematic-token', 'schematic-port-hotspot');
	if (tag === undefined) return { kind: 'token', value: 'slate' };
	let token: string | undefined;
	for (const part of attribute(tag, 'class')!.split(/\s+/)) {
		if (part.startsWith('schematic-color--')) {
			const alias = part.slice(17);
			if (/^[a-z0-9-]+$/i.test(alias)) return { kind: 'alias', value: alias };
		}
		if (part.startsWith('schematic-token--')) token = part.slice(17);
	}
	const style = attribute(tag, 'style');
	const fromStyle = parseCssColor(style === undefined ? undefined : cssVarVector(style));
	if (fromStyle !== undefined) return fromStyle;
	if (token === 'custom') return parseCssColor(attribute(tag, 'color')) ?? { kind: 'token', value: 'slate' };
	/* Checked against the compiler's own list rather than cast into it: markup
	   this scanner did not write could carry any class at all, and inventing a
	   seventh semantic colour would produce source the parser then rejects.
	   `slate` is the parser's default for a declaration with no colour, so an
	   unrecognized token recovers to what the parser would have used. */
	if (token !== undefined && includesSemanticColor(token)) return { kind: 'token', value: token };
	return { kind: 'token', value: 'slate' };
}

/** Narrow an arbitrary class fragment to a semantic colour the parser accepts. */
function includesSemanticColor(value: string): value is SemanticColor {
	return (SEMANTIC_COLORS as readonly string[]).includes(value);
}

/** Extract one marker name from the carrier or trace `<path>` linearly (no backtracking). */
function recoverMarker(name: 'marker-start' | 'marker-end', carrier: string | undefined, trace: string): string {
	const raw = (carrier === undefined ? undefined : attribute(carrier, name)) ?? attribute(trace, name);
	if (raw !== undefined && raw.startsWith('url(#') && raw.endsWith(')')) {
		const idx = raw.lastIndexOf('-marker-');
		if (idx >= 5) {
			const kind = raw.slice(idx + 8, -1);
			if (/^[a-z-]+$/.test(kind)) return kind;
		}
	}
	return 'none';
}

/**
 * Classify a trace from the path it drew.
 *
 * The three curves write three different command sets: `bezier` is the only one
 * that emits `C`, `ortho` walks in `H`/`V` steps, and `line` is a single `L`.
 * Bridged crossings add `A` arcs to an orthogonal path, which is why `C` is
 * tested first and `L` last.
 */
function recoverCurve(path: string): 'line' | 'bezier' | 'ortho' {
	if (/\sC\s/.test(path)) return 'bezier';
	if (/\s[HV]\s/.test(path)) return 'ortho';
	return 'line';
}

/**
 * Write a colour back in the syntax the parser accepts.
 *
 * A semantic token and an alias both take the `#` sigil. A CSS colour does not:
 * `parseSchematicColor` matches `rgb(...)` and `hsl(...)` against the raw value,
 * so `#rgb(255, 128, 0)` reaches neither the function branch nor the alias
 * pattern and is rejected outright. Hex is the exception that already carries
 * its own `#`, so it is written through unchanged.
 */
function colorSyntax(color: SchematicColor): string {
	if (color.kind === 'css') return color.value;
	return `#${color.value}`;
}

/**
 * Read a compiled `full`-mode SVG back into declarations.
 *
 * @param svg - Markup produced by `renderSchematic` in `full` mode.
 * @returns Recovered declarations, canonical DSL, and what could not be read.
 * @throws {SchematicSyntaxError} When the markup carries no semantic hooks at
 *   all, which means it was compiled in `default` or `embedded-css` mode.
 */
export function parseSchematicSvg(svg: string): SchematicRecovery {
	if (typeof svg !== 'string') {
		throw new SchematicSyntaxError('Schematic markup must be a string.');
	}
	if (!svg.includes('data-node-id=')) {
		throw new SchematicSyntaxError(
			'This markup carries no node hooks, so nothing can be recovered from it. Recompile with mode "full" and the "nodes" semantic hook.'
		);
	}

	const components: RecoveredComponent[] = [];
	for (const match of svg.matchAll(NODE_GROUP)) {
		const attributes = match[1]!;
		const id = attribute(attributes, 'data-node-id');
		const kind = attribute(attributes, 'data-node-kind');
		const label = attribute(attributes, 'data-node-label');
		const line = attribute(attributes, 'data-source-line');
		/* `full` mode writes all four together. A group missing any of them is not
		   markup this renderer produced, and inventing a label or a line number for
		   it would put a fabricated declaration into the recovered source. */
		if (id === undefined || kind === undefined || label === undefined || line === undefined) {
			continue;
		}
		const openEnd = svg.indexOf('>', match.index! + match[0].length);
		if (openEnd < 0) continue;
		const orient = attribute(attributes, 'data-orientation');
		const fit = attribute(attributes, 'data-fit');
		components.push({
			id: unescapeXml(id),
			kind,
			label: unescapeXml(label),
			x: Number(match[2]),
			y: Number(match[3]),
			line: Number(line),
			...(orient === undefined ? {} : { orientation: orient }),
			...(attribute(attributes, 'data-mirror') === undefined ? {} : { mirror: true }),
			...(fit === undefined ? {} : { fit }),
			/* The vector inside this component's own group carries the paint. */
			color: recoverColor(groupBody(svg, openEnd + 1))
		});
	}

	const placed: [number, RecoveredConnection][] = [];
	for (const match of svg.matchAll(WIRE_GROUP)) {
		const attributes = match[1]!;
		const body = groupBody(svg, match.index! + match[0].length);
		const from = attribute(attributes, 'data-wire-source');
		const to = attribute(attributes, 'data-wire-target');
		const line = attribute(attributes, 'data-source-line');
		const traceTag = findTag(body, 'schematic-trace');
		const path = traceTag === undefined ? undefined : attribute(traceTag, 'd');
		/* The drawn path is what says which curve this was, so a group without one
		   is not recoverable — defaulting to `line` would put a wrong option into
		   the source rather than admitting the group could not be read. */
		if (from === undefined || to === undefined || line === undefined || path === undefined) {
			continue;
		}
		const width = attribute(attributes, 'data-bus-width');
		const net = attribute(attributes, 'data-net-id');
		const signalKind = attribute(attributes, 'data-signal-kind');
		const trunk = attribute(attributes, 'data-wire-trunk') !== undefined;
		const carrierTag = findTag(body, 'schematic-marker-carrier');
		placed.push([Number(/-wire-(\d+)-vector"/.exec(traceTag!)?.[1] ?? line), {
			from: unescapeXml(from),
			to: unescapeXml(to),
			line: Number(line),
			curve: recoverCurve(path),
			color: recoverColor(body),
			markerStart: recoverMarker('marker-start', carrierTag, traceTag!),
			markerEnd: recoverMarker('marker-end', carrierTag, traceTag!),
			...(net === undefined ? {} : { net }),
			...(signalKind === undefined ? {} : { signalKind }),
			...(width === undefined ? {} : { width: Number(width) }),
			...(trunk ? { trunk } : {})
		}]);
	}
	/* Wires that lie on each other are painted by color, and a trunk needs the source order. The id of a trace has its place there;
	   the line does not suffice, as every instance of a subcircuit has the same lines. */
	const connections = placed.sort((a, b) => a[0] - b[0]).map((p) => p[1]);

	const annotations: RecoveredAnnotation[] = [];
	for (const match of svg.matchAll(ANNO_GROUP)) {
		const attributes = match[1]!;
		const body = groupBody(svg, match.index! + match[0].length);
		const quantity = attribute(attributes, 'data-annotation-quantity');
		const from = attribute(attributes, 'data-annotation-from');
		const to = attribute(attributes, 'data-annotation-to');
		const label = attribute(attributes, 'data-annotation-label');
		const line = attribute(attributes, 'data-source-line');
		if ((quantity !== 'voltage' && quantity !== 'current') || from === undefined || to === undefined || label === undefined || line === undefined) {
			continue;
		}
		const side = attribute(attributes, 'data-annotation-side') ?? 'auto';
		const style = attribute(attributes, 'data-annotation-style');
		const pos = attribute(attributes, 'data-annotation-pos');
		annotations.push({
			quantity,
			label: unescapeXml(label),
			from: unescapeXml(from),
			to: unescapeXml(to),
			line: Number(line),
			side,
			...(style === undefined ? {} : { style }),
			...(pos === undefined ? {} : { pos }),
			color: recoverColor(body)
		});
	}

	/*
	 * Losses are reported per class, once, rather than per declaration: a reader
	 * needs to know that variants did not survive, not to be told so forty times.
	 */
	const lost: SchematicRecoveryLoss[] = [
		{
			code: 'component-variant',
			detail:
				'Family options such as type= and variant= are not stamped on the markup; they survive only as prose inside each group\'s aria-label. A recovered resistor is a plain resistor even if it was declared as a thermistor.'
		}
	];
	if (connections.some((connection) => connection.net !== undefined)) {
		lost.push({
			code: 'net-name',
			detail:
				'Wires carry the resolved net identity, not the author\'s net= name. Nets the parser inferred are indistinguishable from nets the author named.'
		});
	}
	const lines: string[] = [];
	for (const component of components) {
		const options: string[] = [];
		if (component.orientation !== undefined) options.push(`orientation=${component.orientation}`);
		if (component.mirror) options.push('mirror=true');
		if (component.fit !== undefined) options.push(`fit=${component.fit}`);
		lines.push(
			`${component.kind}:${component.id}${component.label === '' ? '' : ` "${component.label}"`} at (${component.x}, ${component.y}) ${colorSyntax(component.color)}${options.length > 0 ? ` [${options.join(' ')}]` : ''}`
		);
	}
	if (connections.length > 0) lines.push('');
	for (const connection of connections) {
		const options: string[] = [connection.curve];
		if (connection.signalKind !== undefined) options.push(connection.signalKind);
		if (connection.width !== undefined) options.push(`width=${connection.width}`);
		if (connection.trunk === true) options.push('trunk');
		if (connection.markerStart !== 'none') options.push(`marker-start=${connection.markerStart}`);
		if (connection.markerEnd !== 'none') options.push(`marker-end=${connection.markerEnd}`);
		lines.push(
			`${connection.from} -> ${connection.to} ${colorSyntax(connection.color)} [${options.join(' ')}]`
		);
	}

	if (annotations.length > 0) lines.push('');
	for (const a of annotations) lines.push(annotationLine(a, a.from, a.to, colorSyntax(a.color)));

	return {
		components,
		connections,
		...(annotations.length === 0 ? {} : { annotations }),
		source: lines.join('\n'),
		lost
	};
}
