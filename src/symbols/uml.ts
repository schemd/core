import { fail } from '../limits.js';
import { toMilli } from '../geom.js';
import { mathLabelTextWidthAt, renderMathLabelTspans } from '../math-label.js';
import {
	UML_COMPONENT_KINDS,
	type UmlActorComponent,
	type UmlClassComponent,
	type UmlComponent,
	type UmlPseudostateComponent,
	type UmlSizedComponent,
	type UmlStateComponent
} from '../types.js';
import { byName, C, enumOption, mapKinds, only, P, R, T, u, type CommonFields, type KindDef, type LocalPort } from './common.js';

const ROW = 16;

function rows(value: string | undefined, name: string, line: number): readonly string[] {
	if (value === undefined || value.trim() === '') return [];
	const list = value.split(';').map((r) => r.trim());
	if (list.length > 64) fail(`${name} supports at most 64 rows.`, line);
	for (const r of list) {
		if (r === '' || r.length > 256) fail(`${name} rows must contain 1 through 256 characters.`, line);
	}
	return list;
}

function dimension(value: string | undefined, fallback: number, name: string, line: number): number {
	if (value === undefined) return fallback;
	const v = Number(value);
	if (!/^\d+(?:\.\d+)?$/.test(value) || v < 24 || v > 2048) fail(`${name} must be a finite number from 24 through 2048.`, line);
	return v;
}

function widest(title: string, list: readonly string[], stereotype?: string): number {
	let v = mathLabelTextWidthAt(title, 13, true);
	if (stereotype !== undefined) v = Math.max(v, mathLabelTextWidthAt(`«${stereotype}»`, 11));
	for (const r of list) v = Math.max(v, mathLabelTextWidthAt(r, 12));
	return v;
}

const CLASS_KINDS = new Set('class interface enumeration datatype object'.split(' '));
const SIZED_KINDS = new Set(
	'usecase lifeline note package component artifact node device execution system action object-node partition activation fragment interaction region'.split(' ')
);
const SMALL: Readonly<Record<string, readonly [number, number]>> = {
	actor: [24, 50], decision: [18, 18], merge: [18, 18], choice: [18, 18], fork: [38, 5], join: [38, 5],
	'send-signal': [22, 15], 'receive-signal': [22, 15]
};

function half(c: UmlComponent): readonly [number, number] {
	if ('bodyWidth' in c) return [toMilli(c.bodyWidth / 2), toMilli(c.bodyHeight / 2)];
	const s = SMALL[c.kind];
	return s === undefined ? [12_000, 12_000] : [s[0] * 1000, s[1] * 1000];
}

function sides(c: UmlComponent): LocalPort[] {
	const [w, h] = half(c);
	return [
		{ id: 'left', x: -w, y: 0, nx: -1, ny: 0 },
		{ id: 'right', x: w, y: 0, nx: 1, ny: 0 },
		{ id: 'top', x: 0, y: -h, nx: 0, ny: -1 },
		{ id: 'bottom', x: 0, y: h, nx: 0, ny: 1 }
	];
}

const labelText = (c: UmlComponent, y = '4', sz = 12, post = '') => T('schematic-uml-text', 0, y, sz, renderMathLabelTspans(c.label), ' text-anchor="middle"', post);
const rowLines = (list: readonly string[], x: number, y0: number) =>
	list.map((v, i) => T('schematic-uml-text schematic-uml-row', u(x), u(y0 + i * ROW), 12, renderMathLabelTspans(v))).join('');

function boxedShape(c: UmlClassComponent | UmlStateComponent | UmlSizedComponent, p: string): string {
	const l = -c.bodyWidth / 2;
	const t = -c.bodyHeight / 2;
	const r = -l;
	const b = -t;
	const ul = u(l);
	const ut = u(t);
	const ur = u(r);
	const ub = u(b);
	const box = (extra = '', rx?: number) => R(`${p}${extra}`, ul, ut, u(c.bodyWidth), u(c.bodyHeight), rx);
	if (CLASS_KINDS.has(c.kind)) {
		const cl = c as UmlClassComponent;
		const attrY = t + 36 + (cl.stereotype === undefined ? 0 : 14);
		const opY = attrY + Math.max(24, cl.attributes.length * ROW + 8);
		const stereo = cl.stereotype === undefined ? '' : T('schematic-uml-text schematic-uml-stereotype', 0, u(t + 13), 11, `«${renderMathLabelTspans(cl.stereotype)}»`, ' text-anchor="middle"');
		return (
			box('', 2) +
			P(p, `M ${ul} ${u(attrY)} H ${ur} M ${ul} ${u(opY)} H ${ur}`) +
			stereo +
			labelText(cl, u(t + (cl.stereotype === undefined ? 23 : 32)), 13, ' font-weight="600"') +
			rowLines(cl.attributes, l + 8, attrY + 17) +
			rowLines(cl.operations, l + 8, opY + 17)
		);
	}
	if (c.kind === 'state') {
		const sep = t + 32;
		return (
			box('', 10) +
			(c.details.length === 0 ? '' : P(p, `M ${ul} ${u(sep)} H ${ur}`)) +
			labelText(c, u(t + 21), 13, ' font-weight="600"') +
			rowLines(c.details, l + 8, sep + 17)
		);
	}
	switch (c.kind) {
		case 'usecase': return `<ellipse ${p} cx="0" cy="0" rx="${ur}" ry="${ub}" />${labelText(c, '4', 13)}`;
		case 'lifeline': return R(p, ul, ut, u(c.bodyWidth), 32, 2) + labelText(c, u(t + 21)) + `<path ${p} stroke-dasharray="6 5" d="M 0 ${u(t + 32)} V ${ub}" />`;
		case 'note': return P(p, `M ${ul} ${ut} H ${u(r - 14)} L ${ur} ${u(t + 14)} V ${ub} H ${ul} Z M ${u(r - 14)} ${ut} V ${u(t + 14)} H ${ur}`) + labelText(c);
		case 'package': return P(p, `M ${ul} ${u(t + 12)} V ${ub} H ${ur} V ${ut} H ${u(l + Math.min(54, r))} L ${u(l + Math.min(64, r + 10))} ${u(t + 12)} Z`) + labelText(c, '4', 13);
		case 'activation': return box();
		case 'fragment':
		case 'interaction':
			return box() + P(p, `M ${ul} ${u(t + 20)} H ${u(l + 58)} L ${u(l + 68)} ${u(t + 10)} V ${ut}`) + T('schematic-uml-text', u(l + 6), u(t + 14), 11, c.kind === 'interaction' ? 'ref' : 'alt') + labelText(c);
		default: {
			const icon =
				c.kind === 'component' ? P(p, `M ${u(r - 22)} ${u(t + 10)} h 14 v 10 h -14 z M ${u(r - 22)} ${u(t + 25)} h 14 v 10 h -14 z`)
				: c.kind === 'artifact' ? P(p, `M ${u(r - 16)} ${ut} v 16 h 16`)
				: c.kind === 'node' || c.kind === 'device' || c.kind === 'execution' ? P(p, `M ${ul} ${u(t + 10)} l 12 -10 h ${u(c.bodyWidth)} l -12 10 M ${ur} ${ut} v ${u(c.bodyHeight - 10)} l -12 10`)
				: c.kind === 'partition' ? P(p, `M ${u(l + 28)} ${ut} V ${ub}`)
				: '';
			return box(c.kind === 'region' ? ' stroke-dasharray="6 4"' : '', c.kind === 'action' ? 10 : 1) + icon + labelText(c);
		}
	}
}

const xPath = (d: number) => `M ${-d} ${-d} L ${d} ${d} M ${d} ${-d} L ${-d} ${d}`;

function smallShape(c: UmlActorComponent | UmlPseudostateComponent, p: string, np: string): string {
	switch (c.kind) {
		case 'actor': return C(p, 0, -28, 9) + P(p, 'M 0 -19 V 12 M -20 -5 H 20 M 0 12 L -17 37 M 0 12 L 17 37') + labelText(c, '49');
		case 'provided-interface':
		case 'entry': return C(p, 0, 0, 10);
		case 'exit': return C(p, 0, 0, 10) + P(p, xPath(6));
		case 'required-interface': return P(p, 'M 0 -10 A 10 10 0 0 0 0 10');
		case 'component-port': return R(p, -7, -7, 14, 14);
		case 'decision':
		case 'merge':
		case 'choice': return P(p, 'M 0 -17 L 17 0 0 17 -17 0 Z');
		case 'fork':
		case 'join': return R(np, -38, -4, 76, 8, 1);
		case 'activity-final':
		case 'final': return C(p, 0, 0, 11) + C(np, 0, 0, 6);
		case 'flow-final': return C(p, 0, 0, 11) + P(p, xPath(7));
		case 'send-signal': return P(p, 'M -21 -14 H 5 L 21 0 5 14 H -21 Z');
		case 'receive-signal': return P(p, 'M -21 -14 H 21 L 5 0 21 14 H -21 Z');
		case 'destruction': return P(p, xPath(10));
		case 'terminate': return P(p, xPath(9));
		case 'gate':
		case 'found':
		case 'lost': return C(c.kind === 'lost' ? p : np, 0, 0, 5);
		case 'state-junction': return C(np, 0, 0, 7);
		case 'history': return C(p, 0, 0, 11) + T('schematic-uml-text', 0, 4, 11, c.variant === 'deep' ? 'H*' : 'H', ' text-anchor="middle"');
		case 'initial': return C(np, 0, 0, 10);
	}
}

const uml: KindDef<UmlComponent> = {
	parse(common: CommonFields, options, line): UmlComponent {
		const kind = common.kind;
		const dim = (base: number, name = 'width') => Math.max(base, dimension(options.get(name), base, name, line));
		if (CLASS_KINDS.has(kind)) {
			only(options, 'attributes operations stereotype width', line);
			const attributes = rows(options.get('attributes'), 'attributes', line);
			const operations = rows(options.get('operations'), 'operations', line);
			const stereotype = options.get('stereotype') ?? (kind === 'interface' || kind === 'enumeration' || kind === 'datatype' ? kind : undefined);
			if (stereotype !== undefined && (stereotype === '' || stereotype.length > 128)) fail('stereotype must contain 1 through 128 characters.', line);
			const comp = {
				...common,
				attributes,
				operations,
				bodyWidth: dim(Math.max(120, widest(common.label, [...attributes, ...operations], stereotype) + 24)),
				bodyHeight: 36 + Math.max(24, attributes.length * ROW + 8) + Math.max(24, operations.length * ROW + 8) + (stereotype === undefined ? 0 : 14)
			} as UmlClassComponent;
			if (stereotype !== undefined) comp.stereotype = stereotype;
			return comp;
		}
		if (kind === 'state') {
			only(options, 'details width', line);
			const details = rows(options.get('details'), 'details', line);
			return { ...common, details, bodyWidth: dim(Math.max(112, widest(common.label, details) + 28)), bodyHeight: 40 + details.length * ROW } as UmlStateComponent;
		}
		if (kind === 'history') {
			only(options, 'type', line);
			return { ...common, variant: enumOption(options.get('type'), ['shallow', 'deep'] as const, line) } as UmlPseudostateComponent;
		}
		if (SIZED_KINDS.has(kind)) {
			only(options, 'width height', line);
			const dw = Math.max(kind === 'usecase' ? 112 : 96, mathLabelTextWidthAt(common.label, 12) + 28);
			const dh = kind === 'lifeline' ? 180 : kind === 'activation' ? 96 : kind === 'usecase' ? 56 : 64;
			return { ...common, bodyWidth: dim(dw), bodyHeight: dim(dh, 'height') } as UmlSizedComponent;
		}
		only(options, '', line);
		return common as UmlComponent;
	},
	extents: half,
	ports: sides,
	resolve(c, name) {
		const pts = sides(c);
		if (name === 'in' || name === 'out') return { ...pts[name === 'in' ? 0 : 1]!, id: name };
		const exact = byName(pts, name);
		if (exact !== undefined || c.kind !== 'lifeline') return exact;
		const m = /^(left|right)(\d+)$/.exec(name);
		if (m === null) return undefined;
		const off = Number(m[2]);
		if (off > c.bodyHeight) return undefined;
		const [w, h] = half(c);
		return { id: name, x: m[1] === 'left' ? -w : w, y: -h + off * 1000, nx: m[1] === 'left' ? -1 : 1, ny: 0 };
	},
	draw(c, p, np) {
		return 'bodyWidth' in c ? boxedShape(c, p) : smallShape(c, p, np);
	}
};

export const UML_KINDS: Readonly<Record<string, KindDef<never>>> = mapKinds(UML_COMPONENT_KINDS, uml as unknown as KindDef<never>);
