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
import type { SchematicPlacement } from './placement.js';
import { SCHEMATIC_COMPONENT_SCHEMAS, type SchematicNumberOption } from './schema.js';
import { parseAttributes, scanDeclaration, splitDeclarationTail, type DeclarationSyntax } from './syntax.js';
import {
	SchematicSyntaxError,
	type ClassicalGateComponent,
	type DigitalComponent,
	type ElectricalComponent,
	type PassiveComponent,
	type QuantumGateComponent,
	type QuantumSpecialComponent,
	type SchematicColor,
	type SchematicComponent,
	type SchematicConnection,
	type SchematicDocument,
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

const schemaDefaults = (kind: SchematicComponent['kind']): Map<string, string | number> => {
	const map = new Map<string, string | number>();
	for (const opt of SCHEMATIC_COMPONENT_SCHEMAS[kind].options) {
		if ('default' in opt && opt.default !== undefined) map.set(opt.name, opt.default);
	}
	return map;
};

const PASSIVE_SET = new Set<string>(['resistor', 'capacitor', 'inductor']);
const ELECTRICAL_VARIANT_SET = new Set<string>(['source', 'power', 'switch', 'protection', 'amplifier', 'resonator', 'meter', 'load']);
const GATE_SET = new Set<string>(['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor']);
const DIGITAL_SET = new Set<string>(['buffer', 'logic', 'clock', 'flipflop', 'mux', 'encoder', 'decoder', 'register', 'counter', 'adder', 'comparator', 'bus']);
const QGATE_SET = new Set<string>(['qgate', 'xgate', 'ygate', 'zgate', 'sgate', 'sdg', 'tgate', 'tdg', 'sx', 'rx', 'ry', 'rz', 'phase', 'ugate', 'cnot']);
const QMULTI_SET = new Set<string>(['controlled', 'cz', 'cphase', 'toffoli', 'swap']);
const QSPECIAL_SET = new Set<string>(['control', 'controlled', 'cz', 'cphase', 'toffoli', 'swap', 'barrier', 'delay', 'classical-register']);
const UML_CLASS_SET = new Set<string>(['class', 'interface', 'enumeration', 'datatype', 'object']);
const UML_SIZED_SET = new Set<string>([
	'usecase', 'lifeline', 'note', 'package', 'component', 'artifact', 'node', 'device',
	'execution', 'system', 'action', 'object-node', 'partition', 'activation', 'fragment', 'interaction', 'region'
]);

/** Format one parsed component into a canonical `schemd` declaration line. */
export function formatComponentDeclaration(component: SchematicComponent): string {
	const defaults = schemaDefaults(component.kind);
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
		push('type', (component as PassiveComponent).passiveType);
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
		push('standard', g.standard);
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
	} else if (UML_CLASS_SET.has(k)) {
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
	} else if (UML_SIZED_SET.has(k)) {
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
	else if (connection.relation !== undefined && ['dependency', 'realization', 'return', 'include', 'extend'].includes(connection.relation)) {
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

/** Serialize a validated {@link SchematicDocument} to canonical, newline-terminated `schemd` DSL. */
export function formatSchematicDocument(document: SchematicDocument): string {
	const comps = document.components.map(formatComponentDeclaration);
	const conns = document.connections.map(formatConnectionDeclaration);
	const blocks = [comps.join('\n'), conns.join('\n')].filter((b) => b.length > 0);
	return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`;
}

/** Options controlling which declarations {@link materializePlacements} rewrites. */
export interface MaterializePlacementsOptions {
	/** When `true`, relative placements (`right-of`, `aligned-y`, …) are frozen to `at (x, y)` too. Default: `false`. */
	readonly includeRelative?: boolean;
}

const isSubcircuitOpen = (trimmed: string): boolean => /^subcircuit\s+[A-Za-z][A-Za-z0-9_-]*\b.*\{\s*$/.test(trimmed);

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
	let inSubcircuit = false;

	for (let i = 0; i < lines.length; i += 1) {
		const raw = lines[i]!;
		const indentLen = raw.length - raw.trimStart().length;
		const trimmed = raw.slice(indentLen).trimEnd();
		if (inSubcircuit) {
			if (trimmed === '}') inSubcircuit = false;
			continue;
		}
		if (isSubcircuitOpen(trimmed)) {
			inSubcircuit = true;
			continue;
		}
		const decl = scanDeclaration(trimmed, false);
		if (decl === undefined || decl.form === 'connection' || decl.form === 'absolute') continue;
		if (decl.form === 'relative' && !includeRelative) continue;
		const placed = byId.get(decl.id.text);
		if (placed === undefined) continue;
		const indent = raw.slice(0, indentLen);
		const label = decl.label === undefined ? '' : ` "${decl.label.text}"`;
		lines[i] = `${indent}${decl.kind.text}:${decl.id.text}${label} at (${formatSchematicNumber(placed.resolved.x)}, ${formatSchematicNumber(placed.resolved.y)}) ${decl.tail.text}`;
	}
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
	let inSub = false;
	for (let i = 0; i < lines.length; i += 1) {
		const trimmed = lines[i]!.trim();
		if (inSub) {
			if (trimmed === '}') inSub = false;
			continue;
		}
		if (isSubcircuitOpen(trimmed)) {
			inSub = true;
			continue;
		}
		const decl = scanDeclaration(trimmed, false);
		if (decl !== undefined && decl.form !== 'connection' && decl.id.text === id) return i;
	}
	return -1;
};

const renderOptionMap = (attrs: ReadonlyMap<string, string>): string => {
	if (attrs.size === 0) return '';
	return ` [${[...attrs.entries()].map(([k, v]) => `${k}=${formatAttrValue(v)}`).join(' ')}]`;
};

const insertBeforeConnections = (lines: string[], declaration: string): void => {
	let inSub = false;
	for (let i = 0; i < lines.length; i += 1) {
		const trimmed = lines[i]!.trim();
		if (inSub) {
			if (trimmed === '}') inSub = false;
			continue;
		}
		if (isSubcircuitOpen(trimmed)) {
			inSub = true;
			continue;
		}
		const decl = scanDeclaration(trimmed, false);
		if (decl?.form === 'connection') {
			const pos = i > 0 && lines[i - 1]!.trim() === '' ? i - 1 : i;
			lines.splice(pos, 0, declaration);
			return;
		}
	}
	lines.push(declaration);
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
				if (findComponentLine(lines, edit.id) >= 0) {
					throw new SchematicSyntaxError(`Duplicate component ID ${edit.id}.`, undefined, undefined, 'reference');
				}
				const label = edit.label === undefined || edit.label === '' ? '' : ` "${edit.label}"`;
				const pos = edit.at === undefined ? '' : ` at (${formatSchematicNumber(edit.at.x)}, ${formatSchematicNumber(edit.at.y)})`;
				const optEntries = edit.options === undefined ? [] : Object.entries(edit.options);
				const opts = optEntries.length === 0 ? '' : ` [${optEntries.map(([k, v]) => `${k}=${formatAttrValue(String(v))}`).join(' ')}]`;
				insertBeforeConnections(lines, `${edit.kind}:${edit.id}${label}${pos} ${edit.color}${opts}`);
				break;
			}
			case 'remove-component': {
				const idx = findComponentLine(lines, edit.id);
				if (idx < 0) throw new SchematicSyntaxError(`Unknown component ${edit.id}.`, undefined, undefined, 'reference');
				lines.splice(idx, 1);
				if (edit.removeConnections !== false) {
					for (let i = lines.length - 1; i >= 0; i -= 1) {
						const decl = scanDeclaration(lines[i]!.trim(), false);
						if (decl?.form === 'connection' && (decl.fromId.text === edit.id || decl.toId.text === edit.id)) {
							lines.splice(i, 1);
						}
					}
				}
				break;
			}
			case 'move-component': {
				const idx = findComponentLine(lines, edit.id);
				if (idx < 0) throw new SchematicSyntaxError(`Unknown component ${edit.id}.`, undefined, undefined, 'reference');
				const raw = lines[idx]!;
				const indent = raw.slice(0, raw.length - raw.trimStart().length);
				const decl = scanDeclaration(raw.trim(), false) as Exclude<DeclarationSyntax, { form: 'connection' }>;
				const label = decl.label !== undefined ? ` "${decl.label.text}"` : '';
				lines[idx] = `${indent}${decl.kind.text}:${edit.id}${label} at (${formatSchematicNumber(edit.x)}, ${formatSchematicNumber(edit.y)}) ${decl.tail.text}`;
				break;
			}
			case 'set-label': {
				const idx = findComponentLine(lines, edit.id);
				if (idx < 0) throw new SchematicSyntaxError(`Unknown component ${edit.id}.`, undefined, undefined, 'reference');
				const raw = lines[idx]!;
				const indentLen = raw.length - raw.trimStart().length;
				const trimmed = raw.slice(indentLen).trimEnd();
				const decl = scanDeclaration(trimmed, true) as Exclude<DeclarationSyntax, { form: 'connection' }>;
				const headEnd = decl.id.end;
				const afterLabel = decl.label !== undefined ? decl.label.end + 1 : headEnd;
				const nextLabel = edit.label === undefined || edit.label === '' ? '' : ` "${edit.label}"`;
				lines[idx] = `${raw.slice(0, indentLen)}${trimmed.slice(0, headEnd)}${nextLabel}${trimmed.slice(afterLabel)}`;
				break;
			}
			case 'set-option': {
				const idx = findComponentLine(lines, edit.id);
				if (idx < 0) throw new SchematicSyntaxError(`Unknown component ${edit.id}.`, undefined, undefined, 'reference');
				const raw = lines[idx]!;
				const indentLen = raw.length - raw.trimStart().length;
				const trimmed = raw.slice(indentLen).trimEnd();
				const decl = scanDeclaration(trimmed, true)!;
				const tail = splitDeclarationTail(decl.tail.text, idx + 1, true);
				const attrs = new Map(parseAttributes(tail.options, idx + 1));
				if (edit.value === undefined) attrs.delete(edit.key);
				else attrs.set(edit.key, String(edit.value));
				lines[idx] = `${raw.slice(0, indentLen)}${trimmed.slice(0, decl.tail.start)}${tail.color}${renderOptionMap(attrs)}`;
				break;
			}
			case 'add-connection': {
				const optPart = edit.options === undefined || edit.options.length === 0 ? '' : ` [${edit.options.join(' ')}]`;
				lines.push(`${edit.from} -> ${edit.to} ${edit.color}${optPart}`);
				break;
			}
			case 'remove-connection': {
				const idx = lines.findIndex((line) => {
					const decl = scanDeclaration(line.trim(), false);
					return decl?.form === 'connection' && `${decl.fromId.text}.${decl.fromPort.text}` === edit.from && `${decl.toId.text}.${decl.toPort.text}` === edit.to;
				});
				if (idx < 0) {
					throw new SchematicSyntaxError(`Unknown connection ${edit.from} -> ${edit.to}.`, undefined, undefined, 'reference');
				}
				lines.splice(idx, 1);
				break;
			}
		}
	}

	if (lines.length === 0) return '';
	return `${lines.join('\n')}${trailingNewline ? '\n' : ''}`;
}
