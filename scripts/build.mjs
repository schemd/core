import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, normalizePath } from 'vite';
import { compactJs, compactTypes, forwardRoot } from './compact.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const entries = Object.keys(manifest.exports).map((subpath) => (subpath === '.' ? 'index' : subpath.slice(2)));
const input = Object.fromEntries(entries.map((name) => [name, join(root, `src/${name}.ts`)]));

const barrel = normalizePath(input.index);
// Only these complete re-exports can point straight at a sibling entry.
// The types entry adds a type-only export to the model, with identical JS.
const forwards = new Map([['model.js', 'types.js'], ['compiler.js', 'compiler.js'], ['netlist.js', 'netlist.js'], ['placement.js', 'placement.js']]);

rmSync(join(root, 'dist'), { recursive: true, force: true });

await build({
	root,
	logLevel: 'error',
	configFile: false,
	build: {
		outDir: 'dist',
		emptyOutDir: false,
		minify: true,
		sourcemap: false,
		target: 'es2022',
		rollupOptions: {
			input,
			preserveEntrySignatures: 'strict',
			// Keep whole-module re-exports as export *. The root already loads
			// these entries. Flattening them spells out every binding twice.
			external: (id, importer) =>
				importer === barrel && id.startsWith('./') && forwards.has(id.slice(2)),
			output: {
				format: 'es',
				paths: (id) => './' + forwards.get(basename(id)),
				entryFileNames: '[name].js',
				chunkFileNames: '_[name].js',
				codeSplitting: {
					groups: [
						{ name: 'types', priority: 50, test: /[\\/]src[\\/]model\.ts$/ },
						{ name: 'shared', priority: 40, test: /[\\/]src[\\/](geom|xml|math-label)\.ts$/ },
						{ name: 'common', priority: 30, test: /[\\/]src[\\/](limits|symbols[\\/]common)\.ts$/ },
						{ name: 'syntax', priority: 25, test: /[\\/]src[\\/]syntax\.ts$/ },
						{ name: 'symbols', priority: 20, test: /[\\/]src[\\/]symbols[\\/](?!common\.ts$).+\.ts$/ },
						{ name: 'core', priority: 10, test: /[\\/]src[\\/](route|layout|draft|fit|parser|route-cache|placement)\.ts$/ }
					]
				}
			}
		}
	}
});

execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.types.json')], {
	cwd: root,
	stdio: 'inherit'
});

const distDir = join(root, 'dist');
for (const file of readdirSync(distDir)) {
	if (!file.endsWith('.js')) continue;
	const path = join(distDir, file);
	const code = readFileSync(path, 'utf8');
	writeFileSync(path, file === 'index.js' ? forwardRoot(code) : compactJs(file, code));
}

const keepDts = new Set();
const queue = entries.map((name) => resolve(distDir, `${name}.d.ts`));
const refRe = /(?:from|import\()\s*['"](\.[^'"]+)['"]/g;
const compactDts = (src) =>
	src
		.split(/('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/g)
		.map((part, i) =>
			i % 2 === 1
				? part
				: part
						.replace(/\s+/g, ' ')
						// Exported declarations are already ambient in a .d.ts file.
						.replace(/\bexport declare /g, 'export ')
						.replace(/ *([{}()[\],;:|&=?<>]) */g, '$1')
						.replace(/=> /g, '=>')
						.replace(/\bfrom $/g, 'from')
						.replace(/;}/g, '}')
						.replace(/export\{\};?/g, '')
						.replace(/import\{([^}]+)\}(?=from)/g, (all, specifiers) => {
							const parts = specifiers.split(',');
							return parts.every((s) => s.startsWith('type '))
								? `import type{${parts.map((s) => s.slice(5)).join(',')}}`
								: all;
						})
						.replace(/\(typeof ([A-Z_]+)\)\[number\]/g, 'typeof $1[number]')
		)
		.join('')
		.trim();

const typesMod = await import(pathToFileURL(join(distDir, 'types.js')).href);
const modelTupleRefs = [
	['QUANTUM_GATE_KINDS', ['hadamard', 'cnot', 'qgate', ...typesMod.NAMED_QUANTUM_GATE_KINDS], 'readonly["hadamard","cnot","qgate",...typeof NAMED_QUANTUM_GATE_KINDS]'],
	[
		'COMPONENT_KINDS',
		[
			...typesMod.PASSIVE_KINDS,
			...typesMod.ANALOG_KINDS,
			...typesMod.ELECTRICAL_COMPONENT_KINDS,
			...typesMod.CLASSICAL_GATE_KINDS,
			...typesMod.DIGITAL_COMPONENT_KINDS,
			...typesMod.QUANTUM_GATE_KINDS,
			...typesMod.QUANTUM_SPECIAL_KINDS,
			...typesMod.UML_COMPONENT_KINDS,
			'ic',
			'transformer'
		],
		'readonly[...typeof PASSIVE_KINDS,...typeof ANALOG_KINDS,...typeof ELECTRICAL_COMPONENT_KINDS,...typeof CLASSICAL_GATE_KINDS,...typeof DIGITAL_COMPONENT_KINDS,...typeof QUANTUM_GATE_KINDS,...typeof QUANTUM_SPECIAL_KINDS,...typeof UML_COMPONENT_KINDS,"ic","transformer"]'
	]
];

while (queue.length > 0) {
	const file = queue.pop();
	if (keepDts.has(file)) continue;
	keepDts.add(file);
	const raw = readFileSync(file, 'utf8');
	for (const m of raw.matchAll(refRe)) {
		const target = resolve(dirname(file), m[1].replace(/\.js$/, '.d.ts'));
		if (!keepDts.has(target)) queue.push(target);
	}
	let out = compactDts(raw);
	if (basename(file) === 'model.d.ts') {
		for (const [name, expected, tupleType] of modelTupleRefs) {
			const actual = JSON.stringify(typesMod[name]);
			if (actual !== JSON.stringify(expected)) throw new Error(`${name} tuple mismatch in build.mjs`);
			const literal = `export const ${name}:readonly[${expected.map((s) => JSON.stringify(s)).join(',')}]`;
			if (!out.includes(literal)) throw new Error(`Expected literal tuple for ${name} not found in model.d.ts`);
			out = out.replace(literal, `export const ${name}:${tupleType}`);
		}
	}
	writeFileSync(file, compactTypes(basename(file), out));
}
const prune = (dir) => {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = resolve(dir, entry.name);
		if (entry.isDirectory()) {
			prune(full);
			if (readdirSync(full).length === 0) rmSync(full, { recursive: true, force: true });
		} else if (entry.name.endsWith('.d.ts') && !keepDts.has(full)) {
			rmSync(full);
		}
	}
};
prune(distDir);
