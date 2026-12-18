import { normalizeDrawing } from './drawing.js';
import { fail, normalizeSchematicFence, type SchematicResolvedLimits } from './limits.js';
import { parseSchematicColor } from './syntax.js';
import {
	SCHEMATIC_PALETTES,
	SCHEMD_OUTPUT_MODES,
	SCHEMD_SEMANTIC_HOOKS,
	type SchematicBounds,
	type SchematicLabelMode,
	type SchematicPalettePreset,
	type SchematicSemanticHook,
	type SchemdOutputMode
} from './types.js';

const PAL_KEYS = 'surface ink amber blue cyan purple slate emerald rose'.split(' ');
const mkPal = (vals: string): Readonly<Record<string, string>> => {
	const out = Object.create(null) as Record<string, string>;
	const list = vals.split(' ');
	for (let i = 0; i < PAL_KEYS.length; i += 1) out[PAL_KEYS[i]!] = list[i]!;
	return out;
};
const BUILTIN_PALETTES: Readonly<Record<SchematicPalettePreset, Readonly<Record<string, string>>>> = {
	light: mkPal('#faf8f4 #18181b #b45309 #1d4ed8 #0e7490 #6d28d9 #475569 #166534 #be123c'),
	dark: mkPal('#12171d #dbe4ec #f2b558 #7aa8ff #57d7c4 #b490f5 #93a4b4 #63d98a #fb7185')
};

interface NormalizedRenderOptions {
	drawing: ReturnType<typeof normalizeDrawing> | undefined;
	bounds: SchematicBounds | 'auto';
	title: string;
	labels: SchematicLabelMode;
	idPrefix: string | undefined;
	mode: SchemdOutputMode;
	semanticHookMask: number;
	standalone: boolean;
	description: string | undefined;
	resolvedPalette: Readonly<Record<string, string>> | undefined;
	limits: SchematicResolvedLimits;
}

export function normalizeRenderOptions(value: unknown): NormalizedRenderOptions {
	const base = normalizeSchematicFence(value, 'Render');
	const c = value as Record<string, unknown>;
	if (c.render !== undefined) fail('Only compileSchematic accepts render.', undefined, undefined, 'option');
	const checkStr = (v: unknown, name: string, max: number): string | undefined => {
		if (v !== undefined && (typeof v !== 'string' || v.length > max)) {
			fail(`Render ${name} must be a string of at most ${max} characters.`);
		}
		return v;
	};
	const idPrefix = checkStr(c.idPrefix, 'idPrefix', 128);
	const mode = c.mode;
	if (mode !== undefined && !(SCHEMD_OUTPUT_MODES as readonly unknown[]).includes(mode)) {
		fail('Render mode must be one of: default, embedded-css, or full.');
	}
	let mask = 7;
	const rawHooks = c.semanticHooks;
	if (rawHooks !== undefined) {
		if (!Array.isArray(rawHooks)) fail('Render semanticHooks must be an array.');
		mask = 0;
		for (const hook of rawHooks) {
			const idx = SCHEMD_SEMANTIC_HOOKS.indexOf(hook as SchematicSemanticHook);
			if (idx < 0) fail('Render semanticHooks may contain only: nodes, ports, or wires.');
			mask |= 1 << idx;
		}
	}
	const standalone = c.standalone;
	if (standalone !== undefined && typeof standalone !== 'boolean') {
		fail('Render standalone must be a boolean.');
	}
	const description = checkStr(c.description, 'description', 2048);
	let resolvedPalette: Readonly<Record<string, string>> | undefined;
	const rawPalette = c.palette;
	if (rawPalette !== undefined) {
		if (typeof rawPalette === 'string' && (SCHEMATIC_PALETTES as readonly unknown[]).includes(rawPalette)) {
			resolvedPalette = BUILTIN_PALETTES[rawPalette as SchematicPalettePreset];
		} else if (typeof rawPalette === 'object' && rawPalette !== null && !Array.isArray(rawPalette)) {
			const map = Object.create(null) as Record<string, string>;
			for (const [k, v] of Object.entries(rawPalette as Record<string, unknown>)) {
				const parsed = typeof v === 'string' ? parseSchematicColor(v) : undefined;
				if (parsed === undefined || parsed.kind !== 'css') {
					fail(`Render palette entry ${k} must be a CSS color string.`);
				}
				map[k] = parsed.value;
			}
			resolvedPalette = map;
		} else {
			fail("Render palette must be 'light', 'dark', or a color map.");
		}
	}
	return {
		...base,
		drawing: c.drawing === undefined ? undefined : normalizeDrawing(c.drawing as import('./types.js').SchematicDrawing),
		idPrefix,
		mode: (mode ?? 'default') as SchemdOutputMode,
		semanticHookMask: mask,
		standalone: standalone === true,
		description,
		resolvedPalette
	};
}
