import { contains, inflate, overlaps, segmentEntersRect, spanOf, toMilli, type IPoint, type IRect } from './geom.js';
import {
	bodyRect,
	componentTextLayout,
	connectionLabelRectangle,
	enumerateComponentPorts,
	isUmlComponent,
	type ResolvedComponentText,
	type RoutedConnection
} from './layout.js';
import { fail, MAX_SCHEMATIC_BOUND } from './limits.js';
import { Buckets } from './route.js';
import { escapeXml } from './xml.js';
import {
	SCHEMATIC_DRAWING_PRESETS,
	type SchematicComponent,
	type SchematicDocument,
	type SchematicDrawing,
	type SchematicLabelMode,
	type SchematicLabelPosition,
	type SchematicSheet
} from './types.js';

function range(n: number, min: number, max: number) {
	if (!Number.isFinite(n) || n < min || n > max) fail(`Drawing value must be between ${min} and ${max}.`);
	return n;
}

export function normalizeDrawing(input: SchematicDrawing) {
	if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid drawing options.');
	const {
		preset = 'technical',
		font = preset === 'publication' || preset === 'monochrome' ? 'serif' : 'sans-serif',
		fontSize = preset === 'presentation' ? 18 : 14,
		strokeWidth = preset === 'presentation' ? 2.6 : preset === 'publication' ? 1.4 : 1.8,
		width
	} = input;
	if (!SCHEMATIC_DRAWING_PRESETS.includes(preset) || !['serif', 'sans-serif', 'monospace'].includes(font)) fail('Unknown drawing preset or font.');
	return {
		preset,
		font,
		fontSize: range(fontSize, 10, 22),
		strokeWidth: range(strokeWidth, 0.5, 4),
		width: width === undefined ? undefined : range(width, 1, 16384)
	};
}

type Style = ReturnType<typeof normalizeDrawing>;
type Item = { rect: IRect; a?: IPoint; b?: IPoint };
const point = (p: IPoint) => ({ x: toMilli(p.x), y: toMilli(p.y) });

// Route first. Index fixed ink once, then reserve labels in declaration order.
// All tests use the same integer coordinates as the router. A candidate which
// clears a diagonal's bounding box but touches its stroke still counts.
export function planDrawing(
	document: SchematicDocument,
	routes: readonly RoutedConnection[],
	sheet: SchematicSheet,
	fixed: boolean,
	labels: SchematicLabelMode,
	style: Style
) {
	const index = new Buckets<Item>();
	const reserve = (rect: IRect) => index.add({ rect }, rect);
	for (const c of document.components) reserve(bodyRect(c, 0));
	for (const [i, route] of routes.entries()) {
		const rect = connectionLabelRectangle(document.connections[i]!, route);
		if (rect) reserve({ minX: toMilli(rect.minX), minY: toMilli(rect.minY), maxX: toMilli(rect.maxX), maxY: toMilli(rect.maxY) });
		let a = point(route.points[0]!);
		for (let j = 1; j < route.points.length; j++) {
			const b = point(route.points[j]!);
			const span = spanOf(a, b);
			index.add({ a, b, rect: span }, span);
			a = b;
		}
	}
	const frame = { minX: sheet.x * 1000, minY: sheet.y * 1000, maxX: (sheet.x + sheet.width) * 1000, maxY: (sheet.y + sheet.height) * 1000 };
	const extent = { ...frame };
	const cost = (box: IRect) => {
		if (fixed && !contains(frame, box)) return Infinity;
		let score = 0;
		for (const item of index.query(box)) if (item.a ? segmentEntersRect(item.a, item.b!, box) : overlaps(item.rect, box)) score++;
		return score;
	};
	function place(box: IRect) {
		reserve(box);
		if (!fixed) {
			const b = inflate(box, 16000);
			extent.minX = Math.min(extent.minX, b.minX);
			extent.minY = Math.min(extent.minY, b.minY);
			extent.maxX = Math.max(extent.maxX, b.maxX);
			extent.maxY = Math.max(extent.maxY, b.maxY);
		}
	}
	const size = style.fontSize;
	const small = Math.round(size * 0.76);
	const layouts = new Map<string, ResolvedComponentText>();
	const notes = new Map<string, string>();
	function arrange(c: SchematicComponent, positions: SchematicLabelPosition[]) {
		let best = Infinity;
		let boxes: IRect[] = [];
		for (const labelPos of positions) {
			const t = componentTextLayout({ ...c, labelPos }, labels);
			if (!t.id && !t.lb) return;
			const shift = Math.max(0, size - 14);
			const dy = t.dy + (t.dy > 0 ? shift : -shift) - (t.id && t.lb && labelPos === 'top' ? shift : 0);
			const ly = t.ly + (t.ly > 0 ? shift : -shift) + (t.id && t.lb && labelPos === 'bottom' ? shift : 0);
			const rows: IRect[] = [];
			function row(y: number, w: number, h: number) {
				const width = (w * h) / 12;
				const x = c.x + t.x - (t.a === 'start' ? 0 : t.a === 'end' ? width : width / 2);
				rows.push({ minX: toMilli(x - 3), minY: toMilli(c.y + y - h), maxX: toMilli(x + width + 3), maxY: toMilli(c.y + y + h * 0.35) });
			}
			if (t.id) row(dy, t.iw, small);
			if (t.lb) row(ly, t.lw, size);
			const score = rows.reduce((n, r) => n + cost(r), 0);
			if (score < best) {
				best = score;
				layouts.set(c.id, { ...t, dy, ly });
				boxes = rows;
				if (!score) break;
			}
		}
		if (best === Infinity) fail(`${c.id} drawing label exceeds the sheet. Use auto bounds or reduce the font size.`, c.line);
		boxes.forEach(place);
	}
	const pending: SchematicComponent[] = [];
	for (const c of document.components) {
		if (isUmlComponent(c)) continue;
		const pos = c.labelPos ?? 'auto';
		if (pos !== 'auto' || c.kind === 'junction') arrange(c, [pos]);
		else pending.push(c);
	}
	for (const c of pending) {
		const vertical = 'orientation' in c && (c.orientation === 'up' || c.orientation === 'down');
		const sides: SchematicLabelPosition[] = c.x < sheet.x + sheet.width / 2 ? ['left', 'right'] : ['right', 'left'];
		const ends: SchematicLabelPosition[] = c.y <= sheet.y + sheet.height / 2 ? ['top', 'bottom'] : ['bottom', 'top'];
		arrange(c, vertical ? [...sides, ...ends] : [...ends, ...sides]);
	}
	if (style.preset === 'educational')
		for (const c of document.components) {
			if (isUmlComponent(c) || c.kind === 'junction') continue;
			const ports = enumerateComponentPorts(c);
			if (ports.length > 4) continue;
			let marks = '';
			for (const { point: p, id, normal: n } of ports) {
				const name = id === 'positive' ? '+ positive' : id === 'negative' ? '- negative' : id;
				const label =
					c.kind === 'source' && c.variant?.endsWith('-ac') && id === 'positive' ? (c.variant === 'current-ac' ? 'AC current' : 'AC voltage') + ' ' + name : name;
				const w = label.length * 6 + 4;
				for (const sign of [1, -1]) {
					const x = p.x + (n.x ? n.x * (w / 2 + 3) : sign * (w / 2 + 6)),
						y = p.y + (n.x ? sign * 11 : n.y * 9);
					const box = { minX: toMilli(x - w / 2), minY: toMilli(y - 6), maxX: toMilli(x + w / 2), maxY: toMilli(y + 6) };
					if (cost(box)) continue;
					place(box);
					marks += `<text x="${x - c.x}" y="${y - c.y + 3}">${escapeXml(label)}</text>`;
					break;
				}
			}
			notes.set(c.id, `<g class="schematic-annotations" text-anchor="middle" font-size="10" fill="currentColor" stroke="none">${marks}</g>`);
		}
	const x = Math.floor(extent.minX / 1000),
		y = Math.floor(extent.minY / 1000);
	const width = Math.ceil(extent.maxX / 1000) - x,
		height = Math.ceil(extent.maxY / 1000) - y;
	if (Math.max(width, height) > MAX_SCHEMATIC_BOUND) fail('Drawing labels exceed maximum sheet size.');
	return { layouts, notes, small, sheet: { x, y, width, height } };
}
