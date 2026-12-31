import { fromMilli, toMilli } from './geom.js';
import { escapeXml } from './xml.js';

export type MathLabelSegmentKind = 'text' | 'subscript' | 'superscript';

export interface MathLabelSegment {
	readonly kind: MathLabelSegmentKind;
	readonly value: string;
	readonly fontScale?: number;
	readonly baselineShiftEm?: number;
}

interface MutableSeg {
	kind: MathLabelSegmentKind;
	value: string;
	fontScale?: number;
	baselineShiftEm?: number;
}

const MATH_SYMBOLS: Record<string, string> = {};
for (
	let g = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho varsigma sigma tau upsilon phi chi psi omega'.split(' '),
		i = 0;
	i < g.length;
	i += 1
) {
	const name = g[i]!;
	MATH_SYMBOLS[name] = String.fromCharCode(0x3b1 + i);
	if (i !== 17) MATH_SYMBOLS[name[0]!.toUpperCase() + name.slice(1)] = String.fromCharCode(0x391 + i);
}
for (
	let p =
		'varepsilon ε varphi φ ohm Ω cdot · times × div ÷ pm ± mp ∓ sqrt √ infty ∞ circ ∘ degree ° le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ approx ≈ propto ∝ equiv ≡ sim ∼ langle ⟨ rangle ⟩ oplus ⊕ otimes ⊗ dagger † angle ∠ parallel ∥ perp ⊥ partial ∂ nabla ∇ sum ∑ int ∫ prod ∏ neg ¬ land ∧ lor ∨ hbar ℏ ell ℓ to → rightarrow → leftarrow ← leftrightarrow ↔ Rightarrow ⇒ dots … ldots …'.split(
			' '
		),
		i = 0;
	i < p.length;
	i += 2
) {
	MATH_SYMBOLS[p[i]!] = p[i + 1]!;
}
Object.freeze(MATH_SYMBOLS);
export { MATH_SYMBOLS };

const PARSE_CACHE_LIMIT = 1024;
const parsed = new Map<string, readonly MathLabelSegment[]>();

function commandAt(value: string, index: number): { readonly text: string; readonly end: number } {
	const next = value[index + 1];
	if (next !== undefined && '\\{}_^'.includes(next)) return { text: next, end: index + 2 };
	if (next === ',' || next === ';' || next === ':' || next === ' ') return { text: ' ', end: index + 2 };
	let end = index + 1;
	while (end < value.length) {
		const code = value.charCodeAt(end);
		if (!((code >= 65 && code <= 90) || (code >= 97 && code <= 122))) break;
		end += 1;
	}
	if (end === index + 1) return { text: '\\', end };
	const cmd = value.slice(index + 1, end);
	if (cmd === 'text' || cmd === 'mathrm' || cmd === 'rm') return { text: '', end };
	return { text: MATH_SYMBOLS[cmd] ?? `\\${cmd}`, end };
}

const defaultShift = (kind: MathLabelSegmentKind): number => (kind === 'subscript' ? 0.35 : kind === 'superscript' ? -0.55 : 0);
const segScale = (seg: { readonly kind: MathLabelSegmentKind; readonly fontScale?: number }): number => seg.fontScale ?? (seg.kind === 'text' ? 1 : 0.7);

function appendSegment(segments: MutableSeg[], kind: MathLabelSegmentKind, value: string, fontScale: number, baselineShiftEm: number): void {
	const prev = segments.at(-1);
	if (
		prev !== undefined &&
		prev.kind === kind &&
		segScale(prev) === fontScale &&
		(prev.baselineShiftEm ?? defaultShift(kind)) === baselineShiftEm
	) {
		prev.value += value;
		return;
	}
	const nested = fontScale !== (kind === 'text' ? 1 : 0.7) || baselineShiftEm !== defaultShift(kind);
	segments.push(nested ? { kind, value, fontScale, baselineShiftEm } : { kind, value });
}

export function parseMathLabel(value: string): readonly MathLabelSegment[] {
	const cached = parsed.get(value);
	if (cached !== undefined) return cached;
	const segments: MutableSeg[] = [];
	if (!SPECIAL_MATH.test(value)) {
		if (value !== '') segments.push({ kind: 'text', value });
	} else {
		const braceStack: number[] = [];
		const braces = new Map<number, number>();
		for (let i = 0; i < value.length; i += 1) {
			const ch = value[i];
			if (ch === '\\') i += 1;
			else if (ch === '{') braceStack.push(i);
			else if (ch === '}') {
				const open = braceStack.pop();
				if (open !== undefined) {
					braces.set(open, i);
					braces.set(i, -1);
				}
			}
		}
		const contexts: { end: number; kind: MathLabelSegmentKind; fontScale: number; baselineShiftEm: number }[] = [
			{ end: value.length, kind: 'text', fontScale: 1, baselineShiftEm: 0 }
		];
		let i = 0;
		while (i < value.length) {
			const ctx = contexts[contexts.length - 1]!;
			if (i === ctx.end) {
				contexts.pop();
				i += 1;
				continue;
			}
			if (braces.has(i)) {
				i += 1;
				continue;
			}
			const ch = value[i]!;
			if ((ch === '_' || ch === '^') && i + 1 < value.length) {
				const kind: MathLabelSegmentKind = ch === '_' ? 'subscript' : 'superscript';
				const fontScale = ctx.fontScale * 0.7;
				const baselineShiftEm = ctx.baselineShiftEm + (ch === '_' ? 0.35 : -0.55) * ctx.fontScale;
				let next = i + 1;
				let t = '';
				if (value[next] === '\\') ({ text: t, end: next } = commandAt(value, next));
				if (t === '' && value[next] === '{') {
					const close = braces.get(next);
					if (close !== undefined) {
						contexts.push({ end: close, kind, fontScale, baselineShiftEm });
						i = next + 1;
						continue;
					}
					if (next === i + 1) {
						appendSegment(segments, ctx.kind, ch, ctx.fontScale, ctx.baselineShiftEm);
						i += 1;
						continue;
					}
				}
				if (next === i + 1) {
					t = String.fromCodePoint(value.codePointAt(next)!);
					next += t.length;
				}
				if (t !== '') appendSegment(segments, kind, t, fontScale, baselineShiftEm);
				i = next;
				continue;
			}
			if (ch === '\\') {
				const cmd = commandAt(value, i);
				if (cmd.text !== '') appendSegment(segments, ctx.kind, cmd.text, ctx.fontScale, ctx.baselineShiftEm);
				i = cmd.end;
				continue;
			}
			const s = String.fromCodePoint(value.codePointAt(i)!);
			appendSegment(segments, ctx.kind, s, ctx.fontScale, ctx.baselineShiftEm);
			i += s.length;
		}
	}
	const frozen = Object.freeze(segments.map((s) => Object.freeze(s)));
	if (parsed.size >= PARSE_CACHE_LIMIT) parsed.clear();
	parsed.set(value, frozen);
	return frozen;
}

export function mathLabelText(value: string): string {
	return parseMathLabel(value).map((s) => s.value).join('');
}

/** The deepest subscript in units of `em`, or the highest superscript when `em` is negative. */
export const mathLabelShift = (value: string, em: number): number =>
	Math.max(0, ...parseMathLabel(value).map((s) => em * (s.baselineShiftEm ?? defaultShift(s.kind))));

export function mathLabelGlyphLength(value: string): number {
	let n = 0;
	for (const _ of mathLabelText(value)) n += 1;
	return n;
}

export const MATH_LABEL_FONT_FAMILY = "Arial, Helvetica, 'Liberation Sans', Arimo, sans-serif";

/* Printable ASCII (32..126) Arial advances in hundredths of an em, stored as charCode - 24. */
const ASCII_ADV = '44<PPq[+99?R4944PPPPPPPPPP44RRRP~[[``[Uf`4J[Pk`f[f`[U`[v[[U444GP9PPJPP4PP..J.kPPPP9J4PJ`JJJ929R';
const SYMBOL_ADVANCE: Record<string, number> = {};
for (
	let s = 'Δ[ΘfΛ[Π`ΣVΦgΨgΩc·9∞_λJτ@φYπ]σVωf°@∘@²9³9→|←|↔|⇒|⊕`⊗`⟨=⟩=—|…|∇_∑_∏_∫4∝_∠d∥@⊥\\', i = 0;
	i < s.length;
	i += 2
) {
	SYMBOL_ADVANCE[s[i]!] = s.charCodeAt(i + 1) - 24;
}
const BOLD_FACTOR = 1.043;
const SPECIAL_MATH = /[\\_^}{]/;

const inRanges = (cp: number, r: readonly number[]): boolean => {
	for (let i = 0; i < r.length; i += 2) if (cp >= r[i]! && cp <= r[i + 1]!) return true;
	return false;
};
const ZERO_WIDTH = [0x300, 0x36f, 0x1ab0, 0x1aff, 0x1dc0, 0x1dff, 0xfe00, 0xfe0f, 0xfe20, 0xfe2f, 0x200d, 0x200d];
const WIDE_CHAR = [0x1100, 0x115f, 0x2329, 0x232a, 0x2e80, 0xa4cf, 0xac00, 0xd7a3, 0xf900, 0xfaff, 0xfe10, 0xfe6f, 0xff00, 0xff60, 0x1f300, 0x1faff];

function advance(ch: string, cp: number): number {
	const sym = SYMBOL_ADVANCE[ch];
	if (sym !== undefined) return sym / 100;
	if (inRanges(cp, ZERO_WIDTH)) return 0;
	if (inRanges(cp, WIDE_CHAR)) return 1;
	const base = ch.normalize('NFD').charCodeAt(0);
	return base >= 32 && base < 127 ? (ASCII_ADV.charCodeAt(base - 32) - 24) / 100 : 0.56;
}

function measure(text: string): number {
	let sum = 0;
	let ascii = 0;
	for (let i = 0; i < text.length; ) {
		const cp = text.charCodeAt(i);
		if (cp >= 32 && cp < 127) {
			ascii += ASCII_ADV.charCodeAt(cp - 32) - 24;
			i += 1;
		} else {
			const full = text.codePointAt(i)!;
			const step = full > 0xffff ? 2 : 1;
			sum += advance(text.slice(i, i + step), full);
			i += step;
		}
	}
	return sum + ascii / 100;
}

export function mathLabelTextWidthAt(value: string, fontSize: number, bold = false): number {
	let em = 0;
	if (!SPECIAL_MATH.test(value)) {
		em = measure(value);
	} else {
		for (const seg of parseMathLabel(value)) em += measure(seg.value) * segScale(seg);
	}
	return fromMilli(toMilli(em * fontSize * (bold ? BOLD_FACTOR : 1)));
}

export function mathLabelTextWidth(value: string, cellAdvance = 7): number {
	return mathLabelTextWidthAt(value, (cellAdvance * 12) / 7);
}

export function renderMathLabelTspans(value: string): string {
	if (!SPECIAL_MATH.test(value)) return escapeXml(value);
	const segments = parseMathLabel(value);
	if (segments.length === 1 && segments[0]!.kind === 'text' && segments[0]!.value === value) return escapeXml(value);
	let prevShift = 0;
	let markup = '';
	for (const seg of segments) {
		const shift = seg.baselineShiftEm ?? defaultShift(seg.kind);
		const scale = segScale(seg);
		markup += `<tspan dy="${Number(((shift - prevShift) / scale).toFixed(4))}em" font-size="${Number((scale * 100).toFixed(2))}%">${escapeXml(seg.value)}</tspan>`;
		prevShift = shift;
	}
	if (prevShift !== 0) markup += `<tspan dy="${Number((-prevShift).toFixed(4))}em" font-size="100%"></tspan>`;
	return markup;
}
