import { expect, test } from 'vitest';
import { compactJs, forwardRoot } from '../scripts/compact.mjs';

const load = (source) => import(/* @vite-ignore */ 'data:text/javascript,' + encodeURIComponent(source));

test('pooling respects local bindings, delete operands, tagged templates, escapes and non-ASCII offsets', async () => {
	const source = [
		'const label="Ω💡";',
		'const tag=parts=>parts.raw[0];',
		'export function read($,_,Z){',
		'return [label,$,_,Z,delete void 0,' + 'void 0,'.repeat(20),
		'tag`name\\nvalue`,`name\\nvalue`,`name\\nvalue`,`name\\nvalue`,`name\\nvalue`,',
		'`prefix:${$}`, {value:"void 0"}.value]}'
	].join('');
	const optimized = compactJs('format.js', source);
	expect(optimized.length).toBeLessThan(source.length);
	expect(optimized).toContain('delete void 0');
	expect((await load(optimized)).read(1, 2, 3)).toEqual((await load(source)).read(1, 2, 3));
});

test('pooling leaves substitution-free template delete operands alone', async () => {
	const source = 'export const x=[delete `someLongToken`,' + '`someLongToken`,'.repeat(15) + '];';
	const optimized = compactJs('format.js', source);
	expect(optimized.length).toBeLessThan(source.length);
	expect(optimized).toContain('delete `someLongToken`');
	expect((await load(optimized)).x).toEqual((await load(source)).x);
});

test('_types.js restores the no-side-effects hint and throws if the helper shape drifts', () => {
	const input = 'var e=e=>e.split(` `),t=e(`a b`);';
	expect(compactJs('_types.js', input)).toBe('var e=/*#__NO_SIDE_EFFECTS__*/e=>e.split(` `),t=e(`a b`);');
	expect(() => compactJs('_types.js', 'const e=x=>x.split(" ");')).toThrow(/word-list helper pattern/);
});

test('a pure facade forwards live names, but local or unused imports are left alone', () => {
	const facade = 'import{value as v}from"./values.js";export{v as amount};';
	expect(forwardRoot(facade)).toBe('export{value as amount}from"./values.js";');
	for (const other of ['import{x}from"./init.js";', 'const id=1;export{id};', 'export{foo}from"./foo.js";']) {
		expect(forwardRoot(other)).toBe(other);
	}
});
