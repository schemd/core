import { SCHEMATIC_COMPONENT_SCHEMAS } from '../../src/schema.js';

// Use the published enum choices, including restrictions such as IEC inductors.
// Free-form labels, terminal counts, fit, rotation and reflection get separate cases.
export function variants(family: string): string[] {
	const parts: string[] = [];
	for (const def of Object.values(SCHEMATIC_COMPONENT_SCHEMAS)) {
		if (def.family !== family) continue;
		const { kind, options } = def;
		let variants: Record<string, string>[] = [{}];
		for (const option of options) {
			if (option.type !== 'enum' || ['orientation', 'mirror', 'labels', 'label-pos', 'fit'].includes(option.name)) continue;
			variants = variants.flatMap(v => (option.valuesByType?.[v.type ?? ''] ?? option.values)
				.map(value => ({ ...v, [option.name]: value })));
		}
		const extra = kind === 'ic' ? ' left="a" right="y"' : kind === 'controlled' ? ' operator="U"' : '';
		for (const v of variants) parts.push(kind + Object.entries(v).map(([k, value]) => ` ${k}=${value}`).join('') + extra);
	}
	return parts;
}
