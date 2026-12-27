/** Smoke-test the actual tarball as an isolated JavaScript and TypeScript consumer. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const scratch = mkdtempSync(join(tmpdir(), 'schemd-consumer-'));
const windows = process.platform === 'win32';
const npmCommand = windows ? process.execPath : 'npm';
const npmPrefix = windows ? [join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')] : [];

function npm(args, cwd) {
  return execFileSync(npmCommand, [...npmPrefix, ...args], { cwd, encoding: 'utf8' });
}

try {
  assert.ok(existsSync(join(root, 'dist/index.js')), 'Build the package before checking its tarball.');
  const [packed] = JSON.parse(npm(['pack', '--ignore-scripts', '--json', '--pack-destination', scratch], root));
  const limit = 242 * 1024;
  assert.ok(packed.unpackedSize < limit, `npm package must be below ${limit} B unpacked, got ${packed.unpackedSize} B`);
  assert.ok(!packed.files.some(({ path }) => path.includes('schemd-contract.json')), 'Publish the contract separately.');
  console.log(`npm package: ${packed.unpackedSize} B unpacked (${limit - packed.unpackedSize} B below limit).`);
  writeFileSync(join(scratch, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false',
    join(scratch, packed.filename)], scratch);

  const specifiers = Object.keys(manifest.exports).map((subpath) =>
    subpath === '.' ? manifest.name : manifest.name + subpath.slice(1));
  const imports = specifiers.map((specifier, index) =>
    `import * as entry${index} from ${JSON.stringify(specifier)};\nvoid entry${index};`).join('\n');
  let typeCheck = `${imports}\n`;
  if (manifest.name === '@schemd/core') {
    typeCheck += `import { compileSchematic, parseSchematic, renderSchematic, TRANSFORMER_CORES, TRANSFORMER_DOTS, type RenderSchematicOptions, type TransformerComponent, type TransformerCore, type TransformerDots } from '@schemd/core';
import type { ComponentBase, AnnotationBase } from '@schemd/core/types';
import type { SchematicAnnotation, AnnotationBase as RootAnnotationBase } from '@schemd/core';
declare const reference: SchematicAnnotation;
const base: AnnotationBase = reference;
const shared: RootAnnotationBase = base;
// @ts-expect-error Consumers cannot change validated reference metadata.
shared.line = 5;
// @ts-expect-error ComponentBase belongs only to the types subpath.
import type { ComponentBase as RootBase } from '@schemd/core';
import { renderSchematicSized } from '@schemd/core/renderer';
import { formatComponentDeclaration, formatSchematicDocument } from '@schemd/core/format';
import { describeComponentPorts, type SchematicEnumOption } from '@schemd/core/schema';
const _doc = parseSchematic('resistor:R1 at (120, 120) #amber', { title: 'T' });
const _options: RenderSchematicOptions = { title: 'T', mode: 'full' };
const _fast = compileSchematic('resistor:R1 at (120, 120) #amber', { ..._options, render: false });
renderSchematic(_fast.document, _options);
renderSchematicSized(_fast.document, _options);
// @ts-expect-error Only compileSchematic accepts the render flag.
renderSchematic(_doc, { ..._options, render: false });
// @ts-expect-error The renderer subpath has the same boundary.
renderSchematicSized(_doc, { ..._options, render: false });
const _mapped: string[] = _doc.components.map(formatComponentDeclaration);
const _docs: string[] = [_doc].map(formatSchematicDocument);
const _iec: string = formatComponentDeclaration(_doc.components[0]!, { standard: 'iec' });
const _core: TransformerCore = TRANSFORMER_CORES[0];
const _dots: TransformerDots = TRANSFORMER_DOTS[0];
const _xfmrDoc = parseSchematic('transformer:T1 at (200, 200) #purple [core=air dots=opposite]', { title: 'T' });
const _xfmr: TransformerComponent = _xfmrDoc.components[0] as TransformerComponent;
const _vbt: SchematicEnumOption['valuesByType'] = { coupled: ['ieee'] };
const _tPorts: readonly string[] = describeComponentPorts('transformer');
void _mapped; void _docs; void _iec; void _core; void _dots; void _xfmr; void _vbt; void _tPorts;\n`;
  }
  writeFileSync(join(scratch, 'consumer.mts'), typeCheck);
  const tsFiles = [join(scratch, 'consumer.mts')];
  if (manifest.name === '@schemd/core') {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const match = /```ts\r?\n([\s\S]*?)\r?\n```/.exec(readme);
    assert.ok(match, 'README.md must contain a TypeScript quickstart fence.');
    const examplePath = join(scratch, 'readme-example.mts');
    writeFileSync(examplePath, match[1] + '\n');
    tsFiles.push(examplePath);
  }

  let smoke = `import assert from 'node:assert/strict';\n${imports}\n`;
  if (manifest.name === '@schemd/core') {
    smoke += `// The root and its subpaths must share the same registries, classes and caches.
for (const name of ['types', 'compiler', 'placement', 'netlist']) {
  const subpath = await import('@schemd/core/' + name);
  for (const [key, value] of Object.entries(subpath)) assert.strictEqual(entry0[key], value, name + '.' + key);
}
const result = entry0.compileSchematic('resistor:R1 "1 k\\\\Omega" at (160, 100) #blue',
      { bounds: { width: 320, height: 200 }, title: 'Package consumer', mode: 'full' });
      assert.ok(result.svg.includes('<svg'));
      assert.ok(result.svg.includes('R1'));
      const fast = entry0.compileSchematic('resistor:R1 at (120, 120) #amber', { title: 'T', render: false });
      assert.equal(fast.svg, '');
      assert.equal(fast.metrics.svgBytes, 0);
      assert.ok(entry0.renderSchematic(fast.document, { title: 'T' }).includes('<svg'));
      const v19 = entry0.compileSchematic('inductor:L1 "10 mH" at (140, 140) #purple [standard=iec]\\ntransformer:T1 "1:1" at (360, 140) #blue [core=air dots=opposite]\\nL1.out -> T1.primary-in #purple [ortho]', { title: 'v19' });
      assert.ok(v19.svg.includes('symbol-inductor-iec'));
      assert.ok(v19.svg.includes('symbol-transformer-air-opposite'));
      assert.deepEqual(entry0.TRANSFORMER_CORES, ['iron', 'air']);
      assert.deepEqual(entry0.TRANSFORMER_DOTS, ['none', 'same', 'opposite']);\n`;
  } else {
    smoke += `assert.equal(typeof entry0.connectivityOf, 'function');\n`;
  }
  writeFileSync(join(scratch, 'consumer.mjs'), smoke);
  execFileSync(process.execPath, [join(scratch, 'consumer.mjs')], { cwd: scratch, stdio: 'inherit' });
  execFileSync('bun', [join(scratch, 'consumer.mjs')], { cwd: scratch, stdio: 'inherit' });
  if (tsFiles.length > 1) execFileSync(process.execPath, [tsFiles[1]], { cwd: scratch, stdio: 'inherit' });
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess',
    '--noEmit', '--target', 'es2022', '--module', 'nodenext', '--moduleResolution', 'nodenext',
    ...tsFiles], { cwd: scratch, stdio: 'inherit' });
  console.log(`Verified ${specifiers.length} public entries from ${packed.filename} in Node, Bun, and TypeScript.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
