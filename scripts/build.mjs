import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const entries = Object.keys(manifest.exports).map((subpath) => (subpath === '.' ? 'index' : subpath.slice(2)));
const input = Object.fromEntries(entries.map((name) => [name, join(root, `src/${name}.ts`)]));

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
			output: {
				format: 'es',
				entryFileNames: '[name].js',
				chunkFileNames: '_[name].js',
				codeSplitting: {
					groups: [
						{ name: 'types', priority: 50, test: /[\\/]src[\\/]types\.ts$/ },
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
						.replace(/ *([{}()[\],;:|&=?<>]) */g, '$1')
						.replace(/=> /g, '=>')
						.replace(/\bfrom $/g, 'from')
						.replace(/;}/g, '}')
						.replace(/export\{\};?/g, '')
		)
		.join('')
		.trim();

while (queue.length > 0) {
	const file = queue.pop();
	if (keepDts.has(file)) continue;
	keepDts.add(file);
	const raw = readFileSync(file, 'utf8');
	for (const m of raw.matchAll(refRe)) {
		const target = resolve(dirname(file), m[1].replace(/\.js$/, '.d.ts'));
		if (!keepDts.has(target)) queue.push(target);
	}
	writeFileSync(file, compactDts(raw));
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
