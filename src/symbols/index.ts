import { rotate, toMilli, type IPoint } from '../geom.js';
import type { SchematicComponent } from '../types.js';
import { turnOf, type KindDef, type LocalPort } from './common.js';
import { ELECTRICAL_KINDS } from './electrical.js';
import { LOGIC_KINDS } from './logic.js';
import { QUANTUM_KINDS } from './quantum.js';
import { UML_KINDS } from './uml.js';

export const KINDS: Readonly<Record<string, KindDef>> = {
	...ELECTRICAL_KINDS,
	...LOGIC_KINDS,
	...QUANTUM_KINDS,
	...UML_KINDS
} as unknown as Readonly<Record<string, KindDef>>;

export const definition = (component: SchematicComponent): KindDef => KINDS[component.kind]!;

export { TURNS, turnOf } from './common.js';

export interface PlacedPort {
	readonly id: string;
	readonly point: IPoint;
	readonly normal: IPoint;
}

/** A point or a normal of the symbol as the part is drawn: reflected across its own axis when it is mirrored, and then turned. */
export const place = (component: SchematicComponent, x: number, y: number): IPoint =>
	rotate({ x, y: (component as { readonly mirror?: boolean }).mirror ? -y : y }, turnOf(component));

export function placedPort(component: SchematicComponent, local: LocalPort): PlacedPort {
	const at = place(component, local.x, local.y);
	return { id: local.id, point: { x: toMilli(component.x) + at.x, y: toMilli(component.y) + at.y }, normal: place(component, local.nx, local.ny) };
}

export const placedPorts = (component: SchematicComponent): readonly PlacedPort[] =>
	definition(component).ports(component).map((local) => placedPort(component, local));

export function resolvePlaced(component: SchematicComponent, name: string): PlacedPort | undefined {
	const local = definition(component).resolve(component, name);
	return local === undefined ? undefined : placedPort(component, local);
}

export function canonicalName(component: SchematicComponent, name: string): string | undefined {
	const def = definition(component);
	const local = def.resolve(component, name);
	if (local === undefined) return undefined;
	const ports = def.ports(component);
	if (ports.includes(local) || ports.some((e) => e.id === local.id)) return local.id;
	return ports.find((e) => e.x === local.x && e.y === local.y)?.id ?? local.id;
}

export function halfExtents(component: SchematicComponent): readonly [number, number] {
	const ext = definition(component).extents(component);
	return turnOf(component) % 2 === 1 ? [ext[1], ext[0]] : ext;
}
