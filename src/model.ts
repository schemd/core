/**
 * Public abstract-syntax-tree and compiler option contracts for `schemd`.
 *
 * The declarations in this module are deliberately data-only. They can be
 * imported with `import type` by hosts without initializing a renderer,
 * Markdown parser, browser API, or DOM implementation.
 *
 * @packageDocumentation
 */

import type { ComponentBase } from './types.js';

type Words<S extends string> = S extends `${infer H} ${infer T}` ? readonly [H, ...Words<T>] : readonly [S];
const w = <const S extends string>(s: S): Words<S> => s.split(' ') as unknown as Words<S>;

/** Passive two-terminal component keywords accepted by the DSL. */
export const PASSIVE_KINDS = /* @__PURE__ */ w('resistor capacitor inductor');
/** A supported passive two-terminal component keyword. */
export type PassiveKind = (typeof PASSIVE_KINDS)[number];
/** Compact variant registry shared by the three passive families. */
export const PASSIVE_TYPES = /* @__PURE__ */ w('fixed variable rheostat potentiometer thermistor ldr polarized coupled transformer');
/** A validated passive construction variant. */
export type PassiveType = (typeof PASSIVE_TYPES)[number];

/** Discrete analog and boundary component keywords accepted by the DSL. */
export const ANALOG_KINDS = /* @__PURE__ */ w('diode transistor port ground');
/** A supported discrete analog or boundary component keyword. */
export type AnalogKind = (typeof ANALOG_KINDS)[number];

/** Valid diode construction variants. */
export const DIODE_TYPES = /* @__PURE__ */ w('standard schottky zener led photodiode varactor scr triac');
/** A diode construction variant selected by the `type` attribute. */
export type DiodeType = (typeof DIODE_TYPES)[number];

/** Valid bipolar and field-effect transistor variants. */
export const TRANSISTOR_TYPES = /* @__PURE__ */ w('npn pnp nmos pmos njfet pjfet nigbt pigbt');
/** A transistor variant selected by the `type` attribute. */
export type TransistorType = (typeof TRANSISTOR_TYPES)[number];
/** Transistor enclosure styles, default first. */
export const TRANSISTOR_ENCLOSURES = /* @__PURE__ */ w('circle none');
/** The optional outline around a transistor. */
export type TransistorEnclosure = (typeof TRANSISTOR_ENCLOSURES)[number];

/** Values of the `mirror` option, default first. */
export const SCHEMATIC_MIRRORS = /* @__PURE__ */ w('false true');

/** Valid electrical ground symbol styles. */
export const GROUND_STYLES = /* @__PURE__ */ w('chassis earth signal');
/** A ground symbol style selected by the `style` attribute. */
export type GroundStyle = (typeof GROUND_STYLES)[number];

/** Classical logic gate keywords supported by the vector renderer. */
export const ELECTRICAL_COMPONENT_KINDS = /* @__PURE__ */ w('source junction testpoint connector power switch protection amplifier resonator meter load');
export type ElectricalComponentKind = (typeof ELECTRICAL_COMPONENT_KINDS)[number];
export const SOURCE_TYPES = /* @__PURE__ */ w('voltage-dc voltage-ac voltage-pulse current-dc current-ac battery vcvs vccs ccvs cccs');
export type SourceType = (typeof SOURCE_TYPES)[number];
export const POWER_TYPES = /* @__PURE__ */ w('vcc vdd vss positive negative');
export type PowerType = (typeof POWER_TYPES)[number];
export const SWITCH_TYPES = /* @__PURE__ */ w('spst spst-closed spdt pushbutton pushbutton-nc relay');
export type SwitchType = (typeof SWITCH_TYPES)[number];
export const PROTECTION_TYPES = /* @__PURE__ */ w('fuse breaker');
export type ProtectionType = (typeof PROTECTION_TYPES)[number];
export const AMPLIFIER_TYPES = /* @__PURE__ */ w('opamp comparator instrumentation');
export type AmplifierType = (typeof AMPLIFIER_TYPES)[number];
export const RESONATOR_TYPES = /* @__PURE__ */ w('crystal ceramic');
export type ResonatorType = (typeof RESONATOR_TYPES)[number];
export const METER_TYPES = /* @__PURE__ */ w('voltmeter ammeter');
export type MeterType = (typeof METER_TYPES)[number];
export const LOAD_TYPES = /* @__PURE__ */ w('lamp motor speaker buzzer');
export type LoadType = (typeof LOAD_TYPES)[number];
/** Core style for two-winding transformer symbols. */
export const TRANSFORMER_CORES = /* @__PURE__ */ w('iron air');
/** Transformer magnetic core symbol style. */
export type TransformerCore = (typeof TRANSFORMER_CORES)[number];
/** Polarity dot convention for two-winding transformer symbols. */
export const TRANSFORMER_DOTS = /* @__PURE__ */ w('none same opposite');
/** Transformer winding polarity dot placement. */
export type TransformerDots = (typeof TRANSFORMER_DOTS)[number];

/** Classical logic gates with IEEE- and IEC-style vector contours. */
export const CLASSICAL_GATE_KINDS = /* @__PURE__ */ w('nand nor xor xnor and or not');
/** A supported classical logic gate keyword. */
export type ClassicalGateKind = (typeof CLASSICAL_GATE_KINDS)[number];

/** Native and polymorphic quantum operator keywords. */
export const DIGITAL_COMPONENT_KINDS = /* @__PURE__ */ w('buffer logic clock flipflop mux encoder decoder register counter adder comparator bus');
export type DigitalComponentKind = (typeof DIGITAL_COMPONENT_KINDS)[number];
export const BUFFER_TYPES = /* @__PURE__ */ w('plain tristate tristate-inverter schmitt schmitt-inverter');
export type BufferType = (typeof BUFFER_TYPES)[number];
export const LOGIC_STATES = /* @__PURE__ */ w('high low unknown high-z');
export type LogicState = (typeof LOGIC_STATES)[number];
export const FLIPFLOP_TYPES = /* @__PURE__ */ w('sr-latch d-latch d jk t');
export type FlipFlopType = (typeof FLIPFLOP_TYPES)[number];
export const MUX_TYPES = /* @__PURE__ */ w('mux demux');
export type MuxType = (typeof MUX_TYPES)[number];
export const ADDER_TYPES = /* @__PURE__ */ w('half full');
export type AdderType = (typeof ADDER_TYPES)[number];
export const BUS_TYPES = /* @__PURE__ */ w('tap splitter joiner');
export type BusType = (typeof BUS_TYPES)[number];

/** Native, named, and polymorphic quantum operator keywords. */
export const NAMED_QUANTUM_GATE_KINDS = /* @__PURE__ */ w('xgate ygate zgate sgate sdg tgate tdg sx phase rx ry rz ugate');
export type NamedQuantumGateKind = (typeof NAMED_QUANTUM_GATE_KINDS)[number];
export const QUANTUM_SPECIAL_KINDS = /* @__PURE__ */ w('measure reset prepare swap control cz cphase toffoli controlled barrier delay classical-bit classical-register');
export type QuantumSpecialKind = (typeof QUANTUM_SPECIAL_KINDS)[number];
export const QUANTUM_GATE_KINDS = /* @__PURE__ */ (() => [
	'hadamard',
	'cnot',
	'qgate',
	...NAMED_QUANTUM_GATE_KINDS
] as const)();
/** A supported native or polymorphic quantum gate keyword. */
export type QuantumGateKind = (typeof QUANTUM_GATE_KINDS)[number];

/** First-class UML node keywords spanning structural and behavioral diagrams. */
export const UML_COMPONENT_KINDS = /* @__PURE__ */ w(
	'class interface provided-interface required-interface enumeration datatype object component component-port artifact node device execution system actor usecase state lifeline action decision merge fork join activity-final flow-final object-node send-signal receive-signal partition activation destruction fragment interaction gate found lost choice state-junction history entry exit terminate region note package initial final'
);
/** A supported UML node keyword. */
export type UmlComponentKind = (typeof UML_COMPONENT_KINDS)[number];

/** Complete, collision-free component keyword registry. */
export const COMPONENT_KINDS = /* @__PURE__ */ (() => [
	...PASSIVE_KINDS,
	...ANALOG_KINDS,
	...ELECTRICAL_COMPONENT_KINDS,
	...CLASSICAL_GATE_KINDS,
	...DIGITAL_COMPONENT_KINDS,
	...QUANTUM_GATE_KINDS,
	...QUANTUM_SPECIAL_KINDS,
	...UML_COMPONENT_KINDS,
	'ic',
	'transformer'
] as const)();
/** Any component keyword that can begin a declaration. */
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

/** Built-in semantic color tokens that hosts can theme through CSS. */
export const SEMANTIC_COLORS = /* @__PURE__ */ w('amber blue cyan purple slate emerald');
/** A built-in semantic color token. */
export type SemanticColor = (typeof SEMANTIC_COLORS)[number];

/**
 * Sanitized color representation produced by the lexer.
 *
 * `token` values become stable theme classes, `css` values are validated CSS
 * color literals, and `alias` values resolve through a host-provided custom
 * property rather than being emitted as arbitrary markup.
 */
export type SchematicColor =
	| { kind: 'token'; value: SemanticColor }
	| { kind: 'css'; value: string }
	| { kind: 'alias'; value: string };

/** Intrinsic SVG canvas dimensions declared by a `schemd` fence. */
export interface SchematicBounds {
	/** Horizontal viewBox extent in coordinate units. */
	width: number;
	/** Vertical viewBox extent in coordinate units. */
	height: number;
}

/**
 * Host-imposed resource budget for one compilation.
 *
 * Every field is optional and every omitted field keeps the compiler default,
 * so passing nothing compiles exactly as before. Component and connection
 * counts are unbounded by default: a diagram is limited by what it can place,
 * not by an arbitrary ceiling. A host compiling source it did not write — a
 * Markdown fence from a comment, a pull request, a CMS — should set the ones it
 * cares about, because rejecting an oversized document early is far cheaper
 * than routing it.
 *
 * Values are enforced, not advisory, and are not clamped to the defaults: a
 * host that raises one has decided it can afford the allocation.
 */
export interface SchematicLimitOptions {
	/** Maximum component declarations. Default: unlimited. */
	readonly components?: number;
	/** Maximum directed connections. Default: unlimited. */
	readonly connections?: number;
	/** Maximum UTF-16 source characters read in one pass. */
	readonly sourceCharacters?: number;
	/** Maximum orthogonal intersections before the crossing pass gives up. */
	readonly wireCrossings?: number;
	/** Maximum UTF-8 bytes of generated markup. */
	readonly svgOutputBytes?: number;
	/** Longest chain of relative placements resolved in one document. */
	readonly placementDepth?: number;
	/** Maximum routing passes; `1` disables rip-up retries. */
	readonly routingAttempts?: number;
	/** Maximum directed voltage/current annotations. Default: `512`. */
	readonly maxAnnotations?: number;
}

/**
 * The sheet a drawing occupies: its top-left corner and size, in coordinate units.
 *
 * A document compiled against declared bounds has a sheet of `0, 0, width,
 * height`. A document compiled with no bounds, or `bounds: 'auto'`, gets the
 * smallest integer sheet that holds every part, label and wire with a fixed margin, so its
 * corner is wherever the drawing begins.
 */
export interface SchematicSheet {
	/** Left edge of the viewBox. */
	readonly x: number;
	/** Top edge of the viewBox. */
	readonly y: number;
	/** Horizontal viewBox extent. */
	readonly width: number;
	/** Vertical viewBox extent. */
	readonly height: number;
}

/** Visibility of default designators (`id`) and author-supplied labels on non-UML components. */
export const SCHEMATIC_LABEL_MODES = /* @__PURE__ */ w('both value id none');
/** Which component texts are rendered and reserved in layout. */
export type SchematicLabelMode = (typeof SCHEMATIC_LABEL_MODES)[number];

/** Side where a non-UML component places its visible designator and label. */
export const SCHEMATIC_LABEL_POSITIONS = /* @__PURE__ */ w('auto top bottom left right');
/** Component text placement relative to the symbol body. */
export type SchematicLabelPosition = (typeof SCHEMATIC_LABEL_POSITIONS)[number];

/** Drafting standard for resistors, fixed inductors, and classical logic gates. */
export const SCHEMATIC_STANDARDS = /* @__PURE__ */ w('ieee iec');
/** Supported drafting standard (`'ieee'` coil/zigzag/distinctive or `'iec'` rectangular). */
export type SchematicStandard = (typeof SCHEMATIC_STANDARDS)[number];

/** Built-in self-contained colour presets for standalone/CSP-safe SVG output. */
export const SCHEMATIC_PALETTES = /* @__PURE__ */ w('light dark');
/** Built-in palette preset name. */
export type SchematicPalettePreset = (typeof SCHEMATIC_PALETTES)[number];

/** Validated metadata parsed from a fenced `schemd` declaration. */
export interface SchematicFence {
	/**
	 * Static dimensions used to reserve layout space before browser paint.
	 * Left out, or `'auto'`, the compiler measures the sheet from the drawing.
	 */
	bounds?: SchematicBounds | 'auto';
	/** Accessible diagram title, supplied explicitly or by the host default. */
	title: string;
	/** Default label visibility for non-UML components; omitted defaults to `'both'`. */
	labels?: SchematicLabelMode;
	/** Default drafting standard for resistors, fixed inductors, and classical logic gates; omitted defaults to `'ieee'`. */
	standard?: SchematicStandard;
	/** Optional per-compilation resource budget; omitted fields keep defaults. */
	limits?: SchematicLimitOptions;
}

/** Absolute point in the declared schematic coordinate system. */
export interface SchematicPoint {
	/** Horizontal coordinate. */
	x: number;
	/** Vertical coordinate. */
	y: number;
}

/**
 * Placement relations a declaration may state instead of absolute coordinates.
 *
 * The four directions position one edge against another and accept an optional
 * `by` gap; the two alignments copy a single axis and take no gap. Both forms
 * lower to an `at (x, y)` the compiler resolves before anything downstream runs,
 * so nothing past the parser can observe which form an author wrote.
 */
export const SCHEMATIC_PLACEMENT_KINDS = /* @__PURE__ */ w('right-of left-of above below aligned-x aligned-y');
/** One relation in a declaration's placement clause. */
export type SchematicPlacementKind = (typeof SCHEMATIC_PLACEMENT_KINDS)[number];

/** A single relative-placement constraint against one other declaration. */
export interface SchematicPlacementRelation {
	/** Which edge or axis this relation constrains. */
	readonly kind: SchematicPlacementKind;
	/** Document-unique id of the component this relation is measured from. */
	readonly ref: string;
	/** Canonical terminal, when the author wrote `id.port` rather than `id`. */
	readonly port?: string;
	/** Author-supplied `by` distance; absence means the axis default. */
	readonly gap?: number;
	/**
	 * The subject's own canonical terminal that an alignment lines up, when the
	 * author wrote `aligned-y with B.out at in2`; absence aligns the subject's origin.
	 */
	readonly at?: string;
}

/** Author-facing quarter-turn orientations for direction-sensitive components. */
export const SCHEMATIC_ORIENTATIONS = /* @__PURE__ */ w('right down left up');
/** A direction-sensitive component's canonical quarter-turn orientation. */
export type SchematicOrientation = (typeof SCHEMATIC_ORIENTATIONS)[number];
/** Compact clockwise quarter-turn count used by exact layout arithmetic. */
export type SchematicQuarterTurn = 0 | 1 | 2 | 3;

/**
 * How a block takes its height from its wires: `wires` lines each terminal up
 * with the terminal wired to it, so straight wires stay straight.
 */
export type SchematicFit = 'wires';

/**
 * Where a fitted block's terminals landed, as offsets in diagram units from
 * the block's centre. Present only on a part declared with `fit=wires`, once
 * its wires are known.
 */
export interface SchematicFittedRows {
	/** Left-side terminals, top to bottom. */
	readonly left: readonly number[];
	/** Right-side terminals, top to bottom. */
	readonly right: readonly number[];
}

/** Shared metadata for symbols whose canonical geometry supports quarter turns. */
export interface DirectionalComponentBase extends ComponentBase {
	/** Explicit orientation; absence preserves the legacy canonical direction. */
	orientation?: SchematicOrientation;
}

/** Parsed resistor, capacitor, or two-terminal inductor component. */
export interface PassiveComponent extends DirectionalComponentBase {
	/** Specific two-terminal passive kind. */
	kind: PassiveKind;
	/** Non-default construction variant; absence means fixed. */
	passiveType?: PassiveType;
	/** Non-default drafting standard (`'iec'` rectangular) for resistors and fixed inductors; absence means `'ieee'`. */
	standard?: SchematicStandard;
}

/** Parsed two-winding transformer with independent primary and secondary terminal pairs. */
export interface TransformerComponent extends DirectionalComponentBase {
	/** Discriminant for two-winding transformer components. */
	kind: 'transformer';
	/** Magnetic core rendering style (`'iron'` draws core bars; `'air'` omits them). */
	core: TransformerCore;
	/** Optional winding polarity dots (`'none'`, `'same'`, or `'opposite'`). */
	dots: TransformerDots;
}

/** Parsed diode with its selected physical symbol variant. */
export interface DiodeComponent extends DirectionalComponentBase {
	/** Discriminant for diode components. */
	kind: 'diode';
	/** Standard, Schottky, Zener, or LED vector treatment. */
	diodeType: DiodeType;
}

/** Parsed bipolar or field-effect transistor. */
export interface TransistorComponent extends DirectionalComponentBase {
	/** Discriminant for transistor components. */
	kind: 'transistor';
	/** Electrical device family and polarity. */
	transistorType: TransistorType;
	/** Omitted for the default circular enclosure. */
	enclosure?: TransistorEnclosure;
	/** Whether the part is reflected across its own axis before `orientation` turns it; omitted when it is not. */
	mirror?: boolean;
}

/** Parsed system-boundary input/output terminal. */
export interface PortComponent extends DirectionalComponentBase {
	/** Discriminant for boundary ports. */
	kind: 'port';
	/** Optional bus width; absence is a scalar port. */
	width?: number;
}

/** Parsed zero-volt reference symbol. */
export interface GroundComponent extends DirectionalComponentBase {
	/** Discriminant for ground references. */
	kind: 'ground';
	/** Chassis, earth, or signal-ground visual form. */
	groundStyle: GroundStyle;
}

/** Variant value accepted by one of the compact electrical symbol families. */
export type ElectricalVariant =
	| SourceType
	| PowerType
	| SwitchType
	| ProtectionType
	| AmplifierType
	| ResonatorType
	| MeterType
	| LoadType;

/** Parsed source, switch, functional block, load, or electrical node. */
export interface ElectricalComponent extends DirectionalComponentBase {
	kind: ElectricalComponentKind;
	/** Family-specific validated variant; absent only for junction/testpoint/connector. */
	variant?: ElectricalVariant;
	/** Amplifiers only: whether the part is reflected, as on a transistor. */
	mirror?: boolean;
}

/** Parsed IEEE- or IEC-style classical logic gate. */
export interface ClassicalGateComponent extends DirectionalComponentBase {
	/** Logic operation represented by the gate. */
	kind: ClassicalGateKind;
	/** Validated number of addressable input pins, from 1 through 32. */
	inputs: number;
	/** Validated number of addressable output pins, from 1 through 32. */
	outputs: number;
	/** Symbol convention used when generating the gate contour. */
	standard: 'ieee' | 'iec';
}

/** Compact digital block normalized from storage, selection, arithmetic, and bus keywords. */
export interface DigitalComponent extends DirectionalComponentBase {
	kind: DigitalComponentKind;
	/** Family-specific variant such as tristate, D flip-flop, or splitter. */
	variant?: BufferType | LogicState | FlipFlopType | MuxType | AdderType | BusType;
	/** Validated logical input count. */
	inputs: number;
	/** Validated logical output count. */
	outputs: number;
	/** Scalar width or bus width represented by relevant terminals. */
	width: number;
	/** Deterministic body dimensions used by ports, obstacles, and SVG generation. */
	bodyWidth: number;
	bodyHeight: number;
	/** Declared `fit=wires`: the side terminals follow their wires. */
	fit?: SchematicFit;
	/** Where the side terminals landed once fitted. */
	rows?: SchematicFittedRows;
}

/** Parsed native or user-labelled quantum operator. */
export interface QuantumGateComponent extends DirectionalComponentBase {
	/** Quantum operator family. */
	kind: QuantumGateKind;
	/** Optional operator parameter rendered through the micro-math pipeline. */
	parameter?: string;
	/** Optional compact matrix description. */
	matrix?: string;
	/** Optional phase expression. */
	phase?: string;
	/** Declared `fit=wires` (CNOT only): each rail follows its qubit's wire. */
	fit?: SchematicFit;
	/** CNOT rail offsets from the centre, control first, once fitted. */
	rails?: readonly number[];
}

/** Non-unitary, multi-wire, control, timing, or classical quantum-circuit primitive. */
export interface QuantumSpecialComponent extends DirectionalComponentBase {
	kind: QuantumSpecialKind;
	/** Positive or negative standalone/embedded control marker. */
	controlType?: 'positive' | 'negative' | 'classical';
	/** Operator rendered at the target of a generalized controlled gate. */
	operator?: string;
	/** Number of control tracks. */
	controls: number;
	/** Number of target tracks. */
	targets: number;
	/** Total parallel tracks accepted by barriers, delays, and registers. */
	wires: number;
	/** Classical register width, or one for scalar quantum/classical nodes. */
	width: number;
	/** Declared `fit=wires` on a multi-track gate: each rail follows its qubit's wire. */
	fit?: SchematicFit;
	/** Rail offsets from the centre in track order, once fitted. */
	rails?: readonly number[];
}

/** Pin names registered on each side of a polymorphic integrated circuit. */
export interface IntegratedCircuitPins {
	/** Pins distributed from top to bottom on the left edge. */
	left: readonly string[];
	/** Pins distributed from top to bottom on the right edge. */
	right: readonly string[];
	/** Pins distributed from left to right on the top edge. */
	top: readonly string[];
	/** Pins distributed from left to right on the bottom edge. */
	bottom: readonly string[];
}

/** Parsed custom multi-terminal integrated-circuit block. */
export interface IcComponent extends DirectionalComponentBase {
	/** Discriminant for custom integrated circuits and architecture blocks. */
	kind: 'ic';
	/** Addressable, side-aware pin registry. */
	pins: IntegratedCircuitPins;
	/** Computed body width that preserves label and pin clearances. */
	bodyWidth: number;
	/** Computed body height derived from the longest pin list. */
	bodyHeight: number;
	/** Declared `fit=wires`: the left and right pins follow their wires. */
	fit?: SchematicFit;
	/** Where the left and right pins landed once fitted. */
	rows?: SchematicFittedRows;
}

/** Descriptive alias for a parsed integrated-circuit block. */
export type IntegratedCircuitComponent = IcComponent;

/** Parsed UML class with independently sized attribute and operation compartments. */
export interface UmlClassComponent extends ComponentBase {
	/** UML class node discriminant. */
	kind: 'class' | 'interface' | 'enumeration' | 'datatype' | 'object';
	/** Optional stereotype displayed above the class name. */
	stereotype?: string;
	/** Attribute declarations in source order. */
	attributes: readonly string[];
	/** Operation declarations in source order. */
	operations: readonly string[];
	/** Deterministic box width derived from all visible rows. */
	bodyWidth: number;
	/** Deterministic three-compartment box height. */
	bodyHeight: number;
}

/** Parsed UML state with optional behavior rows. */
export interface UmlStateComponent extends ComponentBase {
	kind: 'state';
	/** Entry, do, exit, or author-defined behavior rows. */
	details: readonly string[];
	bodyWidth: number;
	bodyHeight: number;
}

/** Parsed UML ellipse, note, package, or sequence lifeline. */
export interface UmlSizedComponent extends ComponentBase {
	kind:
		| 'usecase'
		| 'lifeline'
		| 'note'
		| 'package'
		| 'component'
		| 'artifact'
		| 'node'
		| 'device'
		| 'execution'
		| 'system'
		| 'action'
		| 'object-node'
		| 'partition'
		| 'activation'
		| 'fragment'
		| 'interaction'
		| 'region';
	bodyWidth: number;
	bodyHeight: number;
}

/** Parsed UML actor figure. */
export interface UmlActorComponent extends ComponentBase {
	kind: 'actor';
}

/** Parsed UML initial or final pseudostate. */
export interface UmlPseudostateComponent extends ComponentBase {
	kind:
		| 'initial'
		| 'final'
		| 'provided-interface'
		| 'required-interface'
		| 'component-port'
		| 'decision'
		| 'merge'
		| 'fork'
		| 'join'
		| 'activity-final'
		| 'flow-final'
		| 'send-signal'
		| 'receive-signal'
		| 'destruction'
		| 'gate'
		| 'found'
		| 'lost'
		| 'choice'
		| 'state-junction'
		| 'history'
		| 'entry'
		| 'exit'
		| 'terminate';
	/** History depth; present only on history pseudostates. */
	variant?: 'shallow' | 'deep';
}

/** Every UML component accepted by the compiler. */
export type UmlComponent =
	| UmlClassComponent
	| UmlStateComponent
	| UmlSizedComponent
	| UmlActorComponent
	| UmlPseudostateComponent;

/** Discriminated union of every component node accepted by the renderer. */
export type SchematicComponent =
	| PassiveComponent
	| DiodeComponent
	| TransistorComponent
	| PortComponent
	| GroundComponent
	| ElectricalComponent
	| ClassicalGateComponent
	| DigitalComponent
	| QuantumGateComponent
	| QuantumSpecialComponent
	| IcComponent
	| TransformerComponent
	| UmlComponent;

/** UML relationship semantics used to derive line style and endpoint markers. */
export const UML_RELATION_KINDS = /* @__PURE__ */ w('association dependency generalization realization aggregation composition message synchronous asynchronous return control-flow object-flow assembly delegation transition include extend');
/** A supported UML relationship. */
export type UmlRelationKind = (typeof UML_RELATION_KINDS)[number];
/** Electrical signal or a first-class UML relationship. */
export type SchematicRelationKind = 'signal' | UmlRelationKind;

/** Physical/semantic channel carried by a signal connection. */
export const SCHEMATIC_SIGNAL_KINDS = /* @__PURE__ */ w('electrical digital quantum classical');
export type SchematicSignalKind = (typeof SCHEMATIC_SIGNAL_KINDS)[number];

/** Address of one component terminal in a connection declaration. */
export interface SchematicEndpoint {
	/** Document-local component identifier. */
	componentId: string;
	/** Canonicalized port name, including stable aliases such as `in` and `out`. */
	port: string;
}

/** Validated directed signal connection between two component terminals. */
export interface SchematicConnection {
	/** Signal origin. */
	from: SchematicEndpoint;
	/** Signal destination. */
	to: SchematicEndpoint;
	/** Sanitized trace color. */
	color: SchematicColor;
	/** Straight, cubic Bézier, or obstacle-aware orthogonal routing strategy. */
	curve: 'line' | 'bezier' | 'ortho';
	/** Optional marker drawn at the source terminal. */
	markerStart: SchematicSignalMarker;
	/** Optional marker drawn at the destination terminal. */
	markerEnd: SchematicSignalMarker;
	/** Electrical or UML relationship semantics. */
	relation?: SchematicRelationKind;
	/** Non-default signal domain; absence preserves legacy electrical behavior. */
	signalKind?: SchematicSignalKind;
	/** Author-supplied net name joining otherwise disconnected signal segments. */
	net?: string;
	/** Parser-resolved topology identity; unnamed nets use a stable `$N` identifier. */
	netId?: string;
	/** Validated bus/register width; absence denotes a scalar connection. */
	width?: number;
	/**
	 * Parser-resolved end at which a `trunk` connection joins its net's copper.
	 *
	 * Absent unless the author wrote `trunk`. `'from'` means the source terminal
	 * is already wired by an earlier connection, so the drawn trace leaves the
	 * nearest wire of the same net instead of the source terminal itself; `'to'`
	 * is the mirror image for the destination.
	 */
	trunk?: 'from' | 'to';
	/** Optional text centered beside the routed connector. */
	label?: string;
	/** Whether the trace uses the UML dependency dash pattern. */
	dashed?: boolean;
	/** One-based source line used for routing diagnostics. */
	line: number;
}

/** Physical quantity represented by a directed branch or terminal-pair annotation. */
export const ANNOTATION_QUANTITIES = /* @__PURE__ */ w('voltage current');
/** Validated annotation quantity (`'voltage'` or `'current'`). */
export type AnnotationQuantity = (typeof ANNOTATION_QUANTITIES)[number];

/** Side where an annotation places its arrow, signs, and label relative to its target. */
export const ANNOTATION_SIDES = /* @__PURE__ */ w('auto top bottom left right');
/** Validated annotation side placement. */
export type AnnotationSide = (typeof ANNOTATION_SIDES)[number];

/** Visual treatment for a directed voltage reference. */
export const ANNOTATION_STYLES = /* @__PURE__ */ w('arrow signs');
/** Validated voltage annotation style (`'arrow'` or `'signs'`). */
export type AnnotationStyle = (typeof ANNOTATION_STYLES)[number];

/** Longitudinal anchor for a directed current arrow along its branch. */
export const ANNOTATION_POSITIONS = /* @__PURE__ */ w('before mid after');
/** Validated current annotation position (`'before'`, `'mid'`, or `'after'`). */
export type AnnotationPosition = (typeof ANNOTATION_POSITIONS)[number];

/** Validated directed voltage or current reference annotation. */
export interface AnnotationBase {
	/** Micro-math text, or an empty string for an unlabelled reference. */
	readonly label: string;
	/** Reference start terminal (`+` for voltage, arrow tail for current). */
	readonly from: SchematicEndpoint;
	/** Reference end terminal (`-` for voltage, arrow head for current). */
	readonly to: SchematicEndpoint;
	/** Sanitized annotation colour. */
	readonly color: SchematicColor;
	/** Side placement relative to the annotated branch or terminal pair. */
	readonly side: AnnotationSide;
	/** One-based source line that declared this annotation. */
	readonly line: number;
}

/** A reference independent of the part's intrinsic direction and net assignment. */
export type SchematicAnnotation = AnnotationBase & (
	| { readonly quantity: 'voltage'; readonly style: AnnotationStyle; readonly pos?: never }
	| {
			readonly quantity: 'current';
			readonly pos: AnnotationPosition;
			readonly style?: never;
			/** Source-order branch index, absent for a terminal pair on one part. */
			readonly connectionIndex?: number;
	  }
);

export const ANNOTATION_DEFAULTS = Object.freeze({ color: 'slate', side: 'auto', style: 'arrow', pos: 'mid' } as const);

/** Frozen parser result consumed by layout and rendering passes. */
export interface SchematicDocument {
	/** Components in deterministic source order. */
	readonly components: readonly SchematicComponent[];
	/** Connections in deterministic source order. */
	readonly connections: readonly SchematicConnection[];
	/** Directed voltage and current annotations in source order; omitted when empty. */
	readonly annotations?: readonly SchematicAnnotation[];
	/** Non-default sheet drafting standard (`'iec'`); absence means `'ieee'`. */
	readonly standard?: SchematicStandard;
}

/** Supported SVG output budgets, ordered from smallest to most interactive. */
export const SCHEMD_OUTPUT_MODES = /* @__PURE__ */ w('default embedded-css full');
/** Static, CSS-enhanced, or fully attributed SVG output mode. */
export type SchemdOutputMode = (typeof SCHEMD_OUTPUT_MODES)[number];

/** Optional semantic payloads emitted by `full` mode. */
export const SCHEMD_SEMANTIC_HOOKS = /* @__PURE__ */ w('nodes ports wires');
/** A selectable delegated-interaction payload. */
export type SchematicSemanticHook = (typeof SCHEMD_SEMANTIC_HOOKS)[number];

/** Marker primitives that can terminate or originate a signal trace. */
export const SCHEMATIC_SIGNAL_MARKERS = /* @__PURE__ */ w('none arrow open-arrow dot triangle diamond diamond-filled');
/** A validated connection marker selection. */
export type SchematicSignalMarker = (typeof SCHEMATIC_SIGNAL_MARKERS)[number];

/** Per-render options extending the fence's intrinsic layout contract. */
export interface RenderSchematicOptions extends SchematicFence {
	/** Caller-controlled, sanitized prefix preventing duplicate SVG definition IDs. */
	idPrefix?: string;
	/** Markup and interaction budget for the generated SVG. */
	mode?: SchemdOutputMode;
	/** Full-mode metadata to emit. Defaults to nodes, ports, and wires. */
	semanticHooks?: readonly SchematicSemanticHook[];
	/** Emit bare `<svg>` markup without the `<figure>` and `<figcaption>` wrapper. */
	standalone?: boolean;
	/** Accessible `<desc>` text overriding the default component/connection count. */
	description?: string;
	/**
	 * Self-contained, CSP-safe colour palette (`'light'`, `'dark'`, or token-to-CSS map).
	 * Emits SVG presentation `color` attributes with zero inline `style=` rules.
	 */
	palette?: SchematicPalettePreset | Readonly<Record<string, string>>;
}

/** Compile source with optional SVG serialization. */
export interface CompileSchematicOptions extends RenderSchematicOptions {
	/**
	 * Whether to serialize SVG markup. Defaults to `true`. Pass `false` for
	 * non-SVG validation and routing hosts (such as converters and netlist
	 * oracles) to run full parsing, placement, geometry validation, sheet
	 * measurement, and orthogonal routing while returning `svg: ''` and
	 * `metrics.svgBytes: 0`.
	 */
	render?: boolean;
}

/**
 * Deterministic syntax or geometry failure with optional source location.
 *
 * The constructor prefixes located messages with `Line N:` exactly once so
 * hosts can present the same diagnostic in SSR, remote previews, and tests.
 */
export class SchematicSyntaxError extends Error {
	/** One-based source line when the failure maps to a DSL declaration. */
	readonly line: number | undefined;
	/** One-based column where the offending text starts, when known. */
	readonly column: number | undefined;
	/** One-based column just past the offending text, when known. */
	readonly endColumn: number | undefined;
	/** Stable diagnostic family, such as `syntax`, `option`, `reference` or `routing`. */
	readonly code: SchematicDiagnosticCode;

	/**
	 * Create a compiler diagnostic.
	 *
	 * @param message - Human-readable failure without a line prefix.
	 * @param line - Optional one-based source line.
	 * @param span - Optional one-based column range on that line.
	 * @param code - Diagnostic family; defaults to `syntax`.
	 */
	constructor(
		message: string,
		line?: number,
		span?: { readonly column: number; readonly endColumn: number },
		code: SchematicDiagnosticCode = 'syntax'
	) {
		super(line === undefined ? message : `Line ${line}: ${message}`);
		this.name = 'SchematicSyntaxError';
		this.line = line;
		this.column = span?.column;
		this.endColumn = span?.endColumn;
		this.code = code;
	}
}

/** Diagnostic families, one per compiler phase. */
export const SCHEMATIC_DIAGNOSTIC_CODES = /* @__PURE__ */ w('syntax option limit reference topology placement geometry routing');
/** The phase a diagnostic comes from. */
export type SchematicDiagnosticCode = (typeof SCHEMATIC_DIAGNOSTIC_CODES)[number];

/** One problem found in a document, with where it is. */
export interface SchematicSourceDiagnostic {
	/** Phase family the problem belongs to. */
	readonly code: SchematicDiagnosticCode;
	/** Human-readable explanation without the `Line N:` prefix. */
	readonly message: string;
	/** One-based line, when the problem maps to a declaration. */
	readonly line?: number;
	/** One-based start column on that line, when known. */
	readonly column?: number;
	/** One-based column just past the problem, when known. */
	readonly endColumn?: number;
	/** Every diagnostic the compiler reports is an error. */
	readonly severity: 'error';
}
