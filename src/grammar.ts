/**
 * Machine-readable grammar and language specification for `schemd`.
 *
 * Derived directly from the compiler's live registries so agent prompts,
 * constrained-decoding grammars (EBNF / GBNF), and JSON Schemas cannot drift
 * from what the parser accepts.
 *
 * Reachable only as `@schemd/core/grammar`; intentionally excluded from the
 * root entry so compile-only bundles pay zero bytes.
 *
 * @packageDocumentation
 */
import { DRAFT_BAND_WIDTH, DRAFT_CLEARANCE, DRAFT_ORIGIN, DRAFT_PIN_GAP } from './draft.js';
import { MAX_SCHEMATIC_BOUND, MIN_SCHEMATIC_BOUND, SCHEMATIC_LIMITS } from './limits.js';
import { PLACEMENT_HORIZONTAL_GAP, PLACEMENT_VERTICAL_GAP } from './placement.js';
import { SCHEMATIC_COMPONENT_SCHEMAS, type SchematicComponentSchema } from './schema.js';
import {
	COMPONENT_KINDS,
	SCHEMATIC_LABEL_MODES,
	SCHEMATIC_LABEL_POSITIONS,
	SCHEMATIC_ORIENTATIONS,
	SCHEMATIC_PLACEMENT_KINDS,
	SCHEMATIC_SIGNAL_KINDS,
	SCHEMATIC_SIGNAL_MARKERS,
	SEMANTIC_COLORS,
	UML_RELATION_KINDS,
	type ComponentKind
} from './types.js';

/** Schema version incremented whenever the descriptor shape below changes. */
export const SCHEMATIC_GRAMMAR_VERSION = 1;

/** Built-in upright text wrapper commands accepted in micro-math labels. */
export const SCHEMATIC_MATH_WRAPPERS = Object.freeze(['text', 'mathrm', 'rm'] as const);

/** Built-in single-character escapes and spacing commands accepted in micro-math labels. */
export const SCHEMATIC_MATH_ESCAPES = Object.freeze(['\\\\', '\\{', '\\}', '\\_', '\\^', '\\,', '\\;', '\\:', '\\ '] as const);

/** Supported wire curve strategies. */
export const SCHEMATIC_CURVE_KINDS = Object.freeze(['line', 'bezier', 'ortho'] as const);

/** Built-in TeX-style math symbol commands mapped to the Unicode text `math-label` renders. */
export const SCHEMATIC_MATH_COMMANDS: Readonly<Record<string, string>> = (() => {
	const table: Record<string, string> = {};
	const greek = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho varsigma sigma tau upsilon phi chi psi omega'.split(' ');
	for (let i = 0; i < greek.length; i += 1) {
		const name = greek[i]!;
		table[name] = String.fromCharCode(0x3b1 + i);
		if (i !== 17) table[name[0]!.toUpperCase() + name.slice(1)] = String.fromCharCode(0x391 + i);
	}
	const extra =
		'varepsilon ε varphi φ ohm Ω cdot · times × div ÷ pm ± mp ∓ sqrt √ infty ∞ circ ∘ degree ° le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ approx ≈ propto ∝ equiv ≡ sim ∼ langle ⟨ rangle ⟩ oplus ⊕ otimes ⊗ dagger † angle ∠ parallel ∥ perp ⊥ partial ∂ nabla ∇ sum ∑ int ∫ prod ∏ neg ¬ land ∧ lor ∨ hbar ℏ ell ℓ to → rightarrow → leftarrow ← leftrightarrow ↔ Rightarrow ⇒ dots … ldots …'.split(
			' '
		);
	for (let i = 0; i < extra.length; i += 2) table[extra[i]!] = extra[i + 1]!;
	return Object.freeze(table);
})();

/** Formal contract for `schemd` Markdown fences. */
export const SCHEMATIC_FENCE_SCHEMA = Object.freeze({
	keyword: 'schemd',
	attributes: Object.freeze({
		bounds: Object.freeze({
			required: false,
			default: 'auto',
			pattern: '^(?:auto|\\d+x\\d+)$',
			minBound: MIN_SCHEMATIC_BOUND,
			maxBound: MAX_SCHEMATIC_BOUND
		}),
		title: Object.freeze({
			required: false,
			minLength: 1,
			maxLength: 256
		}),
		labels: Object.freeze({
			required: false,
			default: 'both',
			values: SCHEMATIC_LABEL_MODES
		})
	})
});

/** Formal contract for declaration placement clauses and draft defaults. */
export const SCHEMATIC_PLACEMENT_SCHEMA = Object.freeze({
	forms: Object.freeze(['absolute', 'relative', 'unplaced'] as const),
	relations: SCHEMATIC_PLACEMENT_KINDS,
	directions: Object.freeze(['right-of', 'left-of', 'above', 'below'] as const),
	alignments: Object.freeze(['aligned-x', 'aligned-y'] as const),
	defaults: Object.freeze({
		horizontalGap: PLACEMENT_HORIZONTAL_GAP,
		verticalGap: PLACEMENT_VERTICAL_GAP,
		draftPinGap: DRAFT_PIN_GAP,
		draftClearance: DRAFT_CLEARANCE,
		draftOrigin: DRAFT_ORIGIN,
		draftBandWidth: DRAFT_BAND_WIDTH
	})
});

/** Formal contract for connection option brackets `[...]`. */
export const SCHEMATIC_CONNECTION_SCHEMA = Object.freeze({
	curves: SCHEMATIC_CURVE_KINDS,
	defaultCurve: 'line' as const,
	strokeStyles: Object.freeze(['solid', 'dashed'] as const),
	flags: Object.freeze(['trunk', 'arrow', 'dot'] as const),
	signalKinds: SCHEMATIC_SIGNAL_KINDS,
	markers: SCHEMATIC_SIGNAL_MARKERS,
	relations: UML_RELATION_KINDS,
	keyValueOptions: Object.freeze({
		'marker-start': Object.freeze({ type: 'enum' as const, values: SCHEMATIC_SIGNAL_MARKERS }),
		'marker-end': Object.freeze({ type: 'enum' as const, values: SCHEMATIC_SIGNAL_MARKERS }),
		relation: Object.freeze({ type: 'enum' as const, values: UML_RELATION_KINDS }),
		signal: Object.freeze({ type: 'enum' as const, values: SCHEMATIC_SIGNAL_KINDS }),
		label: Object.freeze({ type: 'text' as const, minLength: 1, maxLength: 256 }),
		net: Object.freeze({ type: 'identifier' as const, pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }),
		width: Object.freeze({ type: 'integer' as const, min: 1, max: 256 })
	})
});

/** Unified JSON-serializable descriptor for the entire `schemd` DSL. */
export interface SchematicLanguageDescriptor {
	readonly version: number;
	readonly identifiers: {
		readonly component: string;
		readonly port: string;
		readonly colorAlias: string;
	};
	readonly colors: {
		readonly semantic: readonly string[];
		readonly forms: readonly string[];
	};
	readonly limits: typeof SCHEMATIC_LIMITS;
	readonly fence: typeof SCHEMATIC_FENCE_SCHEMA;
	readonly placement: typeof SCHEMATIC_PLACEMENT_SCHEMA;
	readonly connection: typeof SCHEMATIC_CONNECTION_SCHEMA;
	readonly subcircuit: {
		readonly header: string;
		readonly expose: string;
		readonly placeholder: string;
		readonly instance: string;
	};
	readonly math: {
		readonly symbols: Readonly<Record<string, string>>;
		readonly wrappers: readonly string[];
		readonly escapes: readonly string[];
	};
	readonly components: Readonly<Record<ComponentKind, SchematicComponentSchema>>;
}

/** Complete frozen descriptor derived from live compiler constants. */
export const SCHEMATIC_LANGUAGE_DESCRIPTOR: SchematicLanguageDescriptor = Object.freeze({
	version: SCHEMATIC_GRAMMAR_VERSION,
	identifiers: Object.freeze({
		component: '^[A-Za-z][A-Za-z0-9_-]*$',
		port: '^[A-Za-z][A-Za-z0-9_+-]*$',
		colorAlias: '^[A-Za-z][A-Za-z0-9-]{0,63}$'
	}),
	colors: Object.freeze({
		semantic: SEMANTIC_COLORS,
		forms: Object.freeze(['#<semantic>', '#rgb', '#rgba', '#rrggbb', '#rrggbbaa', 'rgb(...)', 'rgba(...)', 'hsl(...)', 'hsla(...)', '#<alias>'] as const)
	}),
	limits: SCHEMATIC_LIMITS,
	fence: SCHEMATIC_FENCE_SCHEMA,
	placement: SCHEMATIC_PLACEMENT_SCHEMA,
	connection: SCHEMATIC_CONNECTION_SCHEMA,
	subcircuit: Object.freeze({
		header: 'subcircuit <name> [param="default" ...] {',
		expose: 'expose <terminal> = <component>.<port>',
		placeholder: '{{param}}',
		instance: '<name>:<id> at (<x>, <y>) [param="value" ...]'
	}),
	math: Object.freeze({
		symbols: SCHEMATIC_MATH_COMMANDS,
		wrappers: SCHEMATIC_MATH_WRAPPERS,
		escapes: SCHEMATIC_MATH_ESCAPES
	}),
	components: SCHEMATIC_COMPONENT_SCHEMAS
});

const quotedList = (items: readonly string[]): string => items.map((item) => `"${item}"`).join(' | ');

/** Build a deterministic EBNF grammar for the `schemd` DSL. */
export function buildSchemdEbnf(): string {
	return [
		`(* schemd DSL grammar v${SCHEMATIC_GRAMMAR_VERSION} *)`,
		'document        = { line , newline } , [ line ] ;',
		'line            = [ ws ] , ( comment | subcircuit-def | expose-stmt | connection | component | empty ) ;',
		'comment         = ( "//" | "#" ) , { any-char-except-newline } ;',
		'fence           = "schemd" , { ws , fence-attr } ;',
		'fence-attr      = "bounds=\\"" , ( "auto" | uint , "x" , uint ) , "\\""',
		'                | "title=\\"" , text , "\\""',
		`                | "labels=\\"" , ( ${quotedList(SCHEMATIC_LABEL_MODES)} ) , "\\"" ;`,
		'',
		'subcircuit-def  = "subcircuit" , ws , ident , [ ws , "[" , param-list , "]" ] , ws , "{" , newline ,',
		'                  { subcircuit-line , newline } , [ ws ] , "}" ;',
		'subcircuit-line = [ ws ] , ( comment | expose-stmt | connection | component | empty ) ;',
		'param-list      = param-item , { ws , param-item } ;',
		'param-item      = ident , [ "=" , quoted ] ;',
		'expose-stmt     = "expose" , ws , port-ident , ws , "=" , ws , ident , "." , port-ident ;',
		'',
		'component       = kind , ":" , ident , [ ws , quoted ] , [ ws , placement ] , ws , color , [ ws , comp-options ] ;',
		'placement       = absolute-pos | relative-pos ;',
		'absolute-pos    = "at" , ws , "(" , number , "," , [ ws ] , number , ")" ;',
		'relative-pos    = relation , { ws , relation } ;',
		'relation        = direction , ws , endpoint-ref , [ ws , "by" , ws , number ]',
		'                | alignment , ws , "with" , ws , endpoint-ref , [ ws , "at" , ws , port-ident ] ;',
		`direction       = ${quotedList(SCHEMATIC_PLACEMENT_SCHEMA.directions)} ;`,
		`alignment       = ${quotedList(SCHEMATIC_PLACEMENT_SCHEMA.alignments)} ;`,
		'endpoint-ref    = ident , [ "." , port-ident ] ;',
		'comp-options    = "[" , comp-attr , { ws , comp-attr } , "]" ;',
		'comp-attr       = opt-key , "=" , ( quoted | bare-value ) ;',
		'',
		'connection      = ident , "." , port-ident , [ ws ] , "->" , [ ws ] , ident , "." , port-ident , ws , color , [ ws , conn-options ] ;',
		'conn-options    = "[" , [ conn-token , { ws , conn-token } ] , "]" ;',
		'conn-token      = curve | stroke-style | signal-kind | uml-relation | "trunk" | "arrow" | "dot"',
		'                | "marker-start=" , marker | "marker-end=" , marker',
		'                | "relation=" , uml-relation | "signal=" , signal-kind',
		'                | "label=" , ( quoted | bare-value ) | "net=" , ident | "width=" , uint ;',
		'',
		'color           = "#" , semantic-color | hex-color | css-color | "#" , alias-ident ;',
		`semantic-color  = ${quotedList(SEMANTIC_COLORS)} ;`,
		`curve           = ${quotedList(SCHEMATIC_CURVE_KINDS)} ;`,
		'stroke-style    = "solid" | "dashed" ;',
		`signal-kind     = ${quotedList(SCHEMATIC_SIGNAL_KINDS)} ;`,
		`marker          = ${quotedList(SCHEMATIC_SIGNAL_MARKERS)} ;`,
		`uml-relation    = ${quotedList(UML_RELATION_KINDS)} ;`,
		`orientation     = ${quotedList(SCHEMATIC_ORIENTATIONS)} ;`,
		`label-mode      = ${quotedList(SCHEMATIC_LABEL_MODES)} ;`,
		`label-pos       = ${quotedList(SCHEMATIC_LABEL_POSITIONS)} ;`,
		`kind            = ${quotedList(COMPONENT_KINDS)} | ident ;`,
		''
	].join('\n');
}

/** Build a deterministic GBNF grammar suitable for constrained decoding (e.g. llama.cpp). */
export function buildSchemdGbnf(): string {
	return [
		`# schemd GBNF grammar v${SCHEMATIC_GRAMMAR_VERSION}`,
		'root ::= line ("\\n" line)* "\\n"?',
		'line ::= ws? (comment | subcircuit-open | subcircuit-close | expose | connection | component)?',
		'comment ::= "//" [^\\n]*',
		'subcircuit-open ::= "subcircuit" ws ident (ws "[" ws? param-item (ws param-item)* ws? "]")? ws "{"',
		'subcircuit-close ::= "}"',
		'param-item ::= ident ("=" quoted)?',
		'expose ::= "expose" ws port-ident ws "=" ws ident "." port-ident',
		'component ::= kind ":" ident (ws quoted)? (ws placement)? ws color (ws comp-opts)?',
		'placement ::= "at" ws "(" number "," ws? number ")" | relation (ws relation)*',
		'relation ::= direction ws ident ("." port-ident)? (ws "by" ws number)? | alignment ws "with" ws ident ("." port-ident)? (ws "at" ws port-ident)?',
		`direction ::= ${quotedList(SCHEMATIC_PLACEMENT_SCHEMA.directions)}`,
		`alignment ::= ${quotedList(SCHEMATIC_PLACEMENT_SCHEMA.alignments)}`,
		'comp-opts ::= "[" ws? comp-attr (ws comp-attr)* ws? "]"',
		'comp-attr ::= opt-key "=" (quoted | bare)',
		'connection ::= ident "." port-ident ws? "->" ws? ident "." port-ident ws color (ws conn-opts)?',
		'conn-opts ::= "[" ws? (conn-tok (ws conn-tok)*)? ws? "]"',
		'conn-tok ::= curve | "solid" | "dashed" | signal-kind | uml-relation | "trunk" | "arrow" | "dot" | ("marker-start=" | "marker-end=") marker | "relation=" uml-relation | "signal=" signal-kind | "label=" (quoted | bare) | "net=" ident | "width=" uint',
		'color ::= "#" semantic-color | "#" [0-9a-fA-F]{6} | "#" [0-9a-fA-F]{3}',
		`semantic-color ::= ${quotedList(SEMANTIC_COLORS)}`,
		`curve ::= ${quotedList(SCHEMATIC_CURVE_KINDS)}`,
		`signal-kind ::= ${quotedList(SCHEMATIC_SIGNAL_KINDS)}`,
		`marker ::= ${quotedList(SCHEMATIC_SIGNAL_MARKERS)}`,
		`uml-relation ::= ${quotedList(UML_RELATION_KINDS)}`,
		`kind ::= ${quotedList(COMPONENT_KINDS)}`,
		'ident ::= [A-Za-z] [A-Za-z0-9_-]*',
		'port-ident ::= [A-Za-z] [A-Za-z0-9_+-]*',
		'opt-key ::= [a-z] [a-z0-9-]*',
		'quoted ::= "\\"" [^"\\n]* "\\""',
		'bare ::= [^\\s"\\]]+',
		'number ::= "-"? [0-9]+ ("." [0-9]+)?',
		'uint ::= [0-9]+',
		'ws ::= [ \\t]+',
		''
	].join('\n');
}

/** Build a Draft 2020-12 JSON Schema describing the canonical structured JSON IR (`@schemd/json`). */
export function buildSchemdJsonSchema(): Readonly<Record<string, unknown>> {
	return {
		$schema: 'https://json-schema.org/draft/2020-12/schema',
		$id: 'https://schemd.johnowolabiidogun.dev/schemas/schemd-ir.v1.json',
		title: 'SchemdDocumentIR',
		type: 'object',
		additionalProperties: false,
		required: ['components'],
		properties: {
			fence: {
				type: 'object',
				additionalProperties: false,
				properties: {
					title: { type: 'string', minLength: 1, maxLength: 256 },
					bounds: {
						oneOf: [
							{ const: 'auto' },
							{
								type: 'object',
								additionalProperties: false,
								required: ['width', 'height'],
								properties: {
									width: { type: 'integer', minimum: MIN_SCHEMATIC_BOUND, maximum: MAX_SCHEMATIC_BOUND },
									height: { type: 'integer', minimum: MIN_SCHEMATIC_BOUND, maximum: MAX_SCHEMATIC_BOUND }
								}
							}
						]
					},
					labels: { enum: [...SCHEMATIC_LABEL_MODES] }
				}
			},
			subcircuits: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: ['name', 'components'],
					properties: {
						name: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*$' },
						params: {
							type: 'object',
							additionalProperties: { type: ['string', 'null'] }
						},
						components: { type: 'array', minItems: 1, items: { $ref: '#/$defs/component' } },
						connections: { type: 'array', items: { $ref: '#/$defs/connection' } },
						expose: {
							type: 'object',
							additionalProperties: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*\\.[A-Za-z][A-Za-z0-9_+-]*$' }
						}
					}
				}
			},
			components: {
				type: 'array',
				minItems: 1,
				items: { $ref: '#/$defs/component' }
			},
			connections: {
				type: 'array',
				items: { $ref: '#/$defs/connection' }
			}
		},
		$defs: {
			relation: {
				type: 'object',
				additionalProperties: false,
				required: ['kind', 'ref'],
				properties: {
					kind: { enum: [...SCHEMATIC_PLACEMENT_KINDS] },
					ref: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*$' },
					port: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_+-]*$' },
					gap: { type: 'number', minimum: 0 },
					at: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_+-]*$' }
				}
			},
			component: {
				type: 'object',
				additionalProperties: false,
				required: ['kind', 'id'],
				properties: {
					kind: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*$' },
					id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*$' },
					label: { type: 'string' },
					at: {
						type: 'object',
						additionalProperties: false,
						required: ['x', 'y'],
						properties: {
							x: { type: 'number' },
							y: { type: 'number' }
						}
					},
					placement: {
						type: 'array',
						minItems: 1,
						items: { $ref: '#/$defs/relation' }
					},
					color: { type: 'string', minLength: 1 },
					options: {
						type: 'object',
						additionalProperties: { type: ['string', 'number'] }
					}
				}
			},
			connection: {
				type: 'object',
				additionalProperties: false,
				required: ['from', 'to'],
				properties: {
					from: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*\\.[A-Za-z][A-Za-z0-9_+-]*$' },
					to: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*\\.[A-Za-z][A-Za-z0-9_+-]*$' },
					color: { type: 'string', minLength: 1 },
					curve: { enum: [...SCHEMATIC_CURVE_KINDS] },
					dashed: { type: 'boolean' },
					signal: { enum: [...SCHEMATIC_SIGNAL_KINDS] },
					relation: { enum: [...UML_RELATION_KINDS] },
					markerStart: { enum: [...SCHEMATIC_SIGNAL_MARKERS] },
					markerEnd: { enum: [...SCHEMATIC_SIGNAL_MARKERS] },
					net: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' },
					width: { type: 'integer', minimum: 1, maximum: 256 },
					trunk: { type: 'boolean' },
					label: { type: 'string', minLength: 1, maxLength: 256 }
				}
			}
		}
	};
}
