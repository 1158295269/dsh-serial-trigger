import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { decodeBatches, decodeFile, normalizeSpec, loadSpec } from '../src/decode.mjs';
import { SlogWriter, KIND } from '../src/codec.mjs';
import { tmpRoot, cleanup, b } from './helpers.mjs';

const lineSpec = {
  type: 'line', name: 'telemetry',
  pattern: 'T=(\\d+(?:\\.\\d+)?) H=(\\d+(?:\\.\\d+)?)',
  channels: [
    { id: 'temp', label: 'Temp', unit: 'C', group: 1, scale: 1 },
    { id: 'hum', label: 'Hum', unit: '%', group: 2, scale: 10, offset: -1 },
  ],
};

const frameSpec = {
  type: 'frame', name: 'sensor',
  sync: [0xAA, 0x55],
  length: { offset: 2, size: 1, endian: 'le', includesHeader: false, max: 64 },
  headerSize: 3, tailSize: 1,
  fields: { temp: { offset: 3, type: 'i16le' }, hum: { offset: 5, type: 'u8' }, flags: { offset: 6, type: 'u8' } },
  channels: [
    { id: 'temp', label: 'Temp', unit: 'C', field: 'temp', scale: 0.1 },
    { id: 'hum', label: 'Hum', unit: '%', field: 'hum' },
  ],
  checksum: { algorithm: 'sum8', from: 0, to: -2, storedAt: -1 },
};

function frame(temp10, hum, flags = 0) {
  const body = Buffer.alloc(7);
  body[0] = 0xAA; body[1] = 0x55; body[2] = 4; // payload bytes = 4
  body.writeInt16LE(temp10, 3); body[5] = hum; body[6] = flags;
  let sum = 0; for (const v of body) sum = (sum + v) & 0xff;
  return Buffer.concat([body, Buffer.from([sum])]);
}

test('line decode: capture groups become scaled channels with line timing', () => {
  const r = decodeBatches([
    { dir: 0, tMonoUs: 1000, bytes: b('T=25.1 H=6.0\n') },
    { dir: 0, tMonoUs: 2000, bytes: b('T=25.2 H=6.1\r\n') },
  ], lineSpec);
  assert.equal(r.stats.lines, 2);
  assert.equal(r.stats.matched, 2);
  assert.deepEqual(r.series.find((s) => s.id === 'temp').v, [25.1, 25.2]);
  assert.deepEqual(r.series.find((s) => s.id === 'hum').v, [59, 60]);
  assert.deepEqual(r.series.find((s) => s.id === 'temp').t, [1000, 2000]);
  assert.equal(r.preview.length, 2);
});

test('line decode: includeTx and a non-matching line are handled explicitly', () => {
  const batches = [
    { dir: 0, tMonoUs: 1, bytes: b('T=1 H=1\n') },
    { dir: 1, tMonoUs: 2, bytes: b('T=2 H=2\n') },
    { dir: 0, tMonoUs: 3, bytes: b('noise\n') },
  ];
  const rx = decodeBatches(batches, lineSpec);
  assert.deepEqual(rx.series[0].v, [1]);
  const both = decodeBatches(batches, { ...lineSpec, includeTx: true });
  assert.deepEqual(both.series[0].v, [1, 2]);
  assert.equal(both.stats.lines, 3);
  assert.equal(both.stats.matched, 2);
});

test('frame decode: sync, payload length, fields, identical timestamps and sum8 checksum', () => {
  const r = decodeBatches([
    { dir: 0, tMonoUs: 1000, bytes: frame(251, 60) },
    { dir: 0, tMonoUs: 2000, bytes: frame(260, 61) },
  ], frameSpec);
  assert.equal(r.stats.frames, 2);
  assert.equal(r.stats.crcFail, 0);
  assert.equal(r.stats.resyncs, 0);
  assert.deepEqual(r.series.find((s) => s.id === 'temp').v, [25.1, 26]);
  assert.deepEqual(r.series.find((s) => s.id === 'hum').v, [60, 61]);
  assert.equal(r.preview[0].crcOk, true);
});

test('frame decode: garbage before sync is skipped and a bad checksum is counted, not fatal', () => {
  const bad = frame(251, 60); bad[bad.length - 1] ^= 0xff;
  const r = decodeBatches([
    { dir: 0, tMonoUs: 1, bytes: Buffer.concat([Buffer.from([0x00, 0x11, 0x22]), frame(100, 50), bad]) },
  ], frameSpec);
  assert.equal(r.stats.frames, 2);
  assert.equal(r.stats.crcFail, 1);
  assert.equal(r.stats.resyncs, 1);
  assert.equal(r.series.find((s) => s.id === 'temp').v.length, 2);
});

test('frame decode: crc16modbus is supported', () => {
  const spec = { ...frameSpec, checksum: { algorithm: 'crc16modbus', from: 0, to: -3, storedAt: -2 } };
  const body = Buffer.alloc(7);
  body[0] = 0xAA; body[1] = 0x55; body[2] = 4;
  body.writeInt16LE(100, 3); body[5] = 50; body[6] = 1;
  let crc = 0xffff;
  for (const v of body) {
    crc ^= v;
    for (let i = 0; i < 8; i += 1) crc = (crc & 1) ? ((crc >>> 1) ^ 0xa001) : (crc >>> 1);
  }
  const bytes = Buffer.concat([body, Buffer.from([crc & 0xff, (crc >> 8) & 0xff])]);
  const r = decodeBatches([{ dir: 0, tMonoUs: 5, bytes }], { ...spec, tailSize: 2, length: { ...spec.length, includesHeader: false } });
  // With tailSize=2 the length field says 4 payload bytes, total = 3 + 4 + 2 = 9; adjust maxFrameBytes is default 4096.
  assert.equal(r.stats.frames, 1);
  assert.equal(r.stats.crcFail, 0);
});

test('spec validation: unknown type, missing channels, bad field and bad checksum are typed errors', async () => {
  assert.throws(() => normalizeSpec({ type: 'nope' }), (err) => err.code === 'E_BAD_SPEC');
  assert.throws(() => normalizeSpec({ type: 'line', pattern: 'x' }), (err) => err.code === 'E_BAD_SPEC');
  assert.throws(() => normalizeSpec({ type: 'frame', sync: [1], channels: [{ id: 'a', field: 'x' }] }), (err) => err.code === 'E_BAD_SPEC');
  assert.throws(() => normalizeSpec({ ...frameSpec, checksum: { algorithm: 'md5' } }), (err) => err.code === 'E_BAD_SPEC');
  await assert.rejects(() => loadSpec('D:\\不存在\\spec.json'), (err) => err.code === 'E_NO_SPEC');
});

test('decodeFile: the recording timestamps are preserved on samples', async () => {
  const root = await tmpRoot('dec-');
  const path = join(root, 'd.slog');
  const w = await SlogWriter.create(path, { port: 'COM1', baud: 115200 });
  w.append({ kind: KIND.RX, bytes: b('T=1 H=2\n'), tMonoUs: 111, tWallMs: 1 });
  w.append({ kind: KIND.RX, bytes: b('T=3 H=4\n'), tMonoUs: 222, tWallMs: 2 });
  await w.close();
  try {
    const r = await decodeFile(path, lineSpec);
    assert.deepEqual(r.series.find((s) => s.id === 'temp').t, [111, 222]);
    assert.equal(r.stats.truncated, false);
  } finally { await cleanup(root); }
});
