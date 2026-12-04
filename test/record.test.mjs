import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sanitizeFileComponent, createRecording, localStamp } from '../src/record.mjs';
import { SlogReader, decodeHeader } from '../src/codec.mjs';
import { tmpRoot, cleanup } from './helpers.mjs';

test('record: filenames are safe and reserved names are escaped', () => {
  assert.equal(sanitizeFileComponent('COM3'), '_COM3');
  assert.equal(sanitizeFileComponent('COM:3/测试'), 'COM_3_测试');
  assert.equal(sanitizeFileComponent('CON'), '_CON');
  assert.equal(sanitizeFileComponent('a/b\\c*d?e'), 'a_b_c_d_e');
  assert.equal(sanitizeFileComponent('   '), 'serial');
  assert.ok(sanitizeFileComponent('x'.repeat(80)).length <= 48);
});

test('record: creates a .slog in the chosen directory with port metadata', async () => {
  const root = await tmpRoot();
  try {
    const rec = await createRecording({ dir: join(root, 'logs'), port: 'COM7', baud: 460800, now: new Date(2026, 0, 2, 3, 4, 5) });
    assert.ok(rec.path.endsWith('.slog'));
    assert.ok(rec.path.includes('COM7-20260102-030405'));
    assert.equal(rec.path.includes('_COM7'), false);
    assert.ok(existsSync(rec.path));
    rec.writer.append({ kind: 0, bytes: Buffer.from('hi'), tMonoUs: 1, tWallMs: 2 });
    await rec.writer.close();
    const reader = await SlogReader.open(rec.path);
    assert.equal(reader.header.port, 'COM7');
    assert.equal(reader.header.baud, 460800);
    const header = decodeHeader((await readFile(rec.path)).subarray(0, 64));
    assert.equal(header.port, 'COM7');
  } finally { await cleanup(root); }
});

test('record: same timestamp collides into -1, -2 suffixes instead of overwriting', async () => {
  const root = await tmpRoot();
  try {
    const now = new Date(2026, 0, 2, 3, 4, 5);
    const a = await createRecording({ dir: root, port: 'COM1', baud: 9600, now });
    await a.writer.close();
    const bRec = await createRecording({ dir: root, port: 'COM1', baud: 9600, now });
    await bRec.writer.close();
    assert.notEqual(a.path, bRec.path);
    assert.ok(bRec.path.endsWith('-1.slog'));
    assert.equal((await readdir(root)).filter((f) => f.endsWith('.slog')).length, 2);
    assert.equal(localStamp(now), '20260102-030405');
  } finally { await cleanup(root); }
});

test('record: an invalid or unwritable directory fails with E_BAD_DIR', async () => {
  await assert.rejects(
    () => createRecording({ dir: '', port: 'COM1', baud: 9600 }),
    (err) => err.code === 'E_INVALID_ARGS',
  );
  const root = await tmpRoot();
  try {
    const file = join(root, 'not-a-directory');
    await writeFile(file, 'x');
    await assert.rejects(
      () => createRecording({ dir: join(file, 'child'), port: 'COM1', baud: 9600 }),
      (err) => err.code === 'E_BAD_DIR',
    );
  } finally { await cleanup(root); }
});
