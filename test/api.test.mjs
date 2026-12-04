import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, dispatch } from '../src/api.mjs';
import { FakeBackend, makeService, cleanup, sleep, b } from './helpers.mjs';

async function setup() {
  const backend = new FakeBackend();
  const { service, root } = await makeService({ backend });
  return { backend, service, root, routes: createApi(service) };
}
const call = (routes, method, path, body, query) => dispatch(routes, { method, path, body: body || {}, query: query || {} });

test('api: state, open, tail, send and close are all routable', async () => {
  const { backend, service, root, routes } = await setup();
  try {
    const initial = await call(routes, 'GET', '/serial/state');
    assert.equal(initial.status, 200);
    assert.equal(initial.body.data.ports.length, 1);

    const opened = await call(routes, 'POST', '/serial/open', { path: 'MOCK:1', baudRate: 115200, dir: root });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.data.path, 'MOCK:1');

    backend.feed(b('a\nb\n'));
    await sleep(5);
    const tail = await call(routes, 'GET', '/serial/tail', null, { cursor: '0', maxLines: '10' });
    assert.equal(tail.status, 200);
    assert.deepEqual(tail.body.data.lines.map((l) => l.text), ['a', 'b']);

    const send = await call(routes, 'POST', '/serial/send', { hex: 'AA 55' });
    assert.equal(send.status, 200);
    assert.deepEqual(backend.writes[0], Buffer.from([0xAA, 0x55]));

    const closed = await call(routes, 'POST', '/serial/close');
    assert.equal(closed.status, 200);
    assert.ok(closed.body.data.path.endsWith('.slog'));
  } finally { await service.dispose(); await cleanup(root); }
});

test('api: open without a path and an unknown route are typed failures', async () => {
  const { service, root, routes } = await setup();
  try {
    const badOpen = await call(routes, 'POST', '/serial/open', { dir: root });
    assert.equal(badOpen.status, 400);
    assert.equal(badOpen.body.ok, false);
    assert.equal(badOpen.body.error.code, 'E_INVALID_ARGS');
    const missing = await call(routes, 'GET', '/serial/nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'E_NO_ROUTE');
  } finally { await service.dispose(); await cleanup(root); }
});

test('api: wave data reports E_NO_ADAPTER until a decoder is activated', async () => {
  const { backend, service, root, routes } = await setup();
  try {
    await call(routes, 'POST', '/serial/open', { path: 'MOCK:1', dir: root });
    backend.feed(b('T=1\n'));
    await sleep(5);
    const none = await call(routes, 'GET', '/serial/wave/data');
    assert.equal(none.status, 400);
    assert.equal(none.body.error.code, 'E_NO_ADAPTER');
    await service.decode({ spec: { type: 'line', pattern: 'T=(\\d+)', channels: [{ id: 't', group: 1 }] } });
    const wave = await call(routes, 'GET', '/serial/wave/data');
    assert.equal(wave.status, 200);
    assert.equal(wave.body.data.series[0].id, 't');
  } finally { await service.dispose(); await cleanup(root); }
});
