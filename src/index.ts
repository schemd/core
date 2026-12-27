/**
 * Stable public entry point for the `schemd` server-side compiler.
 *
 * All runtime exports are dependency-free and safe to run without a DOM.
 *
 * @packageDocumentation
 */
export { diagnoseSchematic, parseSchematic, parseSchematicColor, parseSchematicFence } from './parser.js';
export { renderSchematic } from './renderer.js';
export * from './compiler.js';
export { DRAFT_BAND_WIDTH, DRAFT_CLEARANCE, DRAFT_ORIGIN, DRAFT_PIN_GAP } from './draft.js';
export * from './placement.js';
/*
 * `snapshot` and `decompile` are deliberately absent from this entry, exactly as
 * `describe` is. Both are tools a host reaches for on purpose — a test harness
 * writing geometry digests, an editor reading an SVG back — and neither is on
 * the compile path. Re-exporting them here would put their bytes into every
 * bundle that measures this module, which is what registry size tools report,
 * to serve callers who can import them directly:
 *
 *   import { snapshotSchematic } from '@schemd/core/snapshot';
 *   import { parseSchematicSvg } from '@schemd/core/decompile';
 */
export * from './netlist.js';
export {
	mathLabelGlyphLength,
	mathLabelTextWidth,
	mathLabelText,
	parseMathLabel,
	renderMathLabelTspans,
	type MathLabelSegment,
	type MathLabelSegmentKind
} from './math-label.js';
export {
	MAX_SCHEMATIC_ANNOTATIONS,
	MAX_SCHEMATIC_BOUND,
	MAX_SCHEMATIC_WIRE_CROSSINGS,
	MIN_SCHEMATIC_BOUND,
	MAX_SCHEMATIC_PLACEMENT_DEPTH,
	MAX_SCHEMATIC_ROUTING_ATTEMPTS,
	MAX_SCHEMATIC_SOURCE_CHARACTERS,
	MAX_SCHEMATIC_SVG_OUTPUT_BYTES,
	resolveSchematicLimits,
	SCHEMATIC_LIMITS,
	type SchematicResolvedLimits
} from './limits.js';
export {
	canonicalPortName,
	classicalGateHeight,
	composeQuarterTurns,
	componentObstacleRectangle,
	componentRectangle,
	componentTextAnchors,
	connectionLabelPoint,
	connectionLabelRectangle,
	distributedCoordinate,
	enumerateComponentPorts,
	positionIcPin,
	PORT_HOTSPOT_RADIUS,
	quantumGateDimensions,
	orientationQuarterTurn,
	inverseQuarterTurn,
	resolvePortPoint,
	resolvePortGeometry,
	rotateQuarterExtents,
	rotateQuarterPoint,
	routeConnections,
	routeConnection,
	routeSchematicConnections,
	SCHEMATIC_BRIDGE_RADIUS,
	SCHEMATIC_CONGESTION_CELL_SIZE,
	SCHEMATIC_OBSTACLE_CLEARANCE,
	SCHEMATIC_SHEET_MARGIN,
	validateDocumentGeometry,
	validateSchematicGeometry,
	type SchematicCongestionCell,
	type SchematicRoutingReport,
	type RoutedConnection,
	type ComponentTextAnchors,
	type ComponentPort,
	type IcPinSide,
	type SchematicHalfExtents,
	type SchematicRectangle
} from './layout.js';
export * from './model.js';
