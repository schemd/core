// The types subpath additionally exposes the base interface used by the model.
export * from './model.js';
import type { SchematicPoint, SchematicColor, SchematicLabelMode, SchematicLabelPosition } from './model.js';

/** Shared immutable source metadata for every parsed component. */
export interface ComponentBase extends SchematicPoint {
	/** Document-unique component identifier used by connection endpoints. */
	id: string;
	/**
	 * Human-readable label, optionally containing schemd micro-math syntax.
	 * Empty when the declaration leaves it out, and then nothing is drawn for it.
	 */
	label: string;
	/** Sanitized semantic or custom vector color. */
	color: SchematicColor;
	/** Per-component label visibility override; omitted inherits the fence default. */
	labels?: SchematicLabelMode;
	/** Per-component text side; omitted or `'auto'` keeps designator above and label below. */
	labelPos?: SchematicLabelPosition;
	/** One-based source line used for deterministic diagnostics. */
	line: number;
}
