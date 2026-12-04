import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { SlogWriter, KIND } from '../src/codec.mjs';
import { summarize, search, scanLines, normalizeTemplate } from '../src/query.mjs';
import { tmpRoot, cleanup } from './helpers.mjs';

async function makeLog(lines) {
  const root = await tmpRoot('query-');
  const path = join(root, 'q.slog');
  const w = await SlogWriter.create(path, { port: 'COM9', baud: 115200 });
  let t = 0;
  for (const [dir, text] of lines) {
    t += 10_000;
    w.append({ kind: dir === 'tx' ? KIND.TX : KIND.RX, bytes: Buffer.from(text + '\n'), tMonoUs: t, tWallMs: 1000 + t / 1000 });
  }
  await w.close();
  return { root, path };
}

test('query: normalizes volatile values into stable templates', () => {
  assert.equal(normalizeTemplate('temp=25.1 hum=60'), 'temp=<n> hum=<n>');
  assert.equal(normalizeTemplate('frame 0xAA55 at 2026-12-05 01:02:03.123'), 'frame 0x<hex> at <time>');
  assert.equal(normalizeTemplate('\u001b[31mERROR\u001b[0m code=7'), 'ERROR code=<n>');
});

test('summary: counts templates, rates, directions and a bounded sample', async () => {
  const { root, path } = await makeLog([
    ['rx', 'boot ok'], ['rx', 'temp=25.1 hum=60'], ['rx', 'temp=25.2 hum=61'],
    ['rx', 'temp=25.3 hum=62'], ['tx', 'PING'], ['rx', 'ERROR timeout'],
  ]);
  try {
    const s = await summarize({ filePath: path, top: 10, samples: 3 });
    assert.equal(s.lines, 6);
    assert.equal(s.matched, 6);
    assert.equal(s.uniqueTemplates, 4);
    const temp = s.templates.find((t) => t.template === 'temp=<n> hum=<n>');
    assert.equal(temp.count, 3);
    assert.equal(temp.dirs.rx, 3);
    assert.equal(s.samples.length, 3);
    assert.ok(s.durationSec > 0);
  } finally { await cleanup(root); }
});

test('summary: pattern filter and maxLines truncation are reported', async () => {
  const lines = Array.from({ length: 20 }, (_, i) => ['rx', i % 2 ? 'even' : 'odd ' + i]);
  const { root, path } = await makeLog(lines);
  try {
    const filtered = await summarize({ filePath: path, pattern: 'odd' });
    assert.equal(filtered.matched, 10);
    assert.equal(filtered.templates.length, 1);
    const limited = await summarize({ filePath: path, maxLines: 5 });
    assert.equal(limited.lines, 5);
    assert.equal(limited.truncated, true);
  } finally { await cleanup(root); }
});

test('search: returns bounded hits with the requested context', async () => {
  const { root, path } = await makeLog([
    ['rx', 'a1'], ['rx', 'a2'], ['rx', 'ERROR timeout 30'], ['rx', 'a4'], ['rx', 'a5'], ['rx', 'ERROR timeout 31'],
  ]);
  try {
    const r = await search({ filePath: path, pattern: 'ERROR', maxHits: 5, context: 1 });
    assert.equal(r.matched, 2);
    assert.equal(r.hits.length, 2);
    assert.equal(r.hits[0].line, 3);
    assert.equal(r.hits[0].before.length, 2);
    assert.equal(r.hits[0].after.length, 1);
    assert.match(r.hits[0].text, /ERROR/);
  } finally { await cleanup(root); }
});

test('search: an invalid pattern is a typed error, not a crash', async () => {
  const { root, path } = await makeLog([['rx', 'x']]);
  try {
    await assert.rejects(() => search({ filePath: path, pattern: '([' }), (err) => err.code === 'E_BAD_PATTERN');
  } finally { await cleanup(root); }
});

test('scanLines: includeTx can be turned off and line numbers stay ordered', async () => {
  const { root, path } = await makeLog([['rx', 'r1'], ['tx', 't1'], ['rx', 'r2']]);
  try {
    const all = [];
    await scanLines(path, (line) => all.push(line));
    assert.deepEqual(all.map((l) => l.text), ['r1', 't1', 'r2']);
    const rxOnly = [];
    await scanLines(path, (line) => rxOnly.push(line), { includeTx: false });
    assert.deepEqual(rxOnly.map((l) => l.text), ['r1', 'r2']);
  } finally { await cleanup(root); }
});
