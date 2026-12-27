/** Build-only reductions on emitted ES modules. */
import { parseSync } from 'vite';

function walk(node, visit, parent = null) {
	if (!node?.type || visit(node, parent) === false) return;
	for (const child of Object.values(node)) {
		if (Array.isArray(child)) {
			for (const part of child) walk(part, visit, node);
		} else if (child?.type) walk(child, visit, node);
	}
}

function parse(file, text) {
	const { program, errors } = parseSync(file, text, { astType: 'ts' });
	if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
	return program;
}

function replace(text, edits) {
	let out = '', pos = 0;
	for (const { start, end, value } of edits.sort((a, b) => a.start - b.start)) {
		if (start < pos) throw new Error('Overlapping compaction edits');
		out += text.slice(pos, start) + value;
		pos = end;
	}
	return out + text.slice(pos);
}

const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

// Tool entries can pool repeated strings without adding bindings to the
// compiler bundle. In particular, avoid the hot drawing and routing paths.
const tools = new Set(['schema.js', 'decompile.js', 'format.js', 'diagnostics.js', 'grammar.js', 'describe.js', 'snapshot.js']);

// Vite emits "void 0" for each undefined check. Reuse the same primitive
// within a chunk. Never rewrite property lookups, delete operands or tagged templates.
export function compactJs(file, text) {
	// Repeated rendering is sensitive even to extra module-scope loads.
	if (file === '_renderer.js') return text;
	if (file === '_types.js') {
		// Vite drops the PURE hints on calls to model.ts's word-list helper.
		// Restore one hint on that exact initializer for downstream tree shaking.
		const hinted = text.replace(/^(var [\w$]+=)(?=([\w$]+)=>\2\.split\(` `\),)/, '$1/*#__NO_SIDE_EFFECTS__*/');
		if (hinted === text) throw new Error('_types.js word-list helper pattern did not match; update compactJs.');
		return hinted;
	}
	const tree = parse(file, text);
	const names = new Set();
	const groups = new Map();
	walk(tree, (node) => {
		if (node.type === 'Identifier') names.add(node.name);
	});
	walk(tree, (node, parent) => {
		const { type, start, end } = node;
		if (type === 'TaggedTemplateExpression') return false;
		if (type !== 'UnaryExpression' && type !== 'TemplateLiteral') return;
		if (type === 'UnaryExpression' && parent?.type === 'UnaryExpression' && parent.operator === 'delete') return;
		if (type === 'TemplateLiteral' && (!tools.has(file) || node.expressions.length)) return;
		const token = text.slice(start, end);
		if (type === 'UnaryExpression' ? token !== 'void 0' : token.length < 4) return;
		if (!groups.has(token)) groups.set(token, []);
		groups.get(token).push(node);
	});
	const free = [...Array.from(letters, (c) => '$' + c), ...letters, '$', '_'].filter((name) => !names.has(name));
	const defs = [], edits = [];
	for (const [token, nodes] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
		const name = free.at(-1);
		if (!name) break;
		const def = name + '=' + token;
		if ((token.length - name.length) * nodes.length <= def.length + 1) continue;
		const changes = nodes.map(({ start, end }) => {
			const before = /[\w$]/.test(text[start - 1] ?? '') ? ' ' : '';
			const after = /[\w$]/.test(text[end] ?? '') ? ' ' : '';
			return { start, end, value: before + name + after };
		});
		if (changes.reduce((n, e) => n + token.length - e.value.length, 0) <= def.length + 1) continue;
		defs.push(def);
		edits.push(...changes);
		free.pop();
	}
	if (!defs.length) return text;
	const out = 'const ' + defs.join(',') + ';' + replace(text, edits);
	// A new binding for a handful of checks can cost more after gzip.
	// Leave small wins alone and measure the actual rebundled output in CI.
	return text.length - out.length >= 64 ? out : text;
}

// Rolldown's root entry is a pure forwarding module. Express named bindings
// directly, keeping every live binding and import in its original order.
export function forwardRoot(text) {
	const { body } = parse('index.js', text);
	const names = new Map();
	for (const n of body) {
		if (n.type === 'ExportAllDeclaration' || n.type === 'ImportDeclaration') continue;
		if (n.type !== 'ExportNamedDeclaration' || n.source || n.declaration) return text;
		for (const { local, exported } of n.specifiers) {
			if (!exported.name || names.has(local.name)) return text;
			names.set(local.name, exported.name);
		}
	}
	let out = '';
	for (const n of body) {
		if (n.type === 'ExportAllDeclaration') out += text.slice(n.start, n.end);
		if (n.type !== 'ImportDeclaration') continue;
		if (!n.specifiers.length) return text;
		const list = [];
		for (const { imported, local } of n.specifiers) {
			const name = names.get(local.name);
			if (!name || !imported?.name) return text;
			list.push(imported.name === name ? name : imported.name + ' as ' + name);
			names.delete(local.name);
		}
		out += 'export{' + list.join(',') + '}from' + JSON.stringify(n.source.value) + ';';
	}
	return names.size || out.length >= text.length ? text : out;
}
