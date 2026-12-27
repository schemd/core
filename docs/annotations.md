# Voltage and current references

A reference defines a measurement convention. It never inserts a connection,
changes the physical polarity of a source or renames a net.

```schemd
source:V1 "9 V" at (140,160) #blue [type=voltage-dc orientation=left]
resistor:R1 "1 k\Omega" at (360,160) #amber
V1.negative -> R1.in #blue [ortho]
voltage "V_S" across V1.negative -> V1.positive [style=signs]
current "I" along V1.negative -> R1.in [pos=mid]
current along R1.in -> R1.out
```

The first reference measures `V(V1.negative) − V(V1.positive)`. Its plus
sign is at the physical negative terminal. Replace `style=signs` with
`style=arrow` to point toward that same reference plus. The two current arrows
point from the first endpoint toward the second. Reversing only a reference
preserves the component orientation and routed copper.

| Declaration | Target | Drawing |
| --- | --- | --- |
| `voltage across A.p -> B.q` | Any distinct, noncoincident terminals | `style=arrow` by default, or `style=signs` |
| `current along A.p -> A.q` | Two terminals of the same part | `pos=before`, `mid` (default), or `after` |
| `current along A.p -> B.q` | One direct wire, in either order | One quarter, half or three quarters along the drawn path |

Put optional quoted text after the quantity. Supply 1–256 characters for a
label, or leave it out entirely. Labels support the same math as ordinary
wires. The sheet's `labels` setting controls part text. Reference text is
independent. An optional colour follows the endpoints and defaults to `#slate`.

Use `side=auto` (default), `top`, `bottom`, `left` or `right` in brackets.
Sides are sheet-relative, and must lie beside the reference: a horizontal one
takes `top` or `bottom`, a vertical one `left` or `right`, and most
diagonals any of the four. An edit that reroutes a wire can turn the stretch
under a current reference, and a fixed side may then be rejected. `side=auto`
follows the new direction.

Explicit placements reserve space first. References never overlap one another.
They also keep clear of part symbols, part text, wire labels and wires where
there is room: the compiler moves outward in 15-unit steps, up to 90 units, and
`side=auto` tries the opposite side at every step. A reference on one part or
one wire does not move past a neighbouring symbol or wire, because it would
read as belonging to it. When no clear place exists, it takes the one that
covers least and `auditSchematic` lists each collision in `labelOverlaps` with
the subject role `annotation`. For a fixed sheet, widen the sheet or use
`bounds="auto"` to include the entire reference.

The default limit is 512 references after expansion. Hosts can set
`limits.maxAnnotations`. Validation also runs with `render: false`.
In full SVG, `data-annotation-index` addresses `sourceMap.annotations` in
declaration order, including expanded subcircuits. With no references that
array is absent. Use `SCHEMATIC_ANNOTATION_SCHEMA` on the schema or grammar
subpath to discover the options. Grammar revision 2 describes the same
quantity-specific fields in the JSON schema.
