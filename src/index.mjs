/**
 * DSH bundle entry for the minimal plugin.
 *
 * Mounts the single-port service, the agent tools and the panel HTTP routes.
 * There is no capture index, no FSM and no archive lifecycle: a recording is
 * one file the human chose, and the plugin never deletes it.
 */
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SerialService } from './service.mjs';
import { createTools } from './tools.mjs';
import { createApi, dispatch } from './api.mjs';

export const name = 'serial-trigger';
export const inject = ['tools'];

const applied = new WeakSet();
let lastMount = null;
export function currentMount() { return lastMount; }

export async function apply(ctx, settings = {}) {
  if (ctx && typeof ctx === 'object' && applied.has(ctx)) return;
  if (ctx && typeof ctx === 'object') applied.add(ctx);
  try {
    lastMount = await mount(ctx, settings || {});
    return undefined;
  } catch (error) {
    console.warn('serial-trigger: mount failed; the plugin stays dormant', error);
  }
}

async function mount(ctx, settings) {
  const service = new SerialService({
    waveDir: settings.waveDir || join(tmpdir(), 'dsh-serial-trigger'),
  });
  for (const item of createTools(service)) {
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => {
        const stop = ctx.tools.register(item);
        return typeof stop === 'function' ? stop : () => {};
      }, 'serial-trigger: ' + item.name);
    } else {
      ctx.tools.register(item);
    }
  }
  mountRoutes(ctx, service);
  if (typeof ctx.on === 'function') {
    try {
      ctx.on('dispose', () => { service.dispose().catch(() => {}); });
    } catch (err) {
      console.warn('serial-trigger: cannot register the dispose hook', err);
    }
  }
  return { service };
}

function mountRoutes(ctx, service) {
  const routes = createApi(service);
  const attach = (webServer) => {
    if (!webServer || typeof webServer.register !== 'function') return;
    for (const key of Object.keys(routes)) {
      const [method, path] = key.split(' ');
      try {
        webServer.register({
          kind: 'exact',
          path,
          handler: (request, response) => handle(routes, method, path, request, response),
        });
      } catch (error) {
        console.warn('serial-trigger: cannot register ' + key, error);
      }
    }
  };
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['webServer'], (inner) => attach(inner && inner.webServer));
    } catch {
      /* host without a web server: tools still work */
    }
  } else if (typeof ctx.get === 'function') {
    attach(ctx.get('webServer'));
  } else if (ctx.webServer) {
    attach(ctx.webServer);
  }
}

async function handle(routes, method, path, request, response) {
  const send = (status, body) => {
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  if ((request.method || 'GET').toUpperCase() !== method) {
    return send(405, { ok: false, error: { code: 'E_METHOD', message: 'use ' + method } });
  }
  let body = {};
  if (method === 'POST') {
    body = await readJson(request).catch(() => null);
    if (body === null) return send(400, { ok: false, error: { code: 'E_INVALID_JSON', message: 'body must be JSON' } });
  }
  const url = new URL(request.url || path, 'http://127.0.0.1');
  const query = Object.fromEntries(url.searchParams.entries());
  const result = await dispatch(routes, { method, path, query, body });
  return send(result.status, result.body);
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let raw = '';
    request.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 4 << 20) reject(new Error('too large'));
    });
    request.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    request.on('error', reject);
  });
}
