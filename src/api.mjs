/**
 * Panel HTTP surface for the minimal plugin.
 *
 * Plain dispatcher over (method, path): the panel polls state/tail/wave data and
 * asks to open/close/send. Recordings and decoding are read-only from the
 * agent's tools; opening and closing stays a human panel action.
 */
import { SerialError } from './errors.mjs';

const ok = (data) => ({ status: 200, body: { ok: true, data } });
const bad = (err) => ({
  status: err && err.code && String(err.code).includes('NOT_FOUND') ? 404 : 400,
  body: {
    ok: false,
    error: {
      code: err && err.code ? err.code : 'E_INTERNAL',
      message: err && err.message ? err.message : String(err),
      hint: err && err.hint ? err.hint : '',
      fix: err && Array.isArray(err.fix) ? err.fix : [],
      retryable: !!(err && err.retryable),
    },
  },
});

function queryNumber(ctx, name, fallback) {
  const raw = ctx.query ? ctx.query[name] : undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function createApi(service) {
  const routes = {
    'GET /serial/state': async () => ok(await service.state()),

    'GET /serial/tail': async (ctx) => ok(service.tail({
      cursor: ctx.query && ctx.query.cursor !== undefined ? Number(ctx.query.cursor) : undefined,
      maxLines: queryNumber(ctx, 'maxLines', 300),
    })),

    'POST /serial/open': async (ctx) => {
      const body = ctx.body || {};
      if (!body.path) throw new SerialError('E_INVALID_ARGS', 'port path is required', { hint: '从端口列表里选择一个串口。' });
      return ok(await service.open({ path: String(body.path), baudRate: Number(body.baudRate) || 115200, dir: String(body.dir || '') }));
    },

    'POST /serial/close': async () => ok(await service.close()),

    'POST /serial/send': async (ctx) => {
      const body = ctx.body || {};
      return ok(await service.send({ text: body.text, hex: body.hex, append: body.append }));
    },

    'GET /serial/wave/data': async (ctx) => ok(await service.waveSeries({
      source: ctx.query && ctx.query.source === 'live' ? 'live' : undefined,
      maxSamples: queryNumber(ctx, 'maxSamples', 200000),
    })),

    'GET /serial/wave/png': async (ctx) => ok(await service.renderWavePng({
      source: ctx.query && ctx.query.source === 'live' ? 'live' : undefined,
      width: queryNumber(ctx, 'width', undefined),
      height: queryNumber(ctx, 'height', undefined),
      tMinSec: queryNumber(ctx, 'tMinSec', undefined),
      tMaxSec: queryNumber(ctx, 'tMaxSec', undefined),
      yMin: queryNumber(ctx, 'yMin', undefined),
      yMax: queryNumber(ctx, 'yMax', undefined),
      channels: ctx.query && ctx.query.channels ? String(ctx.query.channels).split(',').filter(Boolean) : undefined,
    })),
  };

  return routes;
}

/** Match one request against the route table and always return {status, body}. */
export async function dispatch(routes, ctx) {
  const key = String(ctx.method || 'GET').toUpperCase() + ' ' + ctx.path;
  const handler = routes[key];
  if (!handler) return { status: 404, body: { ok: false, error: { code: 'E_NO_ROUTE', message: 'no route ' + key } } };
  try {
    return await handler(ctx);
  } catch (err) {
    return bad(err);
  }
}
