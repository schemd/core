import { expect, test } from 'vitest';
import { compactJs, compactTypes, forwardRoot } from '../scripts/compact.mjs';

const load = (source) => import(/* @vite-ignore */ 'data:text/javascript,' + encodeURIComponent(source));

test('pooling respects local bindings, tagged templates, escapes and non-ASCII offsets', async () => {
	const source = [
		'const label="Ω💡";',
		'const tag=parts=>parts.raw[0];',
		'export function read($,_,Z){',
		'return [label,$,_,Z,' + 'void 0,'.repeat(20),
		'tag`name\\nvalue`,`name\\nvalue`,`name\\nvalue`,`name\\nvalue`,`name\\nvalue`,',
		'`prefix:${$}`, {value:"void 0"}.value]}'
	].join('');
	const optimized = compactJs('format.js', source);
	expect(optimized.length).toBeLessThan(source.length);
	expect((await load(optimized)).read(1, 2, 3)).toEqual((await load(source)).read(1, 2, 3));
});

test('a pure facade forwards live names, but local or unused imports are left alone', () => {
	const facade = 'import{value as v}from"./values.js";export{v as amount};';
	expect(forwardRoot(facade)).toBe('export{value as amount}from"./values.js";');
	for (const other of ['import{x}from"./init.js";', 'const id=1;export{id};', 'export{foo}from"./foo.js";']) {
		expect(forwardRoot(other)).toBe(other);
	}
});

test('declarations preserve imported re-exports, generic scope, literals and mixed mutability', () => {
	const source = [
		"import type{Reference}from'./a.js';export type{Reference};",
		'export interface Mixed{readonly a:string;b:string;readonly c:string}',
		'export type Chain<Reference>=[Reference,Reference,Reference];',
		'export const A:"string",B:"readonly ",C:"void 0";export const D:1;'
	].join('');
	const result = compactTypes('test.d.ts', source);
	expect(result).toContain("import type{Reference}from'./a.js'");
	expect(result).toContain('Chain<Reference>=[Reference,Reference,Reference]');
	expect(result).toContain('interface Mixed{readonly a:');
	expect(result).toContain(';b:');
	expect(result).toContain('A:"string",B:"readonly ",C:"void 0",D:1;');
});
