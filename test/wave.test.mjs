import test from 'node:test';
import assert from 'node:assert/strict';
import { renderWavePng } from '../src/wave.mjs';

function series() {
  return [
    { id: 'temp', label: 'Temp', unit: 'C', t: [0, 100000, 200000, 300000], v: [10, 12, 11, 13] },
    { id: 'hum', label: 'Hum', unit: '%', t: [0, 100000, 200000, 300000], v: [40, 41, 42, 43] },
  ];
}

function pngSize(buf) {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('wave: renders a valid PNG with the requested dimensions', () => {
  const r = renderWavePng({ series: series(), width: 640, height: 300 });
  assert.deepEqual([...r.png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(pngSize(r.png), { width: 640, height: 300 });
  assert.equal(r.series.length, 2);
  assert.ok(r.yMax > r.yMin);
  assert.ok(r.tMaxUs > r.tMinUs);
});

test('wave: explicit window and y range are honored', () => {
  const r = renderWavePng({ series: series(), width: 400, height: 240, tMinUs: 100000, tMaxUs: 200000, yMin: 0, yMax: 100 });
  assert.equal(r.tMinUs, 100000);
  assert.equal(r.tMaxUs, 200000);
  assert.equal(r.yMin, 0);
  assert.equal(r.yMax, 100);
});

test('wave: clamps extreme dimensions and rejects empty series', () => {
  const tiny = renderWavePng({ series: series(), width: 1, height: 1 });
  assert.deepEqual(pngSize(tiny.png), { width: 320, height: 220 });
  const huge = renderWavePng({ series: series(), width: 99999, height: 99999 });
  assert.deepEqual(pngSize(huge.png), { width: 2400, height: 1200 });
  assert.throws(() => renderWavePng({ series: [] }), /E_NO_SAMPLES/);
});

test('wave: dense input is min/max decimated into the pixel width', () => {
  const n = 200000;
  const t = new Array(n); const v = new Array(n);
  for (let i = 0; i < n; i += 1) { t[i] = i * 10; v[i] = Math.sin(i / 100); }
  const r = renderWavePng({ series: [{ id: 's', t, v }], width: 900, height: 400 });
  assert.equal(r.series[0].points, n);
  assert.ok(r.png.length > 1000);
});
