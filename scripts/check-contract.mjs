import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { generate, verify } from './contract.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const serialize = () => JSON.stringify(generate()) + '\n';

// Verify what a foreign reader actually receives, including JSON round-tripping.
const bytes = serialize();
const contract = JSON.parse(bytes);
verify(contract);
assert.equal(serialize(), bytes, 'Non-deterministic contract');

// A change shared by both the schema and parser must also be reviewed. Ignore
// only the release number here. The published checksum covers every byte.
const { core, ...content } = contract;
const fingerprint = sha256(JSON.stringify(content));
const baseline = new URL('../tests/fixtures/contract-v1.sha256', import.meta.url);

// Negative controls exercise verification independently of the fingerprint.
function rejects(change) {
	const altered = structuredClone(contract);
	change(altered);
	assert.throws(() => verify(altered), assert.AssertionError);
}
rejects((c) => { c.language.components.resistor.options.pop(); });
rejects((c) => { c.terminals.byKind.source[0].ports.reverse(); });
rejects((c) => {
	const battery = c.vectors.find((v) => v.id === 'battery-mixed-standards');
	battery.source = battery.source.replace('B1.out', 'B1.in');
});
rejects((c) => { c.vectors.find((v) => v.id === 'repeated-ic-pin').expect.error.code = 'reference'; });
rejects((c) => { c.terminals.byKind.source.find((e) => e.options.type === 'battery').aliases.out = 'negative'; });
rejects((c) => { delete c.terminals.byKind.switch.find((e) => e.options.type === 'spdt').additionalPorts; });
rejects((c) => { c.terminals.byKind.bus.find((e) => e.options.inputs === '2').ports.splice(1, 1); });
rejects((c) => { c.vectors.find((v) => v.expect.netNames).expect.netNames[2] = 'WRONG'; });
rejects((c) => { delete c.language.components.inductor.options.find((o) => o.name === 'standard').valuesByType; });
rejects((c) => { c.vectors.find((v) => v.id === 'transformer-isolated-windings').expect.nodes.T1.core = 'air'; });
rejects((c) => { c.vectors.find((v) => v.id === 'transformer-isolated-windings').expect.nodes.T1.dots = 'opposite'; });

rejects((c) => {
	const v = c.vectors.find((v) => v.expect.annotations);
	v.source = v.source.split('\n').filter((line) => !line.startsWith('voltage ')).join('\n');
});
rejects((c) => { c.language.annotation.defaults.pos = 'before'; });

if (process.argv[2] === '--update') writeFileSync(baseline, fingerprint + '\n');
assert.equal(fingerprint, readFileSync(baseline, 'utf8').trim(),
	'Review contract changes, then run node scripts/check-contract.mjs --update');

const filename = 'schemd-contract.json';
const digest = sha256(bytes);
mkdirSync('artifacts', { recursive: true });
writeFileSync('artifacts/' + filename, bytes);
writeFileSync('artifacts/' + filename + '.sha256', digest + '  ' + filename + '\n');
console.log(core, Object.keys(content.language.components).length, 'kinds,', content.vectors.length, 'vectors,', digest);
