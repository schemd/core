# Portable core contract, format 1

A compiler port can check the language and connectivity without installing npm packages or running JavaScript.
Download `schemd-contract.json` and `schemd-contract.json.sha256` from the **same**
[core release](https://github.com/schemd/core/releases). The first release with these assets is `v1.8.1`.
For a pinned tag, the base URL is `https://github.com/schemd/core/releases/download/vX.Y.Z/`.
Cache the pair. Verify the checksum before parsing. Pin the expected digest from a trusted release in CI.

## Offline example

Run this in the download directory. It uses only the Python standard library.

```python
import hashlib, json, pathlib

path = pathlib.Path("schemd-contract.json")
raw = path.read_bytes()
digest = hashlib.sha256(raw).hexdigest()
if path.with_suffix(".json.sha256").read_text().split() != [digest, path.name]:
    raise SystemExit("contract checksum mismatch")
data = json.loads(raw)
if data["format"] != 1:
    raise SystemExit("unsupported contract format")
print(data["core"], data["language"]["version"])
for case in data["terminals"]["byKind"]["source"]:
    if case["options"].get("type") == "battery":
        print(case["ports"])           # ['negative', 'positive']
        print(case["aliases"]["out"])  # positive
```

The checksum is lowercase SHA-256 of the exact UTF-8 bytes, including the final LF.
Hash before decoding. Re-encoding a map can change key order. The sidecar also works with
`sha256sum -c schemd-contract.json.sha256` or `shasum -a 256 -c schemd-contract.json.sha256`.

## Reading the contract

- `format` versions this envelope. `core` is the package version without a leading v.
  `language.version` is the independent DSL grammar revision.
- `language` carries the public grammar descriptor. In `limits`, the string `"unbounded"`
  represents a positive infinite limit. Keep this distinct from zero and absent keys.
  `language.diagnosticCodes` lists the categories used by negative vectors.
  A Go decoder can use `json.RawMessage` for each limit, and Rust can use an untagged enum.
- `language.components[kind]` supplies family and ordered option definitions. Options include
  enum values, numeric ranges, text or list constraints and defaults where defined.
  Resolve `defaultsByType[type]` before the ordinary default, and restrict enum values to
  `valuesByType[type]` when present for the chosen variant. Apply `requiresOneOf` and
  `conflicts` before accepting the combination. Read the sheet standard from
  `language.fence.attributes.standard`. Check the part's own option list for override support.
- `terminals.coverage` is `examples`. Each `byKind[kind]` entry pairs a string-valued
  `options` map with the ordered canonical `ports` the compiler exposes. An empty map
  exercises omitted defaults. Kinds requiring options have a valid seed instead.
  For a two-input bus joiner, match `{"type":"joiner","inputs":"2"}` to get `in1`, `in2`, `bus`.
- Each example's `aliases` maps alternative spellings to canonical port IDs for those options.
  Match a canonical ID first, then look up the spelling in the alias map. An alias can
  have a different wire exit direction at the same electrical terminal.
- Optional `additionalPorts` lists distinct, addressable names outside the enumerated pins.
  For example, the SPDT switch accepts `out` separately from both throws. On a default
  lifeline, `left1` is distinct while `left90` coincides with `left`. Only the sampled
  offsets are covered. `terminals.gaps` identifies untested option combinations, alias
  spellings, custom IC names and lifeline offsets. Report an untested case as unknown.
  A sample of IC pins never restricts the names an author can supply.
- `vectors` contains independent expectations identified by stable `id`. Compile the exact
  `source` with its `fence`. Rendering is optional. Success requires all `expect.nodes`
  keyed by component ID, including kind, ordered ports, any used `additionalPorts`,
  and effective `type`, `style`, `control`, `standard`, `core` and `dots` where specified. Resolve aliases before comparing connections. In the battery case, `B1.out`
  addresses `B1.positive`.
- Grammar revision 2 adds `language.annotation`. Compare `expect.annotations` in
  declaration order, including quantity, ordered canonical endpoints, label, side
  and the relevant style or position. Reversing a reference must leave the nets
  unchanged. Readers without annotation support should report partial support for
  these vectors. The enclosing contract format remains version 1.
- `expect.nets` partitions canonical `id.port` strings, including singleton sets for
  every unwired terminal. Compare sets or sort each set and then the sets by first
  terminal in ASCII order. When present, `expect.netNames` follows the same order as
  `expect.nets`. Strings preserve explicit net names and `null` marks unnamed sets.
  Ignore generated IDs and drawing geometry. Rejection requires `expect.error.code` and
  its one-based `line`. Apply `fence.limits` before compiling. Routing diagnostics can
  arise during validation even when SVG output is disabled. Messages may be localized.

## Partial implementations and changes

A port can publish a separate semantic report. Record the implementation version, format,
core version and downloaded SHA-256. Give each vector one status. A missing result counts as
untested. A mismatched result is a failure even when the diagram renders correctly.

```json
{
  "implementation": "example-port@0.1.0",
  "format": 1,
  "core": "1.8.1",
  "contractSha256": "<64 lowercase hex digits>",
  "results": {
    "battery-mixed-standards": "pass",
    "ic-drives-npn": "unsupported",
    "unknown-terminal": "fail"
  }
}
```

Only claim the cases actually passed. The website's
[port registration](https://github.com/schemd/web#registering-a-rust-or-go-compiler)
uses a separate geometry and SVG digest. Keep that field unchanged. Neither a file
checksum nor a semantic pass proves drawing equivalence.

Accept additional fields, kinds and vector IDs within a known format. Treat unfamiliar
constraints as unsupported. Reject an unknown format before comparing any results.
Renaming or removing required fields, changing field meanings or changing comparison rules
requires a new format and migration notes. Keep old release assets available. Use a new
vector ID when changing the scenario. Compare reports only against the same contract digest.

## Maintaining the release

To try a proposed change, download the `verified-core` artifact from its successful Verify job.
For a local copy, run `bun run build` then `bun run contract`. Both assets appear in `artifacts/` outside
the npm file list. The checks compare schema-derived probes with parsed components,
resolve pins and aliases, compile hand-written vectors and compare their complete nets.
Parser checks exercise fence boundaries, colors, relative placement, connections and
resource limits. Negative controls deliberately change options, port order, aliases,
additional pins, bus arity, net names, a battery wire and a diagnostic code.

For an intentional change, save the previous release artifact, build the new compiler and
run `node scripts/check-contract.mjs --update` locally. Review the JSON diff against the
previous artifact, including all changes to supported cases. Commit the reviewed fixture
fingerprint and any affected vectors. The internal fingerprint omits only the package version
and guards against coordinated drift across implementations of the same rule.
CI never updates it. The release checksum always includes the version.
