// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));

test('every export points at a file that exists, and the JS ones load by their package name', async () => {
  for (const [name, target] of Object.entries(pkg.exports)) {
    assert.ok(existsSync(new URL(target, root)), `${name} → ${target}`);
    if (target.endsWith('.js')) assert.ok(await import(`${pkg.name}/${name.slice(2)}`), name);
  }
});

test('the engine imports nothing from outside engine/', () => {
  for (const file of readdirSync(new URL('engine/', root)).filter((f) => f.endsWith('.js'))) {
    const source = readFileSync(new URL(`engine/${file}`, root), 'utf8');
    for (const [, from] of source.matchAll(/from '([^']+)'/g)) assert.match(from, /^\.\/[\w-]+\.js$/, `${file} imports ${from}`);
  }
});

test('the npm tarball holds the engine, its CSS and icons, and none of the extension', () => {
  const [{ files }] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  const paths = files.map((f) => f.path);
  for (const need of ['engine/engine.js', 'engine/core.js', 'engine/engine.css', 'engine/theme.css', 'engine/icons/github.svg', 'engine/icons/simple-icons.LICENSE.md', 'LICENSE', 'README.md', 'package.json']) {
    assert.ok(paths.includes(need), `${need} missing`);
  }
  assert.deepEqual(paths.filter((p) => !/^(engine\/|LICENSE$|README\.md$|package\.json$)/.test(p)), []);
});

test('the extension and the npm package share one version', () => {
  assert.equal(JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8')).version, pkg.version);
});
