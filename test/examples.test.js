// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

test('the example host page points at files that exist and imports what the engine exports', async () => {
  const page = new URL('../examples/engine/index.html', import.meta.url);
  const html = readFileSync(page, 'utf8');
  const refs = [...html.matchAll(/(?:href|src)="(\.[^"]+)"|from '(\.[^']+)'/g)].map((m) => m[1] ?? m[2]);
  assert.ok(refs.length >= 6, refs.join(' '));
  for (const ref of refs) assert.ok(existsSync(new URL(ref, page)), ref);
  const { createEngine } = await import(new URL(refs.find((r) => r.endsWith('engine.js')), page));
  assert.equal(typeof createEngine, 'function');
});
