import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createTools } from '../src/tools.mjs';
import { FakeBackend, makeService, openService, cleanup, sleep, b, tmpRoot } from './helpers.mjs';

const lineSpec = {
  type: 'line',
  pattern: 'T=(\\d+)',
  channels: [{ id: 'temp', label: 'Temp', group: 1 }],
};

async function setup() {
  const backend = new FakeBackend();
  const { service, root } = await makeService({ backend });
  const hooks = Object.fromEntries(createTools(service).map((t) => [t.name, t]));
  return { backend, service, root, hooks };
}

test('tools: exactly the five lean tools are registered', async () => {
  const { service, root, hooks } = await setup();
  try {
    assert.deepEqual(Object.keys(hooks).sort(), ['serial_decode', 'serial_query', 'serial_send', 'serial_status', 'serial_wave']);
  } finally { await service.dispose(); await cleanup(root); }
});

test('tools: status and send work while the port is open and fail closed after close', async () => {
  const { backend, service, root, hooks } = await setup();
  try {
    await openService(service, root);
    const status = await hooks.serial_status.execute({});
    assert.equal(status.ok, true);
    assert.equal(status.data.open.path, 'MOCK:1');
    const send = await hooks.serial_send.execute({ text: 'hi', append: 'lf' });
    assert.equal(send.ok, true);
    assert.equal(send.data.bytes, 3);
    assert.deepEqual(backend.writes[0], b('hi\n'));
    await service.close();
    const closedSend = await hooks.serial_send.execute({ text: 'x' });
    assert.equal(closedSend.ok, false);
    assert.equal(closedSend.error.code, 'E_PORT_NOT_OPEN');
  } finally { await service.dispose(); await cleanup(root); }
});

test('tools: decode returns compact channel stats and sets the active adapter', async () => {
  const { backend, service, root, hooks } = await setup();
  try {
    await openService(service, root);
    backend.feed(b('T=20\nT=22\nT=21\n'));
    await sleep(10);
    const res = await hooks.serial_decode.execute({ spec: lineSpec });
    assert.equal(res.ok, true);
    assert.equal(res.data.adapter.name, 'adapter');
    assert.equal(res.data.stats.matched, 3);
    const temp = res.data.channels.find((c) => c.id === 'temp');
    assert.equal(temp.min, 20);
    assert.equal(temp.max, 22);
    assert.equal(res.data.preview.length, 3);
    const state = await service.state();
    assert.equal(state.adapter.type, 'line');
  } finally { await service.dispose(); await cleanup(root); }
});

test('tools: query uses the recording, and wave writes a PNG', async () => {
  const { backend, service, root, hooks } = await setup();
  const out = join(await tmpRoot('wave-out-'), 'w.png');
  try {
    await openService(service, root);
    backend.feed(b('boot ok\nT=20\nT=22\n'));
    await sleep(10);
    const q = await hooks.serial_query.execute({ mode: 'summary' });
    assert.equal(q.ok, true);
    assert.ok(q.data.lines >= 3);
    const dec = await hooks.serial_decode.execute({ spec: lineSpec });
    assert.equal(dec.ok, true);
    const wave = await hooks.serial_wave.execute({ out, width: 500, height: 260 });
    assert.equal(wave.ok, true);
    assert.equal(wave.data.path, out);
    assert.equal(wave.data.width, 500);
    assert.equal(wave.data.height, 260);
    const { readFile } = await import('node:fs/promises');
    const sig = (await readFile(out)).subarray(0, 8);
    assert.deepEqual([...sig], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  } finally { await service.dispose(); await cleanup(root); }
});

test('tools: typed errors keep code/hint/fix for the model', async () => {
  const { service, root, hooks } = await setup();
  try {
    const res = await hooks.serial_query.execute({ mode: 'summary' });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'E_NO_FILE');
    const bad = await hooks.serial_decode.execute({ spec: { type: 'line' } });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, 'E_BAD_SPEC');
    assert.ok(Array.isArray(bad.error.fix));
  } finally { await service.dispose(); await cleanup(root); }
});
