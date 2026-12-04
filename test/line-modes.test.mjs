import test from 'node:test';
import assert from 'node:assert/strict';
import { LineAssembler } from '../src/lines.mjs';
import { b } from './helpers.mjs';

test('line modes: any breaks on CR, LF and CRLF', () => {
  const la = new LineAssembler({ lineEnding: 'any' });
  const out = la.feed({ bytes: b('a\rb\nc\r\nd'), seq: 0, tWallMs: 1 });
  assert.deepEqual(out.map((l) => l.text), ['a', 'b', 'c']);
  assert.equal(la.flush(2)[0].text, 'd');
});

test('line modes: crlf ignores lone CR/LF and pairs the trailing CR later', () => {
  const la = new LineAssembler({ lineEnding: 'crlf' });
  assert.deepEqual(la.feed({ bytes: b('line\r'), seq: 0, tWallMs: 1 }), []);
  const out = la.feed({ bytes: b('\nnext'), seq: 6, tWallMs: 2 });
  assert.deepEqual(out.map((l) => l.text), ['line']);
  assert.equal(la.carry, 'next');
});

test('line modes: lf keeps CR as data', () => {
  const la = new LineAssembler({ lineEnding: 'lf' });
  const out = la.feed({ bytes: b('a\rb\rc\n'), seq: 0, tWallMs: 1 });
  assert.deepEqual(out.map((l) => l.text), ['a\rb\rc']);
});

test('line modes: multi-byte UTF-8 split across batches survives', () => {
  const la = new LineAssembler();
  const bytes = b('温度=25\n');
  assert.deepEqual(la.feed({ bytes: bytes.subarray(0, 2), seq: 0, tWallMs: 1 }), []);
  const out = la.feed({ bytes: bytes.subarray(2), seq: 2, tWallMs: 2 });
  assert.equal(out[0].text, '温度=25');
});
