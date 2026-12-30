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
import { MAX_SCHEMATIC_BOUND, MAX_TITLE_LENGTH, MIN_SCHEMATIC_BOUND, SCHEMATIC_LIMITS } from './limits.js';
import { MATH_SYMBOLS } from './math-label.js';
import { PLACEMENT_HORIZONTAL_GAP, PLACEMENT_VERTICAL_GAP } from './placement.js';
import { SCHEMATIC_ANNOTATION_SCHEMA, SCHEMATIC_COMPONENT_SCHEMAS, type SchematicComponentSchema } from './schema.js';
import {
	ANNOTATION_POSITIONS,
	ANNOTATION_QUANTITIES,
	ANNOTATION_SIDES,
	ANNOTATION_STYLES,
	COMPONENT_KINDS,
	SCHEMATIC_LABEL_MODES,
	SCHEMATIC_LABEL_POSITIONS,
	SCHEMATIC_ORIENTATIONS,
	SCHEMATIC_PLACEMENT_KINDS,
	SCHEMATIC_SIGNAL_KINDS,
	SCHEMATIC_SIGNAL_MARKERS,
	SCHEMATIC_STANDARDS,
	SEMANTIC_COLORS,
	UML_RELATION_KINDS,
	type ComponentKind
} from './types.js';

const F = Object.freeze;
const ID_PAT = '^[A-Za-z][A-Za-z0-9_-]*$';
const PORT_PAT = '^[A-Za-z][A-Za-z0-9_+-]*$';
const EP_PAT = '^[A-Za-z][A-Za-z0-9_-]*\\.[A-Za-z][A-Za-z0-9_+-]*$';
const NET_PAT = '^[A-Za-z][A-Za-z0-9_-]{0,63}$';

/** Schema version incremented whenever the descriptor shape below changes. */
export const SCHEMATIC_GRAMMAR_VERSION = 2;

/** Built-in upright text wrapper commands accepted in micro-math labels. */
export const SCHEMATIC_MATH_WRAPPERS = F(['text', 'mathrm', 'rm'] as const);

/** Built-in single-character escapes and spacing commands accepted in micro-math labels. */
export const SCHEMATIC_MATH_ESCAPES = F(['\\\\', '\\{', '\\}', '\\_', '\\^', '\\,', '\\;', '\\:', '\\ '] as const);

/** Supported wire curve strategies. */
export const SCHEMATIC_CURVE_KINDS = F(['line', 'bezier', 'ortho'] as const);

/** Built-in TeX-style math symbol commands mapped to the Unicode text `math-label` renders. */
export const SCHEMATIC_MATH_COMMANDS: Readonly<Record<string, string>> = MATH_SYMBOLS;

/** Formal contract for `schemd` Markdown fences. */
export const SCHEMATIC_FENCE_SCHEMA: Readonly<{
	keyword: 'schemd';
	attributes: Readonly<{
		bounds: Readonly<{ required: false; default: 'auto'; pattern: '^(?:auto|\\d+x\\d+)$'; minBound: 64; maxBound: 1048576 }>;
		title: Readonly<{ required: false; minLength: 1; maxLength: 512 }>;
		labels: Readonly<{ required: false; default: 'both'; values: typeof SCHEMATIC_LABEL_MODES }>;
		standard: Readonly<{ required: false; default: 'ieee'; values: typeof SCHEMATIC_STANDARDS }>;
	}>;
}> = F({
	keyword: 'schemd',
	attributes: F({
		bounds: F({ required: false, default: 'auto', pattern: '^(?:auto|\\d+x\\d+)$', minBound: MIN_SCHEMATIC_BOUND, maxBound: MAX_SCHEMATIC_BOUND }),
		title: F({ required: false, minLength: 1, maxLength: MAX_TITLE_LENGTH }),
		labels: F({ required: false, default: 'both', values: SCHEMATIC_LABEL_MODES }),
		standard: F({ required: false, default: 'ieee', values: SCHEMATIC_STANDARDS })
	})
});

/** Formal contract for declaration placement clauses and draft defaults. */
export const SCHEMATIC_PLACEMENT_SCHEMA: Readonly<{
	forms: readonly ['absolute', 'relative', 'unplaced'];
	relations: typeof SCHEMATIC_PLACEMENT_KINDS;
	directions: readonly ['right-of', 'left-of', 'above', 'below'];
	alignments: readonly ['aligned-x', 'aligned-y'];
	defaults: Readonly<{ horizontalGap: 160; verticalGap: 140; draftPinGap: 100; draftClearance: 30; draftOrigin: 80; draftBandWidth: 960 }>;
}> = F({
	forms: F(['absolute', 'relative', 'unplaced'] as const),
	relations: SCHEMATIC_PLACEMENT_KINDS,
	directions: F(['right-of', 'left-of', 'above', 'below'] as const),
	alignments: F(['aligned-x', 'aligned-y'] as const),
	defaults: F({
		horizontalGap: PLACEMENT_HORIZONTAL_GAP,
		verticalGap: PLACEMENT_VERTICAL_GAP,
		draftPinGap: DRAFT_PIN_GAP,
		draftClearance: DRAFT_CLEARANCE,
		draftOrigin: DRAFT_ORIGIN,
		draftBandWidth: DRAFT_BAND_WIDTH
	})
});

const enumOpt = <T extends readonly string[]>(values: T) => F({ type: 'enum' as const, values });

/** Formal contract for connection option brackets `[...]`. */
export const SCHEMATIC_CONNECTION_SCHEMA: Readonly<{
	curves: typeof SCHEMATIC_CURVE_KINDS;
	defaultCurve: 'line';
	strokeStyles: readonly ['solid', 'dashed'];
	flags: readonly ['trunk', 'arrow', 'dot'];
	signalKinds: typeof SCHEMATIC_SIGNAL_KINDS;
	markers: typeof SCHEMATIC_SIGNAL_MARKERS;
	relations: typeof UML_RELATION_KINDS;
	keyValueOptions: Readonly<{
		'marker-start': Readonly<{ type: 'enum'; values: typeof SCHEMATIC_SIGNAL_MARKERS }>;
		'marker-end': Readonly<{ type: 'enum'; values: typeof SCHEMATIC_SIGNAL_MARKERS }>;
		relation: Readonly<{ type: 'enum'; values: typeof UML_RELATION_KINDS }>;
		signal: Readonly<{ type: 'enum'; values: typeof SCHEMATIC_SIGNAL_KINDS }>;
		label: Readonly<{ type: 'text'; minLength: 1; maxLength: 256 }>;
		net: Readonly<{ type: 'identifier'; pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }>;
		width: Readonly<{ type: 'integer'; min: 1; max: 256 }>;
	}>;
}> = F({
	curves: SCHEMATIC_CURVE_KINDS,
	defaultCurve: 'line' as const,
	strokeStyles: F(['solid', 'dashed'] as const),
	flags: F(['trunk', 'arrow', 'dot'] as const),
	signalKinds: SCHEMATIC_SIGNAL_KINDS,
	markers: SCHEMATIC_SIGNAL_MARKERS,
	relations: UML_RELATION_KINDS,
	keyValueOptions: F({
		'marker-start': enumOpt(SCHEMATIC_SIGNAL_MARKERS),
		'marker-end': enumOpt(SCHEMATIC_SIGNAL_MARKERS),
		relation: enumOpt(UML_RELATION_KINDS),
		signal: enumOpt(SCHEMATIC_SIGNAL_KINDS),
		label: F({ type: 'text' as const, minLength: 1, maxLength: 256 }),
		net: F({ type: 'identifier' as const, pattern: NET_PAT }),
		width: F({ type: 'integer' as const, min: 1, max: 256 })
	})
});

export { SCHEMATIC_ANNOTATION_SCHEMA };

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
	readonly annotation: typeof SCHEMATIC_ANNOTATION_SCHEMA;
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
export const SCHEMATIC_LANGUAGE_DESCRIPTOR: SchematicLanguageDescriptor = F({
	version: SCHEMATIC_GRAMMAR_VERSION,
	identifiers: F({ component: ID_PAT, port: PORT_PAT, colorAlias: '^[A-Za-z][A-Za-z0-9-]{0,63}$' }),
	colors: F({
		semantic: SEMANTIC_COLORS,
		forms: F('#<semantic> #rgb #rgba #rrggbb #rrggbbaa rgb(...) rgba(...) hsl(...) hsla(...) #<alias>'.split(' '))
	}),
	limits: SCHEMATIC_LIMITS,
	fence: SCHEMATIC_FENCE_SCHEMA,
	placement: SCHEMATIC_PLACEMENT_SCHEMA,
	connection: SCHEMATIC_CONNECTION_SCHEMA,
	annotation: SCHEMATIC_ANNOTATION_SCHEMA,
	subcircuit: F({
		header: 'subcircuit <name> [param="default" ...] {',
		expose: 'expose <terminal> = <component>.<port>',
		placeholder: '{{param}}',
		instance: '<name>:<id> at (<x>, <y>) [param="value" ...]'
	}),
	math: F({ symbols: SCHEMATIC_MATH_COMMANDS, wrappers: SCHEMATIC_MATH_WRAPPERS, escapes: SCHEMATIC_MATH_ESCAPES }),
	components: SCHEMATIC_COMPONENT_SCHEMAS
});

const quotedList = (items: readonly string[]): string => items.map((item) => `"${item}"`).join(' | ');

const EBNF_ENDPOINT = 'ident , "." , port-ident';
const EBNF_ARROW = ' , [ ws ] , "->" , [ ws ] , ';
const EBNF_REFERENCE = ` , ws , endpoint${EBNF_ARROW}endpoint , [ ws , color ] , [ ws , `;
const GBNF_PAIR = 'ident "." port-ident ws? "->" ws? ident "." port-ident';
const GBNF_REFERENCE = ` ws ${GBNF_PAIR} (ws color)? (ws "[" ws? `;
const EBNF_CONNECTORS = 'expose-stmt | annotation | connection | component | empty ) ;';

/** Build a deterministic EBNF grammar for the `schemd` DSL. */
export function buildSchemdEbnf(): string {
	return [
		`(* schemd DSL grammar v${SCHEMATIC_GRAMMAR_VERSION} *)`,
		'document        = { line , newline } , [ line ] ;',
		`line            = [ ws ] , ( comment | subcircuit-def | ${EBNF_CONNECTORS}`,
		'comment         = ( "//" | "#" ) , { any-char-except-newline } ;',
		'fence           = "schemd" , { ws , fence-attr } ;',
		'fence-attr      = "bounds=\\"" , ( "auto" | uint , "x" , uint ) , "\\""',
		'                | "title=\\"" , text , "\\""',
		`                | "labels=\\"" , ( ${quotedList(SCHEMATIC_LABEL_MODES)} ) , "\\""`,
		`                | "standard=\\"" , ( ${quotedList(SCHEMATIC_STANDARDS)} ) , "\\"" ;`,
		'',
		'subcircuit-def  = "subcircuit" , ws , ident , [ ws , "[" , param-list , "]" ] , ws , "{" , newline ,',
		'                  { subcircuit-line , newline } , [ ws ] , "}" ;',
		`subcircuit-line = [ ws ] , ( comment | ${EBNF_CONNECTORS}`,
		'param-list      = param-item , { ws , param-item } ;',
		'param-item      = ident , [ "=" , quoted ] ;',
		`expose-stmt     = "expose" , ws , port-ident , ws , "=" , ws , ${EBNF_ENDPOINT} ;`,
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
		`connection      = ${EBNF_ENDPOINT}${EBNF_ARROW}${EBNF_ENDPOINT} , ws , color , [ ws , conn-options ] ;`,
		'conn-options    = "[" , [ conn-token , { ws , conn-token } ] , "]" ;',
		'conn-token      = curve | stroke-style | signal-kind | uml-relation | "trunk" | "arrow" | "dot"',
		'                | "marker-start=" , marker | "marker-end=" , marker',
		'                | "relation=" , uml-relation | "signal=" , signal-kind',
		'                | "label=" , ( quoted | bare-value ) | "net=" , ident | "width=" , uint ;',
		'',
		`annotation      = "voltage" , [ ws , quoted ] , ws , "across"${EBNF_REFERENCE}voltage-options ]`,
		`                | "current" , [ ws , quoted ] , ws , "along"${EBNF_REFERENCE}current-options ] ;`,
		`endpoint        = ${EBNF_ENDPOINT} ;`,
		'voltage-options = "[" , voltage-opt , { ws , voltage-opt } , "]" ;',
		'voltage-opt     = "side=" , annotation-side | "style=" , annotation-style ;',
		'current-options = "[" , current-opt , { ws , current-opt } , "]" ;',
		'current-opt     = "side=" , annotation-side | "pos=" , annotation-pos ;',
		`annotation-side = ${quotedList(ANNOTATION_SIDES)} ;`,
		`annotation-style = ${quotedList(ANNOTATION_STYLES)} ;`,
		`annotation-pos  = ${quotedList(ANNOTATION_POSITIONS)} ;`,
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
		'line ::= ws? (comment | subcircuit-open | subcircuit-close | expose | annotation | connection | component)?',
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
		`connection ::= ${GBNF_PAIR} ws color (ws conn-opts)?`,
		'conn-opts ::= "[" ws? (conn-tok (ws conn-tok)*)? ws? "]"',
		'conn-tok ::= curve | "solid" | "dashed" | signal-kind | uml-relation | "trunk" | "arrow" | "dot" | ("marker-start=" | "marker-end=") marker | "relation=" uml-relation | "signal=" signal-kind | "label=" (quoted | bare) | "net=" ident | "width=" uint',
		`annotation ::= ("voltage" (ws quoted)? ws "across"${GBNF_REFERENCE}voltage-opt (ws voltage-opt)* ws? "]")? | "current" (ws quoted)? ws "along"${GBNF_REFERENCE}current-opt (ws current-opt)* ws? "]")?)`,
		'voltage-opt ::= "side=" annotation-side | "style=" annotation-style',
		'current-opt ::= "side=" annotation-side | "pos=" annotation-pos',
		`annotation-side ::= ${quotedList(ANNOTATION_SIDES)}`,
		`annotation-style ::= ${quotedList(ANNOTATION_STYLES)}`,
		`annotation-pos ::= ${quotedList(ANNOTATION_POSITIONS)}`,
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

const sObj = (properties: Record<string, unknown>, required?: readonly string[]) => ({
	type: 'object',
	additionalProperties: false,
	...(required === undefined ? {} : { required }),
	properties
});
const sPat = (pattern: string) => ({ type: 'string', pattern });
const sStr = (minLength: number, maxLength?: number) => ({ type: 'string', minLength, ...(maxLength === undefined ? {} : { maxLength }) });
const sInt = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });
const sRef = (name: string, minItems?: number) => ({ type: 'array', ...(minItems === undefined ? {} : { minItems }), items: { $ref: `#/$defs/${name}` } });
const sEnum = (items: readonly string[]) => ({ enum: [...items] });

/** Build a Draft 2020-12 JSON Schema describing the canonical structured JSON IR (`@schemd/json`). */
export function buildSchemdJsonSchema(): Readonly<Record<string, unknown>> {
	const bound = sInt(MIN_SCHEMATIC_BOUND, MAX_SCHEMATIC_BOUND);
	const compArr = sRef('component', 1);
	const connArr = sRef('connection');
	const annoArr = sRef('annotation');
	const id = sPat(ID_PAT);
	const port = sPat(PORT_PAT);
	const ep = sPat(EP_PAT);
	const text = sStr(1, 256);
	return {
		$schema: 'https://json-schema.org/draft/2020-12/schema',
		$id: 'https://schemd.johnowolabiidogun.dev/schemas/schemd-ir.v1.json',
		title: 'SchemdDocumentIR',
		...sObj(
			{
				fence: sObj({
					title: text,
					bounds: { oneOf: [{ const: 'auto' }, sObj({ width: bound, height: bound }, ['width', 'height'])] },
					labels: sEnum(SCHEMATIC_LABEL_MODES),
					standard: sEnum(SCHEMATIC_STANDARDS)
				}),
				subcircuits: {
					type: 'array',
					items: sObj(
						{
							name: id,
							params: { type: 'object', additionalProperties: { type: ['string', 'null'] } },
							components: compArr,
							connections: connArr,
							annotations: annoArr,
							expose: { type: 'object', additionalProperties: ep }
						},
						['name', 'components']
					)
				},
				components: compArr,
				connections: connArr,
				annotations: annoArr
			},
			['components']
		),
		$defs: {
			relation: sObj({ kind: sEnum(SCHEMATIC_PLACEMENT_KINDS), ref: id, port, gap: { type: 'number', minimum: 0 }, at: port }, ['kind', 'ref']),
			component: sObj(
				{
					kind: id,
					id,
					label: { type: 'string' },
					at: sObj({ x: { type: 'number' }, y: { type: 'number' } }, ['x', 'y']),
					placement: sRef('relation', 1),
					color: sStr(1),
					options: { type: 'object', additionalProperties: { type: ['string', 'number'] } }
				},
				['kind', 'id']
			),
			connection: sObj(
				{
					from: ep,
					to: ep,
					color: sStr(1),
					curve: sEnum(SCHEMATIC_CURVE_KINDS),
					dashed: { type: 'boolean' },
					signal: sEnum(SCHEMATIC_SIGNAL_KINDS),
					relation: sEnum(UML_RELATION_KINDS),
					markerStart: sEnum(SCHEMATIC_SIGNAL_MARKERS),
					markerEnd: sEnum(SCHEMATIC_SIGNAL_MARKERS),
					net: sPat(NET_PAT),
					width: sInt(1, 256),
					trunk: { type: 'boolean' },
					label: text
				},
				['from', 'to']
			),
			annotation: {
				oneOf: ANNOTATION_QUANTITIES.map((quantity) => sObj({
					quantity: { const: quantity }, label: text, from: ep, to: ep,
					color: sStr(1), side: sEnum(ANNOTATION_SIDES),
					...(quantity === 'voltage' ? { style: sEnum(ANNOTATION_STYLES) } : { pos: sEnum(ANNOTATION_POSITIONS) })
				}, ['quantity', 'from', 'to']))
			}
		}
	};
}
