import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { FakeBackend, makeService, openService, cleanup, sleep, b } from './helpers.mjs';
import { SlogReader, KIND } from '../src/codec.mjs';

test('service: opens one port, streams live lines, sends, and closes into a readable file', async () => {
  const backend = new FakeBackend();
  const { service, root } = await makeService({ backend });
  try {
    const ports = await service.listPorts();
    assert.equal(ports.length, 1);
    assert.equal(ports[0].open, false);

    const port = await openService(service, root);
    assert.equal(port.path, 'MOCK:1');
    assert.equal(port.baud, 115200);
    assert.ok(existsSync(port.filePath));

    backend.feed(b('boot ok\n'));
    backend.feed(b('CH1=1.5 CH2=2.5\r\n'));
    await sleep(10);

    const tail = service.tail({ cursor: 0 });
    assert.deepEqual(tail.lines.map((l) => l.text), ['boot ok', 'CH1=1.5 CH2=2.5']);
    assert.deepEqual(tail.lines.map((l) => l.dir), ['rx', 'rx']);
    assert.equal(tail.latest, 2);

    const sent = await service.send({ text: 'PING', append: 'crlf' });
    assert.equal(sent.bytes, 6);
    assert.deepEqual(backend.writes[0], b('PING\r\n'));
    const tail2 = service.tail({ cursor: tail.cursor });
    assert.equal(tail2.lines[0].dir, 'tx');
    assert.equal(tail2.lines[0].text, 'PING');

    const state = await service.state();
    assert.equal(state.open.bytesRx, 25);
    assert.equal(state.open.bytesTx, 6);
    assert.ok(state.open.records >= 3);

    const closed = await service.close();
    assert.equal(closed.records >= 3, true);
    assert.ok(existsSync(closed.path));
    const reader = await SlogReader.open(closed.path);
    const records = [];
    const sum = await reader.scan((rec) => { records.push(rec); });
    assert.equal(sum.header.port, 'MOCK:1');
    assert.equal(sum.rxBytes, 25);
    assert.equal(sum.txBytes, 6);
    assert.equal(records.some((r) => r.kind === KIND.TX), true);
    const after = await service.state();
    assert.equal(after.open, null);
    assert.equal(after.lastFile.path, closed.path);
  } finally { await service.dispose(); await cleanup(root); }
});

test('service: refuses a second open and reports close on a closed port', async () => {
  const backend = new FakeBackend();
  const { service, root } = await makeService({ backend });
  try {
    await openService(service, root);
    await assert.rejects(() => service.open({ path: 'MOCK:2', dir: root }), (err) => err.code === 'E_PORT_BUSY');
    await service.close();
    await assert.rejects(() => service.close(), (err) => err.code === 'E_PORT_NOT_OPEN');
    await assert.rejects(() => service.send({ text: 'x' }), (err) => err.code === 'E_PORT_NOT_OPEN');
  } finally { await service.dispose(); await cleanup(root); }
});

test('service: open failure does not leave a half-open recording behind', async () => {
  const backend = new FakeBackend({ openError: Object.assign(new Error('Access denied'), { code: 'E_PORT_BUSY' }) });
  const { service, root } = await makeService({ backend });
  try {
    await assert.rejects(() => service.open({ path: 'MOCK:1', dir: root }), (err) => err.code === 'E_OPEN_FAILED' || err.code === 'E_PORT_BUSY');
    const state = await service.state();
    assert.equal(state.open, null);
  } finally { await service.dispose(); await cleanup(root); }
});

test('service: tail cursor and gap reporting survive a trimmed live window', async () => {
  const backend = new FakeBackend();
  const { service, root } = await makeService({ backend });
  try {
    await openService(service, root);
    for (let i = 0; i < 10; i += 1) backend.feed(b('line ' + i + '\n'));
    const first = service.tail({ cursor: 0, maxLines: 3 });
    assert.equal(first.lines.length, 3);
    const next = service.tail({ cursor: first.cursor, maxLines: 100 });
    assert.equal(next.lines.length, 7);
    assert.equal(next.cursor, 10);
  } finally { await service.dispose(); await cleanup(root); }
});

test('service: a hung serial write times out instead of hanging the caller', async () => {
  const backend = new FakeBackend({ writeHangs: true });
  const { service, root } = await makeService({ backend, serviceOptions: { writeTimeoutMs: 40 } });
  try {
    await openService(service, root);
    const started = Date.now();
    await assert.rejects(() => service.send({ text: 'x' }), (err) => err.code === 'E_SEND_TIMEOUT' && err.retryable === true);
    assert.ok(Date.now() - started < 1000);
    // the attempted TX is still recorded for debugging
    const state = await service.state();
    assert.equal(state.open.bytesTx, 1);
  } finally { await service.dispose(); await cleanup(root); }
});
