import type { ResolvedAnnotation, RoutedConnection, SchematicRoutingReport } from './layout.js';
import type { SchematicPlacement } from './placement.js';
import type { SchematicBounds, SchematicDocument, SchematicLabelMode, SchematicSheet } from './types.js';

interface CachedDoc {
	readonly marks: readonly ResolvedAnnotation[] | undefined;
	readonly key: string;
	readonly routes: readonly RoutedConnection[];
	readonly sheet: SchematicSheet;
	readonly placements: readonly SchematicPlacement[];
	readonly routing: SchematicRoutingReport;
	order?: readonly number[];
}

const cache = new WeakMap<SchematicDocument, CachedDoc>();
const canvasKey = (bounds: SchematicBounds | 'auto', labels: SchematicLabelMode = 'both'): string =>
	`${bounds === 'auto' ? bounds : `${bounds.width}x${bounds.height}`}${labels === 'both' ? '' : `|${labels}`}`;
export const isParsedSchematic = (document: SchematicDocument): boolean => cache.has(document);

export function cacheParsedSchematic(
	document: SchematicDocument,
	bounds: SchematicBounds | 'auto',
	routes: readonly RoutedConnection[],
	sheet: SchematicSheet,
	placements: readonly SchematicPlacement[],
	routing: SchematicRoutingReport,
	labels: SchematicLabelMode = 'both',
	marks?: readonly ResolvedAnnotation[]
): void {
	cache.set(document, { key: canvasKey(bounds, labels), routes, sheet, placements, routing, marks });
}

export function parsedSchematicGeometry(
	document: SchematicDocument,
	bounds: SchematicBounds | 'auto',
	labels: SchematicLabelMode = 'both'
): CachedDoc | undefined {
	const entry = cache.get(document);
	return entry?.key === canvasKey(bounds, labels) ? entry : undefined;
}

export const EMPTY_ROUTING_REPORT: SchematicRoutingReport = Object.freeze({
	attempts: 0,
	rippedUp: Object.freeze([]),
	congestion: Object.freeze([]),
	nudged: false
});

const NO_EVIDENCE: {
	readonly placements: readonly SchematicPlacement[];
	readonly routing: SchematicRoutingReport;
	readonly sheet?: SchematicSheet;
} = Object.freeze({
	placements: Object.freeze([]),
	routing: EMPTY_ROUTING_REPORT
});

export function parsedSchematicEvidence(document: SchematicDocument): {
	readonly placements: readonly SchematicPlacement[];
	readonly routing: SchematicRoutingReport;
	readonly sheet?: SchematicSheet;
} {
	return cache.get(document) ?? NO_EVIDENCE;
}
