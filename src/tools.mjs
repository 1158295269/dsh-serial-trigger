/**
 * Model-facing tools for the minimal plugin.
 *
 * The agent does not open or close ports (the human panel owns that). It can
 * observe the live stream, query recordings without pulling raw text into
 * context, decode text/HEX protocols, render a waveform image, and send bytes.
 */
import { SerialError } from './errors.mjs';

const ok = (data) => ({ ok: true, data });
const fail = (err) => ({
  ok: false,
  error: {
    code: err && err.code ? err.code : 'E_INTERNAL',
    message: err && err.message ? err.message : String(err),
    hint: err && err.hint ? err.hint : '',
    fix: err && Array.isArray(err.fix) ? err.fix : [],
    retryable: !!(err && err.retryable),
  },
});

/** DSH requires every tool to declare how its envelope is rendered. */
const output = {
  schema: { type: 'object' },
  render: (_args, value) => [
    { type: 'text', text: (typeof value === 'string' ? value : JSON.stringify(value, null, 2)).slice(0, 8000) },
  ],
};

/** Build one new tool with the common error envelope. */
function tool(def) {
  return {
    name: def.name,
    description: def.description,
    parameters: def.parameters,
    output,
    async execute(args = {}) {
      try {
        return ok(await def.run(args));
      } catch (err) {
        return fail(err);
      }
    },
  };
}

function channelStats(series) {
  return series.map((s) => {
    let min = Infinity, max = -Infinity, sum = 0;
    for (const v of s.v) { if (v < min) min = v; if (v > max) max = v; sum += v; }
    return {
      id: s.id,
      label: s.label,
      unit: s.unit,
      points: s.v.length,
      min: Number.isFinite(min) ? round(min) : null,
      max: Number.isFinite(max) ? round(max) : null,
      mean: s.v.length > 0 ? round(sum / s.v.length) : null,
      last: s.v.length > 0 ? round(s.v[s.v.length - 1]) : null,
      dropped: s.dropped || 0,
    };
  });
}

function round(n) {
  if (!Number.isFinite(n)) return n;
  return Math.round(n * 1e6) / 1e6;
}

export function createTools(service) {
  return [
    tool({
      name: 'serial_status',
      description: 'List serial ports and the one open port, its recording file, bytes and the active decoder adapter. Read-only; the port itself is opened and closed by the human panel.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      run: async () => service.state(),
    }),
    tool({
      name: 'serial_send',
      description: 'Send bytes on the open port (agent may send; only the human opens/closes). text or hex, optional line ending.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'UTF-8 text to send.' },
          hex: { type: 'string', description: 'Hex bytes, e.g. "AA 55 01". Takes precedence over text.' },
          append: { type: 'string', enum: ['none', 'cr', 'lf', 'crlf'], description: 'Line ending to append.' },
        },
        additionalProperties: false,
      },
      run: async (args) => service.send({ text: args.text, hex: args.hex, append: args.append }),
    }),
    tool({
      name: 'serial_query',
      description: 'Query the current/last recording without dumping raw lines: template clusters with counts/rates, or bounded regex hits. Use this instead of reading the whole log.',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['summary', 'search'], description: 'summary = template clustering; search = regex hits with context.' },
          pattern: { type: 'string', description: 'Optional JavaScript regex filter (summary) or required search pattern.' },
          maxLines: { type: 'integer', description: 'Scan budget, default 200000 lines.', minimum: 1, maximum: 5000000 },
          top: { type: 'integer', description: 'How many template clusters to return (default 15).', minimum: 1, maximum: 50 },
          samples: { type: 'integer', description: 'How many sample lines to return (default 8).', minimum: 0, maximum: 30 },
          maxHits: { type: 'integer', description: 'Search hits to return (default 20).', minimum: 1, maximum: 100 },
        },
        additionalProperties: false,
      },
      run: async (args) => service.query({
        mode: args.mode || 'summary',
        pattern: args.pattern,
        maxLines: args.maxLines,
        top: args.top,
        samples: args.samples,
        maxHits: args.maxHits,
      }),
    }),
    tool({
      name: 'serial_decode',
      description: 'Run a decoder spec on the current recording (or the live window): text lines via regex capture groups, or framed HEX via sync/length/fields/checksum. Returns compact stats, channel ranges and a few decoded samples; sets the active adapter used by the panel waveform.',
      parameters: {
        type: 'object',
        properties: {
          spec: { type: 'object', description: 'Decoder spec object. Either {"type":"line",...} or {"type":"frame",...}.' },
          specPath: { type: 'string', description: 'Path to a JSON decoder spec in the workspace; alternative to spec.' },
          source: { type: 'string', enum: ['file', 'live'], description: 'Decode the current recording (default) or the recent live window.' },
          maxSamples: { type: 'integer', description: 'Per-channel sample cap (default 200000).', minimum: 1, maximum: 1000000 },
          activate: { type: 'boolean', description: 'Make this the active adapter for the panel/waveform (default true).' },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        const result = await service.decode({
          spec: args.spec,
          specPath: args.specPath,
          source: args.source || 'file',
          maxSamples: args.maxSamples || 200000,
          activate: args.activate !== false,
        });
        return {
          adapter: result.spec,
          source: result.source || (args.source || 'file'),
          stats: result.stats,
          channels: channelStats(result.series),
          preview: result.preview,
        };
      },
    }),
    tool({
      name: 'serial_wave',
      description: 'Render decoded channels as a PNG the model can view with read_image. Uses the active adapter unless spec/specPath is given. Returns the image path and the exact axis ranges used; re-render with tMinSec/yMin/yMax to zoom.',
      parameters: {
        type: 'object',
        properties: {
          spec: { type: 'object', description: 'Optional decoder spec object.' },
          specPath: { type: 'string', description: 'Optional decoder spec JSON path.' },
          source: { type: 'string', enum: ['file', 'live'], description: 'Data source (default: active adapter source).' },
          width: { type: 'integer', description: 'Image width, default 1100.', minimum: 320, maximum: 2400 },
          height: { type: 'integer', description: 'Image height, default 460.', minimum: 220, maximum: 1200 },
          tMinSec: { type: 'number', description: 'Window start in seconds from the first sample.' },
          tMaxSec: { type: 'number', description: 'Window end in seconds from the first sample.' },
          yMin: { type: 'number', description: 'Fixed Y minimum (auto by default).' },
          yMax: { type: 'number', description: 'Fixed Y maximum (auto by default).' },
          channels: { type: 'array', items: { type: 'string' }, description: 'Channel ids to draw (all by default).' },
          out: { type: 'string', description: 'Optional PNG output path; defaults to a temp path.' },
        },
        additionalProperties: false,
      },
      run: async (args) => service.renderWavePng({
        spec: args.spec,
        specPath: args.specPath,
        source: args.source,
        width: args.width,
        height: args.height,
        tMinSec: args.tMinSec,
        tMaxSec: args.tMaxSec,
        yMin: args.yMin,
        yMax: args.yMax,
        channels: args.channels,
        out: args.out,
      }),
    }),
  ];
}
