import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, currentMount } from '../src/index.mjs';
import { tmpRoot, cleanup } from './helpers.mjs';

function fakeCtx() {
  const registeredTools = [];
  const registeredRoutes = [];
  let disposeHook = null;
  return {
    registeredTools,
    registeredRoutes,
    get disposeHook() { return disposeHook; },
    ctx: {
      get disposeHook() { return disposeHook; },
      tools: {
        register(item) { registeredTools.push(item); return () => {}; },
      },
      effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {}; },
      inject(names, cb) {
        assert.deepEqual(names, ['webServer']);
        cb({ webServer: { register(route) { registeredRoutes.push(route); } } });
      },
      on(event, fn) { if (event === 'dispose') disposeHook = fn; },
    },
  };
}

test('entry: apply mounts five tools and the seven panel routes exactly once', async () => {
  const { ctx, registeredTools, registeredRoutes } = fakeCtx();
  const waveDir = await tmpRoot('entry-wave-');
  try {
    await apply(ctx, { waveDir });
    assert.equal(registeredTools.length, 5);
    assert.deepEqual(registeredTools.map((t) => t.name).sort(), ['serial_decode', 'serial_query', 'serial_send', 'serial_status', 'serial_wave']);
    assert.equal(registeredRoutes.length, 7);
    assert.equal(currentMount() !== null, true);
    assert.equal(currentMount().service.constructor.name, 'SerialService');
    await apply(ctx, { waveDir });
    assert.equal(registeredTools.length, 5, 'duplicate apply must be a no-op');
    assert.equal(registeredRoutes.length, 7);
  } finally { await cleanup(waveDir); }
});

test('entry: the dispose hook closes the service without throwing', async () => {
  const { ctx, disposeHook } = fakeCtx();
  const waveDir = await tmpRoot('entry-wave2-');
  try {
    await apply(ctx, { waveDir });
    assert.equal(typeof ctx.disposeHook, 'function');
    await ctx.disposeHook();
  } finally { await cleanup(waveDir); }
});
