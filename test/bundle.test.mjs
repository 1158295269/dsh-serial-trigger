import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('bundle: package exports the entry and client, and is a DSH bundle', async () => {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-serial-trigger');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.exports['.'], './src/index.mjs');
  assert.equal(pkg.exports['./client'], './client/client.js');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.ok(pkg.dependencies.serialport);
  for (const f of ['src/index.mjs', 'client/client.js', 'cordis.patch.yml', 'SKILL.md']) {
    await access(join(root, f));
  }
});

test('bundle: the patch inserts this plugin next to its own entry', async () => {
  const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /id:\s*serial-trigger/);
  assert.match(patch, /name:\s*'\.\/src\/index\.mjs'/);
});
