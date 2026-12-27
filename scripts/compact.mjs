/** Build-only reductions on emitted ES modules and declaration files. */
import { parseSync } from 'vite';

function walk(node, visit) {
	if (!node?.type || visit(node) === false) return;
	for (const child of Object.values(node)) {
		if (Array.isArray(child)) {
			for (const part of child) walk(part, visit);
		} else if (child?.type) walk(child, visit);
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

// Only closed types may be hoisted. Keep the names of exported declarations,
// properties, parameters, generic variables and the contents of literals intact.
export function compactTypes(file, text) {
	// Group ambient constants without changing their order or their types.
	const declarations = parse(file, text).body;
	const constants = declarations.filter((n) => n.type === 'ExportNamedDeclaration' && n.declaration?.kind === 'const');
	if (constants.length > 1) {
		const group = constants.flatMap((n) => n.declaration.declarations.map((v) => text.slice(v.start, v.end)));
		text = replace(text, constants.map(({ start, end }, i) => ({
			start, end, value: i === 0 ? 'export const ' + group.join(',') + ';' : ''
		})));
	}
	// Use one homomorphic Readonly per record. Keep interfaces open for
	// declaration merging, and leave methods, inherited or mixed records alone.
	const readonly = [];
	walk(parse(file, text), (n) => {
		const isInterface = n.type === 'TSInterfaceDeclaration';
		if (isInterface ? n.extends.length || n.typeParameters : n.type !== 'TSTypeLiteral') return;
		const { start, end } = isInterface ? n.body : n;
		const fields = isInterface ? n.body.body : n.members;
		if (fields.length < 3 || !fields.every((f) =>
			f.type === 'TSPropertySignature' && f.readonly && text.startsWith('readonly ', f.start))) return;
		readonly.push({ start, end: start, value: isInterface ? ' extends Readonly<' : ' Readonly<' });
		for (const f of fields) readonly.push({ start: f.start, end: f.start + 9, value: '' });
		readonly.push({ start: end, end, value: isInterface ? '>{}' : '>' });
	});
	text = replace(text, readonly);
	const tree = parse(file, text);
	const groups = new Map();
	const used = new Set();
	const references = new Map();
	const known = new Set();
	for (const node of tree.body) {
		if (node.type === 'ImportDeclaration') {
			for (const spec of node.specifiers) {
				known.add(spec.local.name);
				used.add(spec.local.name);
			}
		} else if (node.declaration?.id && !node.declaration.typeParameters) {
			known.add(node.declaration.id.name);
		}
	}
	walk(tree, (n) => {
		if (n.type === 'ImportDeclaration') return false;
		if (n.type === 'Identifier') {
			used.add(n.name);
			references.set(n.name, (references.get(n.name) ?? 0) + 1);
		}
		if (n.type === 'TSTypeParameter') known.delete(n.name.name);
	});
	walk(tree, (n) => {
		const key = text.slice(n.start, n.end);
		switch (n.type) {
			case 'TSNumberKeyword':
			case 'TSStringKeyword':
			case 'TSBooleanKeyword':
			case 'TSUndefinedKeyword':
				break;
			case 'TSTypeOperator':
				if (n.operator !== 'readonly' || n.typeAnnotation.type !== 'TSTupleType' ||
					!n.typeAnnotation.elementTypes.every((e) => e.type === 'TSLiteralType')) return;
				break;
			case 'TSInterfaceHeritage':
			case 'TSTypeReference':
				if (!known.has(key)) return;
				break;
			default: return;
		}
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key).push(n);
		return false;
	});
	const edits = [];
	let aliases = '';
	const free = [...letters].filter((name) => !used.has(name));
	// A namespace spells each imported type once. Only switch if every reference
	// is accounted for, including heritage clauses. Keep re-exports untouched.
	const qualified = new Map();
	for (const decl of tree.body) {
		if (decl.type !== 'ImportDeclaration' || !free.length || !decl.specifiers.length) continue;
		if (!decl.specifiers.every((sp) => sp.imported?.name === sp.local.name &&
			references.get(sp.local.name) === groups.get(sp.local.name)?.length)) continue;
		const ns = free.pop();
		const value = 'import type*as ' + ns + ' from' + decl.source.raw + ';';
		edits.push({ start: decl.start, end: decl.end, value });
		for (const sp of decl.specifiers) qualified.set(sp.local.name, ns + '.' + sp.local.name);
	}
	for (const [type, nodes] of groups) {
		const name = free.at(-1);
		let value = qualified.get(type) ?? type;
		const alias = `type ${name}=${value};`;
		if (name && nodes.length * (value.length - 1) > alias.length) {
			free.pop();
			aliases += alias;
			value = name;
		}
		if (value === type) continue;
		for (const { start, end } of nodes) edits.push({ start, end, value });
	}
	// Ambient external modules can implicitly export local declarations.
	if (aliases && !tree.body.some((n) => n.type === 'ExportNamedDeclaration' && !n.declaration)) aliases += 'export{};';
	const out = aliases + replace(text, edits);
	return out.length < text.length ? out : text;
}

// Tool entries can pool repeated strings without adding bindings to the
// compiler bundle. In particular, avoid the hot drawing and routing paths.
const tools = new Set(['schema.js', 'decompile.js', 'format.js', 'diagnostics.js', 'grammar.js', 'describe.js', 'snapshot.js']);

// Vite emits "void 0" for each undefined check. Reuse the same primitive
// within a chunk. Never rewrite property lookups or template expressions.
export function compactJs(file, text) {
	// Repeated rendering is sensitive even to extra module-scope loads.
	if (file === '_renderer.js') return text;
	if (file === '_types.js') {
		// Vite drops the PURE hints on calls to model.ts's word-list helper.
		// Restore one hint on that exact initializer for downstream tree shaking.
		return text.replace(/^(var [\w$]+=)(?=([\w$]+)=>\2\.split\(` `\),)/, '$1/*#__NO_SIDE_EFFECTS__*/');
	}
	const tree = parse(file, text);
	const names = new Set();
	const groups = new Map();
	walk(tree, (node) => {
		if (node.type === 'Identifier') names.add(node.name);
	});
	walk(tree, (node) => {
		const { type, start, end } = node;
		if (type === 'TaggedTemplateExpression') return false;
		if (type !== 'UnaryExpression' && type !== 'TemplateLiteral') return;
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
			const before = /[\w$]/.test(text[start - 1]) ? ' ' : '';
			const after = /[\w$]/.test(text[end]) ? ' ' : '';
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
