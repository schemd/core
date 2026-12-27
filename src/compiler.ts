/** One-pass compiler facade for hosts that do not need the parser and renderer separately. */
import { epKey } from './geom.js';
import type { SchematicRoutingReport } from './layout.js';
import { fail, resolveSchematicLimits } from './limits.js';
import { assertParsedSchematicDocument, parseSchematic } from './parser.js';
import type { SchematicPlacement } from './placement.js';
import { normalizeRenderOptions } from './render-options.js';
import { renderSchematicSized, type RenderedSchematic } from './renderer.js';
import { parsedSchematicEvidence } from './route-cache.js';
import type { CompileSchematicOptions, RenderSchematicOptions, SchematicDocument, SchematicSheet } from './types.js';

/** Small, allocation-bounded compilation counters. */
export interface SchematicCompilationMetrics {
	readonly sourceCharacters: number;
	readonly components: number;
	readonly connections: number;
	readonly svgBytes: number;
}

/** One component's declaration site, keyed by its document-unique id. */
export interface SchematicNodeSource {
	/** Document-unique component identifier (matches `data-node-id`). */
	readonly id: string;
	/** One-based source line that declared the component. */
	readonly line: number;
}

/** One connection's declaration site, keyed by its endpoint pair. */
export interface SchematicWireSource {
	/** Source endpoint `id.port` (matches `data-wire-source`). */
	readonly source: string;
	/** Target endpoint `id.port` (matches `data-wire-target`). */
	readonly target: string;
	/** One-based source line that declared the connection. */
	readonly line: number;
	/** Parser-resolved named or generated topology identity. */
	readonly netId?: string;
}

/**
 * A JSON-serializable map from rendered vectors back to their source lines.
 *
 * Both arrays are in source order, so a host can build whichever lookup it
 * needs (line → vector, or vector → line) without re-parsing the DSL. In
 * `full`-mode SVG the same lines are also emitted as `data-source-line`
 * attributes on each node and wire group.
 */
export interface SchematicSourceMap {
	readonly nodes: readonly SchematicNodeSource[];
	readonly wires: readonly SchematicWireSource[];
	/** Source order matches the annotation group indices in full SVG. */
	readonly annotations?: readonly {
		readonly index: number;
		readonly quantity: 'voltage' | 'current';
		readonly from: string;
		readonly to: string;
		readonly line: number;
	}[];
}

/** Validated AST, optional SVG output, and host-side counters. */
export interface SchematicCompilation {
	readonly document: SchematicDocument;
	/** Serialized drawing, or an empty string when `render: false`. */
	readonly svg: string;
	readonly sheet: SchematicSheet;
	readonly metrics: SchematicCompilationMetrics;
	readonly sourceMap: SchematicSourceMap;
	/**
	 * Coordinates the placement pass derived, one entry per relative declaration.
	 *
	 * Empty for a document that positioned everything with `at (x, y)`, which is
	 * every document written before 0.5, so a host that never reads this field sees
	 * no change. Hosts that offer "freeze to absolute" read the resolved
	 * coordinates from here rather than re-deriving them.
	 */
	readonly placements: readonly SchematicPlacement[];
	/**
	 * What the router had to do: retries, torn-up traces, and canvas congestion.
	 *
	 * `attempts` is zero for any document that routed on the first pass.
	 */
	readonly routing: SchematicRoutingReport;
}

/**
 * Derive the source map from an already-parsed document.
 *
 * Runs in one linear pass with no parsing, so hosts holding a document (for
 * example after {@link renderSchematic}) can obtain declaration lines cheaply.
 *
 * @param document - Immutable document returned by the parser.
 * @returns Source-ordered node and wire declaration sites.
 */
function buildSourceMap(document: SchematicDocument): SchematicSourceMap {
	return {
		nodes: document.components.map((c) => ({ id: c.id, line: c.line })),
		wires: document.connections.map((c) => ({
			source: epKey(c.from),
			target: epKey(c.to),
			line: c.line,
			...(c.netId === undefined ? {} : { netId: c.netId })
		})),
		...(document.annotations && { annotations: document.annotations.map((a, index) => ({
			index, quantity: a.quantity, from: epKey(a.from), to: epKey(a.to), line: a.line
		})) })
	};
}

export function schematicSourceMap(document: SchematicDocument): SchematicSourceMap {
	assertParsedSchematicDocument(document);
	return buildSourceMap(document);
}

/** Compile a schematic and optionally serialize its SVG. */
export function compileSchematic(source: string, options: CompileSchematicOptions): SchematicCompilation {
	/*
	 * Snapshot the caller's options once and hand the same copy to both passes.
	 * Read live, an accessor could give the parser one budget or canvas and the
	 * renderer another, and the document would be validated against neither.
	 */
	const { render, bounds, limits, ...rest } = options;
	const settled: RenderSchematicOptions = {
		...rest,
		bounds: bounds === undefined || bounds === 'auto' ? 'auto' : { ...bounds },
		limits: resolveSchematicLimits(limits)
	};
	if (render !== undefined && typeof render !== 'boolean') {
		fail('Compile render must be a boolean.', undefined, undefined, 'option');
	}
	const document = parseSchematic(source, settled);
	const evidence = parsedSchematicEvidence(document);
	let output: RenderedSchematic;
	if (render === false) {
		// Validate the same output options even when no bytes are written.
		normalizeRenderOptions(settled);
		output = { svg: '', byteLength: 0, sheet: evidence.sheet! };
	} else {
		output = renderSchematicSized(document, settled);
	}
	const { svg, byteLength, sheet } = output;
	return {
		document,
		svg,
		sheet,
		metrics: {
			sourceCharacters: source.length,
			components: document.components.length,
			connections: document.connections.length,
			svgBytes: byteLength
		},
		sourceMap: buildSourceMap(document),
		placements: evidence.placements,
		routing: evidence.routing
	};
}
