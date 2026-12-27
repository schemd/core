/**
 * Deterministic `schemd` DSL serialization, placement materialization, and
 * surgical line-based patching for editors, layout tools, and AI agents.
 *
 * Reachable only as `@schemd/core/format`; intentionally excluded from the root
 * entry so compile-only bundles pay zero bytes.
 *
 * @packageDocumentation
 */
import { epKey } from './geom.js';
import { parseSchematic } from './parser.js';
import type { SchematicPlacement } from './placement.js';
import { SCHEMATIC_COMPONENT_SCHEMAS, type SchematicNumberOption } from './schema.js';
import { annotationLine, DASHED_REL, parseAttributes, scanDeclaration, splitDeclarationTail, type DeclarationSyntax } from './syntax.js';
import {
	CLASSICAL_GATE_KINDS,
	DIGITAL_COMPONENT_KINDS,
	ELECTRICAL_COMPONENT_KINDS,
	NAMED_QUANTUM_GATE_KINDS,
	PASSIVE_KINDS,
	QUANTUM_SPECIAL_KINDS,
	SchematicSyntaxError,
	type ClassicalGateComponent,
	type ComponentKind,
	type DigitalComponent,
	type ElectricalComponent,
	type PassiveComponent,
	type QuantumGateComponent,
	type QuantumSpecialComponent,
	type SchematicAnnotation,
	type SchematicColor,
	type SchematicComponent,
	type SchematicConnection,
	type SchematicDocument,
	type SchematicStandard,
	type UmlClassComponent,
	type UmlSizedComponent
} from './types.js';

/** Format a coordinate or numeric option to at most three decimal places with `-0` normalized. */
export function formatSchematicNumber(value: number): string {
	const rounded = Math.round(value * 1000) / 1000;
	return rounded === 0 ? '0' : String(rounded);
}

/** Format a validated color back to canonical DSL syntax. */
export function formatSchematicColor(color: SchematicColor): string {
	return color.kind === 'css' ? color.value : `#${color.value}`;
}

const formatAttrValue = (value: string): string => (value === '' || /[\s"]/.test(value) ? `"${value}"` : value);

const DEFAULTS_CACHE = new Map<ComponentKind, Map<string, string | number>>();
const schemaDefaults = (kind: ComponentKind): Map<string, string | number> => {
	let map = DEFAULTS_CACHE.get(kind);
	if (map === undefined) {
		map = new Map<string, string | number>();
		for (const opt of SCHEMATIC_COMPONENT_SCHEMAS[kind].options) {
			if ('default' in opt && opt.default !== undefined) map.set(opt.name, opt.default);
		}
		DEFAULTS_CACHE.set(kind, map);
	}
	return map;
};

const PASSIVE_SET = new Set<string>(PASSIVE_KINDS);
const ELECTRICAL_VARIANT_SET = new Set<string>(ELECTRICAL_COMPONENT_KINDS.filter((k) => k !== 'junction' && k !== 'testpoint' && k !== 'connector'));
const GATE_SET = new Set<string>(CLASSICAL_GATE_KINDS);
const DIGITAL_SET = new Set<string>(DIGITAL_COMPONENT_KINDS);
const QGATE_SET = new Set<string>(['qgate', 'cnot', ...NAMED_QUANTUM_GATE_KINDS]);
const QMULTI_SET = new Set<string>('controlled cz cphase toffoli swap'.split(' '));
const QSPECIAL_SET = new Set<string>(QUANTUM_SPECIAL_KINDS);
const hasOpt = (kind: ComponentKind, name: string): boolean => SCHEMATIC_COMPONENT_SCHEMAS[kind].options.some((o) => o.name === name);

/** Options controlling canonical DSL formatting. */
export interface FormatSchematicOptions {
	/** Sheet-level drafting standard to treat as the default when omitting redundant `standard=` options. */
	readonly standard?: SchematicStandard;
}

const optStandard = (options: FormatSchematicOptions | undefined): SchematicStandard | undefined =>
	typeof options === 'object' && options !== null ? options.standard : undefined;

/** Format one parsed component into a canonical `schemd` declaration line. */
export function formatComponentDeclaration(component: SchematicComponent): string;
export function formatComponentDeclaration(component: SchematicComponent, options?: FormatSchematicOptions): string;
export function formatComponentDeclaration(component: SchematicComponent, options?: FormatSchematicOptions): string {
	const defaults = schemaDefaults(component.kind);
	const sheetStd: SchematicStandard = optStandard(options) ?? 'ieee';
	const attrs: string[] = [];
	const push = (key: string, value: string | number | undefined): void => {
		if (value === undefined || defaults.get(key) === value) return;
		attrs.push(`${key}=${formatAttrValue(String(value))}`);
	};
	const pushRows = (key: string, list: readonly string[]): void => {
		if (list.length > 0) attrs.push(`${key}="${list.join('; ')}"`);
	};
	const k = component.kind;

	if (PASSIVE_SET.has(k)) {
		const passive = component as PassiveComponent;
		push('type', passive.passiveType);
		if (k === 'resistor' || (k === 'inductor' && (passive.passiveType ?? 'fixed') === 'fixed')) {
			const effStd = passive.standard ?? 'ieee';
			if (effStd !== sheetStd) attrs.push(`standard=${effStd}`);
		}
	} else if (k === 'transformer') {
		push('core', component.core);
		push('dots', component.dots);
	} else if (k === 'diode') {
		push('type', component.diodeType);
	} else if (k === 'transistor') {
		push('type', component.transistorType);
	} else if (k === 'port') {
		push('width', component.width);
	} else if (k === 'ground') {
		push('style', component.groundStyle);
	} else if (ELECTRICAL_VARIANT_SET.has(k)) {
		push('type', (component as ElectricalComponent).variant);
	} else if (GATE_SET.has(k)) {
		const g = component as ClassicalGateComponent;
		push('inputs', g.inputs);
		push('outputs', g.outputs);
		if (g.standard !== sheetStd) attrs.push(`standard=${g.standard}`);
	} else if (DIGITAL_SET.has(k)) {
		const d = component as DigitalComponent;
		push('type', d.variant);
		const opts = SCHEMATIC_COMPONENT_SCHEMAS[k].options;
		const defaultFor = (name: string): number | undefined => {
			const found = opts.find((o) => o.name === name) as SchematicNumberOption;
			return d.variant !== undefined && found.defaultsByType?.[d.variant] !== undefined ? found.defaultsByType[d.variant] : found.default;
		};
		if (k !== 'logic' && k !== 'clock' && d.inputs !== defaultFor('inputs')) attrs.push(`inputs=${d.inputs}`);
		if (d.outputs !== defaultFor('outputs')) attrs.push(`outputs=${d.outputs}`);
		if (k === 'register' || k === 'bus') push('width', d.width);
		if (d.fit !== undefined) attrs.push(`fit=${d.fit}`);
	} else if (k === 'ic') {
		for (const side of ['left', 'right', 'top', 'bottom'] as const) {
			if (component.pins[side].length > 0) attrs.push(`${side}="${component.pins[side].join(',')}"`);
		}
		if (component.fit !== undefined) attrs.push(`fit=${component.fit}`);
	} else if (QGATE_SET.has(k)) {
		const q = component as QuantumGateComponent;
		push('parameter', q.parameter);
		push('phase', q.phase);
		push('matrix', q.matrix);
		if (q.fit !== undefined) attrs.push(`fit=${q.fit}`);
	} else if (QSPECIAL_SET.has(k)) {
		const q = component as QuantumSpecialComponent;
		push('control', q.controlType);
		push('operator', q.operator);
		if (QMULTI_SET.has(k)) {
			push('controls', q.controls);
			push('targets', q.targets);
		}
		if (k === 'barrier' || k === 'delay') push('wires', q.wires);
		if (k === 'classical-register') push('width', q.width);
		if (q.fit !== undefined) attrs.push(`fit=${q.fit}`);
	} else if (hasOpt(k, 'attributes')) {
		const u = component as UmlClassComponent;
		push('stereotype', u.stereotype);
		pushRows('attributes', u.attributes);
		pushRows('operations', u.operations);
		attrs.push(`width=${formatSchematicNumber(u.bodyWidth)}`);
	} else if (k === 'state') {
		pushRows('details', component.details);
		attrs.push(`width=${formatSchematicNumber(component.bodyWidth)}`);
	} else if (k === 'history') {
		push('type', component.variant);
	} else if (hasOpt(k, 'height')) {
		const u = component as UmlSizedComponent;
		attrs.push(`width=${formatSchematicNumber(u.bodyWidth)}`);
		attrs.push(`height=${formatSchematicNumber(u.bodyHeight)}`);
	}

	if ('orientation' in component && component.orientation !== undefined) {
		push('orientation', component.orientation);
	}
	push('labels', component.labels);
	push('label-pos', component.labelPos);

	const labelPart = component.label === '' ? '' : ` "${component.label}"`;
	const optPart = attrs.length === 0 ? '' : ` [${attrs.join(' ')}]`;
	return `${component.kind}:${component.id}${labelPart} at (${formatSchematicNumber(component.x)}, ${formatSchematicNumber(component.y)}) ${formatSchematicColor(component.color)}${optPart}`;
}

/** Format one parsed connection into a canonical `schemd` declaration line. */
export function formatConnectionDeclaration(connection: SchematicConnection): string {
	const tokens: string[] = [];
	if (connection.curve !== 'line') tokens.push(connection.curve);
	if (connection.signalKind !== undefined) tokens.push(connection.signalKind);
	if (connection.relation !== undefined && connection.relation !== 'signal') tokens.push(connection.relation);
	if (connection.dashed === true) tokens.push('dashed');
	else if (connection.relation !== undefined && DASHED_REL.has(connection.relation)) {
		tokens.push('solid');
	}
	if (connection.markerStart !== 'none') tokens.push(`marker-start=${connection.markerStart}`);
	if (connection.markerEnd !== 'none') tokens.push(`marker-end=${connection.markerEnd}`);
	if (connection.net !== undefined) tokens.push(`net=${connection.net}`);
	if (connection.width !== undefined) tokens.push(`width=${connection.width}`);
	if (connection.trunk !== undefined) tokens.push('trunk');
	if (connection.label !== undefined) tokens.push(`label=${formatAttrValue(connection.label)}`);
	const optPart = tokens.length === 0 ? '' : ` [${tokens.join(' ')}]`;
	return `${epKey(connection.from)} -> ${epKey(connection.to)} ${formatSchematicColor(connection.color)}${optPart}`;
}

/** Format one parsed annotation into a canonical `schemd` declaration line. */
export function formatAnnotationDeclaration(annotation: SchematicAnnotation): string {
	return annotationLine(annotation, epKey(annotation.from), epKey(annotation.to), formatSchematicColor(annotation.color));
}

/** Serialize a validated {@link SchematicDocument} to canonical, newline-terminated `schemd` DSL. */
export function formatSchematicDocument(document: SchematicDocument): string;
export function formatSchematicDocument(document: SchematicDocument, options?: FormatSchematicOptions): string;
export function formatSchematicDocument(document: SchematicDocument, options?: FormatSchematicOptions): string {
	const fmtOpts: FormatSchematicOptions = { standard: optStandard(options) ?? document.standard ?? 'ieee' };
	const comps = document.components.map((c) => formatComponentDeclaration(c, fmtOpts));
	const conns = document.connections.map(formatConnectionDeclaration);
	const annos = (document.annotations ?? []).map(formatAnnotationDeclaration);
	const blocks = [comps.join('\n'), conns.join('\n'), annos.join('\n')].filter((b) => b.length > 0);
	return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`;
}

/** Options controlling which declarations {@link materializePlacements} rewrites. */
export interface MaterializePlacementsOptions {
	/** When `true`, relative placements (`right-of`, `aligned-y`, …) are frozen to `at (x, y)` too. Default: `false`. */
	readonly includeRelative?: boolean;
}

const isSubcircuitOpen = (trimmed: string): boolean => /^subcircuit\s+[A-Za-z][A-Za-z0-9_-]*\b.*\{\s*$/.test(trimmed);

/**
 * Lines of the current references bound to one wire. The parser resolves port
 * aliases and exposed terminals. A source that does not compile cannot resolve
 * them, so there the endpoints are compared as written.
 */
const currentsAlong = (lines: readonly string[], wire: number, written: readonly number[]): readonly number[] => {
	try {
		const { connections, annotations } = parseSchematic(lines.join('\n'), { title: 'patch' });
		const index = connections.findIndex((c) => c.line === wire + 1);
		return annotations!.filter((a) => a.quantity === 'current' && a.connectionIndex === index).map((a) => a.line - 1);
	} catch {
		return written;
	}
};

const splitIndent = (raw: string): readonly [string, string] => {
	const len = raw.length - raw.trimStart().length;
	return [raw.slice(0, len), raw.slice(len).trimEnd()];
};

const walkTopLevel = (lines: readonly string[], visit: (i: number, raw: string, indent: string, trimmed: string) => boolean | void): void => {
	let inSubcircuit = false;
	for (let i = 0; i < lines.length; i += 1) {
		const raw = lines[i]!;
		const [indent, trimmed] = splitIndent(raw);
		if (inSubcircuit) {
			if (trimmed === '}') inSubcircuit = false;
			continue;
		}
		if (isSubcircuitOpen(trimmed)) {
			inSubcircuit = true;
			continue;
		}
		if (visit(i, raw, indent, trimmed) === true) return;
	}
};

const fmtAt = (x: number, y: number): string => ` at (${formatSchematicNumber(x)}, ${formatSchematicNumber(y)})`;
const fmtLabel = (label: string | undefined): string => (label === undefined || label === '' ? '' : ` "${label}"`);
const fmtBracket = (tokens: readonly string[]): string => (tokens.length === 0 ? '' : ` [${tokens.join(' ')}]`);
const fmtEntries = (entries: Iterable<readonly [string, string | number]>): string => fmtBracket([...entries].map(([k, v]) => `${k}=${formatAttrValue(String(v))}`));
const refErr = (msg: string): never => {
	throw new SchematicSyntaxError(msg, undefined, undefined, 'reference');
};

/**
 * Rewrite drafted (and optionally relative) declarations in `source` to explicit
 * `at (x, y)` coordinates using resolved compiler placements, keeping comments,
 * blank lines, indentation, subcircuits, labels, colors, and options intact.
 */
export function materializePlacements(
	source: string,
	placements: readonly SchematicPlacement[],
	options: MaterializePlacementsOptions = {}
): string {
	const byId = new Map(placements.map((p) => [p.id, p]));
	if (byId.size === 0) return source;
	const includeRelative = options.includeRelative === true;
	const lines = source.split('\n');
	walkTopLevel(lines, (i, _raw, indent, trimmed) => {
		const decl = scanDeclaration(trimmed, false);
		if (decl === undefined || decl.form === 'connection' || decl.form === 'annotation' || decl.form === 'absolute') return;
		if (decl.form === 'relative' && !includeRelative) return;
		const placed = byId.get(decl.id.text);
		if (placed === undefined) return;
		lines[i] = `${indent}${decl.kind.text}:${decl.id.text}${fmtLabel(decl.label?.text)}${fmtAt(placed.resolved.x, placed.resolved.y)} ${decl.tail.text}`;
	});
	return lines.join('\n');
}

/** A surgical edit applied by {@link patchSchematicSource}. */
export type SchematicSourceEdit =
	| {
			readonly op: 'add-component';
			readonly kind: string;
			readonly id: string;
			readonly label?: string;
			readonly at?: { readonly x: number; readonly y: number };
			readonly color: string;
			readonly options?: Readonly<Record<string, string | number>>;
	  }
	| {
			readonly op: 'remove-component';
			readonly id: string;
			readonly removeConnections?: boolean;
	  }
	| {
			readonly op: 'move-component';
			readonly id: string;
			readonly x: number;
			readonly y: number;
	  }
	| {
			readonly op: 'set-label';
			readonly id: string;
			readonly label?: string;
	  }
	| {
			readonly op: 'set-option';
			readonly id: string;
			readonly key: string;
			readonly value?: string | number;
	  }
	| {
			readonly op: 'add-connection';
			readonly from: string;
			readonly to: string;
			readonly color: string;
			readonly options?: readonly string[];
	  }
	| {
			readonly op: 'remove-connection';
			readonly from: string;
			readonly to: string;
	  };

const findComponentLine = (lines: readonly string[], id: string): number => {
	let found = -1;
	walkTopLevel(lines, (i, _raw, _indent, trimmed) => {
		const decl = scanDeclaration(trimmed, false);
		if (decl !== undefined && decl.form !== 'connection' && decl.form !== 'annotation' && decl.id.text === id) {
			found = i;
			return true;
		}
		return false;
	});
	return found;
};

const requireComponentLine = (lines: readonly string[], id: string): number => {
	const idx = findComponentLine(lines, id);
	return idx < 0 ? refErr(`Unknown component ${id}.`) : idx;
};

const insertBeforeConnections = (lines: string[], declaration: string): void => {
	let inserted = false;
	walkTopLevel(lines, (i, _raw, _indent, trimmed) => {
		if (scanDeclaration(trimmed, false)?.form === 'connection') {
			lines.splice(i > 0 && lines[i - 1]!.trim() === '' ? i - 1 : i, 0, declaration);
			inserted = true;
			return true;
		}
		return false;
	});
	if (!inserted) lines.push(declaration);
};

/**
 * Apply deterministic, surgical edits to a `schemd` document string while
 * preserving untouched lines, comments, and formatting.
 */
export function patchSchematicSource(source: string, edits: readonly SchematicSourceEdit[]): string {
	const trailingNewline = source.endsWith('\n');
	const lines = source === '' ? [] : (trailingNewline ? source.slice(0, -1) : source).split('\n');

	for (const edit of edits) {
		switch (edit.op) {
			case 'add-component': {
				if (findComponentLine(lines, edit.id) >= 0) refErr(`Duplicate component ID ${edit.id}.`);
				const pos = edit.at === undefined ? '' : fmtAt(edit.at.x, edit.at.y);
				const opts = edit.options === undefined ? '' : fmtEntries(Object.entries(edit.options));
				insertBeforeConnections(lines, `${edit.kind}:${edit.id}${fmtLabel(edit.label)}${pos} ${edit.color}${opts}`);
				break;
			}
			case 'remove-component': {
				lines.splice(requireComponentLine(lines, edit.id), 1);
				if (edit.removeConnections !== false) {
					const removed: number[] = [];
					walkTopLevel(lines, (i, _raw, _indent, text) => {
						const d = scanDeclaration(text, false);
						if ((d?.form === 'connection' || d?.form === 'annotation') && (d.fromId.text === edit.id || d.toId.text === edit.id)) removed.push(i);
					});
					for (const i of removed.reverse()) lines.splice(i, 1);
				}
				break;
			}
			case 'move-component': {
				const idx = requireComponentLine(lines, edit.id);
				const [indent, trimmed] = splitIndent(lines[idx]!);
				const decl = scanDeclaration(trimmed, false) as Exclude<DeclarationSyntax, { form: 'connection' | 'annotation' }>;
				lines[idx] = `${indent}${decl.kind.text}:${edit.id}${fmtLabel(decl.label?.text)}${fmtAt(edit.x, edit.y)} ${decl.tail.text}`;
				break;
			}
			case 'set-label': {
				const idx = requireComponentLine(lines, edit.id);
				const [indent, trimmed] = splitIndent(lines[idx]!);
				const decl = scanDeclaration(trimmed, true) as Exclude<DeclarationSyntax, { form: 'connection' | 'annotation' }>;
				const headEnd = decl.id.end;
				lines[idx] = `${indent}${trimmed.slice(0, headEnd)}${fmtLabel(edit.label)}${trimmed.slice(decl.label !== undefined ? decl.label.end + 1 : headEnd)}`;
				break;
			}
			case 'set-option': {
				const idx = requireComponentLine(lines, edit.id);
				const [indent, trimmed] = splitIndent(lines[idx]!);
				const decl = scanDeclaration(trimmed, true)!;
				const tail = splitDeclarationTail(decl.tail.text, idx + 1, true);
				const attrs = new Map(parseAttributes(tail.options, idx + 1));
				if (edit.value === undefined) attrs.delete(edit.key);
				else attrs.set(edit.key, String(edit.value));
				lines[idx] = `${indent}${trimmed.slice(0, decl.tail.start)}${tail.color}${fmtEntries(attrs)}`;
				break;
			}
			case 'add-connection':
				lines.push(`${edit.from} -> ${edit.to} ${edit.color}${edit.options === undefined ? '' : fmtBracket(edit.options)}`);
				break;
			case 'remove-connection': {
				let idx = -1;
				let crossPart = false;
				const written: number[] = [];
				walkTopLevel(lines, (i, _raw, _indent, text) => {
					const d = scanDeclaration(text, false);
					if (d?.form !== 'connection' && d?.form !== 'annotation') return;
					const from = `${d.fromId.text}.${d.fromPort.text}`;
					const to = `${d.toId.text}.${d.toPort.text}`;
					const forward = from === edit.from && to === edit.to;
					if (d.form === 'connection') {
						if (idx < 0 && forward) idx = i;
					} else if (d.quantity.text === 'current' && d.fromId.text !== d.toId.text) {
						crossPart = true;
						if (forward || (from === edit.to && to === edit.from)) written.push(i);
					}
				});
				if (idx < 0) refErr(`Unknown connection ${edit.from} -> ${edit.to}.`);
				const removed = [idx, ...(crossPart ? currentsAlong(lines, idx, written) : [])];
				for (const i of removed.sort((l, r) => r - l)) lines.splice(i, 1);
				break;
			}
		}
	}

	if (lines.length === 0) return '';
	return `${lines.join('\n')}${trailingNewline ? '\n' : ''}`;
}
