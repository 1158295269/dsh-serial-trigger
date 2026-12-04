/**
 * Decoder/adapter runtime for text lines and framed HEX protocols.
 *
 * The agent writes a small JSON spec (a file path or an inline object); this
 * module turns a recording or the live buffer into named numeric channels.
 * It is deliberately data-only: no field semantics are invented here.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { SlogReader } from './codec.mjs';
import { LineAssembler } from './lines.mjs';
import { SerialError } from './errors.mjs';

const TYPES = new Set(['line', 'frame']);
const VALUE_TYPES = new Set([
  'u8', 'i8', 'u16le', 'u16be', 'i16le', 'i16be',
  'u32le', 'u32be', 'i32le', 'i32be', 'f32le', 'f32be',
]);

/** Read and validate a decoder spec from a path or an object. */
export async function loadSpec(input) {
  let spec = input;
  if (typeof input === 'string') {
    const path = resolve(input);
    let text;
    try {
      text = await readFile(path, 'utf8');
    } catch (err) {
      throw new SerialError('E_NO_SPEC', 'cannot read adapter spec ' + path + ': ' + (err && err.message ? err.message : String(err)), {
        hint: '先让 agent 把 spec JSON 写进工作区，再传它的路径。',
        fix: ['写 spec 文件', '重试'],
      });
    }
    try {
      spec = JSON.parse(text);
    } catch (err) {
      throw new SerialError('E_BAD_SPEC', 'adapter spec is not valid JSON: ' + (err && err.message ? err.message : String(err)), {
        hint: 'spec 必须是 JSON 对象。',
        fix: ['修正 JSON', '重试'],
      });
    }
  }
  return normalizeSpec(spec);
}

/** Validate a raw spec object and fill defaults. */
export function normalizeSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new SerialError('E_BAD_SPEC', 'adapter spec must be a JSON object', { hint: '形如 {"type":"line","pattern":"...","channels":[...]}。' });
  }
  if (!TYPES.has(spec.type)) {
    throw new SerialError('E_BAD_SPEC', 'adapter spec type must be "line" or "frame"', { hint: 'type:"line" 适合文本日志，type:"frame" 适合 HEX 帧。' });
  }
  const normalized = {
    type: spec.type,
    name: String(spec.name ?? 'adapter').slice(0, 80),
    includeTx: spec.includeTx === true,
    channels: [],
  };
  if (!Array.isArray(spec.channels) || spec.channels.length === 0) {
    throw new SerialError('E_BAD_SPEC', 'adapter spec needs at least one channel', { hint: 'channels: [{id:"temp", ...}]' });
  }
  if (spec.channels.length > 64) {
    throw new SerialError('E_BAD_SPEC', 'adapter spec has too many channels (max 64)', { hint: '只保留要画/要查的通道。' });
  }
  const seen = new Set();
  for (const ch of spec.channels) {
    const id = String((ch && ch.id) ?? '').trim();
    if (!id) throw new SerialError('E_BAD_SPEC', 'each channel needs an id', { hint: 'channel id 用短英文，如 "vbat"。' });
    if (seen.has(id)) throw new SerialError('E_BAD_SPEC', 'duplicate channel id: ' + id, { hint: '通道 id 必须唯一。' });
    seen.add(id);
    normalized.channels.push({
      id,
      label: String(ch.label ?? id).slice(0, 80),
      unit: String(ch.unit ?? '').slice(0, 24),
      scale: Number(ch.scale ?? 1),
      offset: Number(ch.offset ?? 0),
      ...(spec.type === 'line'
        ? { group: Number(ch.group) }
        : { field: String(ch.field ?? id) }),
    });
  }

  if (spec.type === 'line') {
    if (typeof spec.pattern !== 'string' || spec.pattern === '') {
      throw new SerialError('E_BAD_SPEC', 'line spec needs a pattern', { hint: 'pattern 是 JavaScript 正则，通道用捕获组。' });
    }
    try {
      normalized.regex = new RegExp(spec.pattern);
    } catch (err) {
      throw new SerialError('E_BAD_SPEC', 'invalid line pattern: ' + (err && err.message ? err.message : String(err)), { hint: '修正正则语法。' });
    }
    normalized.lineEnding = ['any', 'lf', 'crlf'].includes(spec.lineEnding) ? spec.lineEnding : 'any';
    for (const ch of normalized.channels) {
      if (!Number.isInteger(ch.group) || ch.group < 1) {
        throw new SerialError('E_BAD_SPEC', 'line channel ' + ch.id + ' needs a 1-based capture group', { hint: '{"id":"vbat","group":1}' });
      }
    }
    return normalized;
  }

  // frame spec
  if (!Array.isArray(spec.sync) || spec.sync.length === 0 || spec.sync.length > 8) {
    throw new SerialError('E_BAD_SPEC', 'frame spec needs sync bytes (1-8)', { hint: '例如 "sync":[170,85]。' });
  }
  normalized.sync = Buffer.from(spec.sync.map((n) => Number(n) & 0xff));
  normalized.maxFrameBytes = clampInt(spec.maxFrameBytes ?? 4096, 8, 1 << 20);
  normalized.fixedLength = spec.fixedLength ? clampInt(spec.fixedLength, 1, normalized.maxFrameBytes) : null;
  normalized.length = null;
  if (!normalized.fixedLength) {
    const l = spec.length;
    if (!l || typeof l !== 'object') {
      throw new SerialError('E_BAD_SPEC', 'frame spec needs fixedLength or a length field', { hint: '{"length":{"offset":2,"size":1,"endian":"le","includesHeader":true}}' });
    }
    normalized.length = {
      offset: clampInt(l.offset ?? 0, 0, 1024),
      size: clampInt(l.size ?? 1, 1, 4),
      endian: l.endian === 'be' ? 'be' : 'le',
      includesHeader: l.includesHeader !== false,
      adjust: Number.isFinite(Number(l.adjust)) ? Number(l.adjust) : 0,
      max: clampInt(l.max ?? normalized.maxFrameBytes, 1, normalized.maxFrameBytes),
    };
  } else {
    normalized.headerSize = normalized.fixedLength;
  }
  normalized.headerSize = clampInt(
    spec.headerSize ?? (normalized.fixedLength ?? (normalized.sync.length + normalized.length.size)),
    1,
    4096,
  );
  normalized.tailSize = clampInt(spec.tailSize ?? 0, 0, 4096);
  normalized.fields = {};
  if (spec.fields && typeof spec.fields === 'object') {
    for (const [id, def] of Object.entries(spec.fields)) {
      if (!def || typeof def !== 'object') continue;
      if (!VALUE_TYPES.has(def.type)) {
        throw new SerialError('E_BAD_SPEC', 'field ' + id + ' has unsupported type ' + String(def.type), {
          hint: '可用类型：' + [...VALUE_TYPES].join(', '),
        });
      }
      normalized.fields[id] = {
        offset: clampInt(def.offset ?? 0, 0, 65535),
        type: def.type,
        ...(def.scale !== undefined ? { scale: Number(def.scale) } : {}),
      };
    }
  }
  for (const ch of normalized.channels) {
    if (!normalized.fields[ch.field]) {
      throw new SerialError('E_BAD_SPEC', 'channel ' + ch.id + ' references unknown field ' + ch.field, {
        hint: '先在 fields 里定义该字段。',
      });
    }
  }
  if (spec.checksum) {
    const c = spec.checksum;
    if (!['sum8', 'xor8', 'crc16modbus'].includes(c.algorithm)) {
      throw new SerialError('E_BAD_SPEC', 'unsupported checksum algorithm ' + String(c.algorithm), {
        hint: '支持 sum8 / xor8 / crc16modbus。',
      });
    }
    normalized.checksum = {
      algorithm: c.algorithm,
      from: integerIndex(c.from ?? 0),
      to: integerIndex(c.to ?? -1),
      storedAt: integerIndex(c.storedAt ?? -1),
    };
  }
  return normalized;
}

function integerIndex(v) {
  return Number.isInteger(Number(v)) ? Number(v) : 0;
}
function clampInt(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function readValue(type, buf, offset) {
  switch (type) {
    case 'u8': return buf.readUInt8(offset);
    case 'i8': return buf.readInt8(offset);
    case 'u16le': return buf.readUInt16LE(offset);
    case 'u16be': return buf.readUInt16BE(offset);
    case 'i16le': return buf.readInt16LE(offset);
    case 'i16be': return buf.readInt16BE(offset);
    case 'u32le': return buf.readUInt32LE(offset);
    case 'u32be': return buf.readUInt32BE(offset);
    case 'i32le': return buf.readInt32LE(offset);
    case 'i32be': return buf.readInt32BE(offset);
    case 'f32le': return buf.readFloatLE(offset);
    case 'f32be': return buf.readFloatBE(offset);
    default: return NaN;
  }
}
function valueSize(type) {
  if (type === 'u8' || type === 'i8') return 1;
  if (type === 'u16le' || type === 'u16be' || type === 'i16le' || type === 'i16be') return 2;
  return 4;
}

/** Incremental line decoder. */
class LineDecoder {
  constructor(spec) {
    this.spec = spec;
    this.assembler = new LineAssembler({ lineEnding: spec.lineEnding });
    this.lines = 0;
    this.matched = 0;
    this.firstT = null;
    this.lastT = null;
    this.preview = [];
  }
  push(bytes, tMonoUs, tWallMs) {
    const out = [];
    for (const line of this.assembler.feed({ bytes, seq: 0, tWallMs })) {
      out.push(...this._match(line.text, tMonoUs));
    }
    return out;
  }
  flush(tMonoUs, tWallMs) {
    const out = [];
    for (const line of this.assembler.flush(tWallMs)) out.push(...this._match(line.text, tMonoUs));
    return out;
  }
  _match(text, t) {
    this.lines += 1;
    if (this.firstT === null) this.firstT = t;
    this.lastT = t;
    const m = this.spec.regex.exec(text);
    if (!m) return [];
    this.matched += 1;
    if (this.preview.length < 10) this.preview.push({ t: round(t / 1e6, 6), text: text.slice(0, 200) });
    const out = [];
    for (const ch of this.spec.channels) {
      const raw = m[ch.group];
      if (raw === undefined) continue;
      const value = Number(raw);
      if (!Number.isFinite(value)) continue;
      out.push({ t, id: ch.id, v: value * ch.scale + ch.offset });
    }
    return out;
  }
}

/** Incremental framed decoder with timestamped byte buffer. */
class FrameDecoder {
  constructor(spec) {
    this.spec = spec;
    this.buf = Buffer.alloc(0);
    this.chunks = [];
    this.bytes = 0;
    this.frames = 0;
    this.matched = 0;
    this.resyncs = 0;
    this.crcFail = 0;
    this.lengthErrors = 0;
    this.firstT = null;
    this.lastT = null;
    this.preview = [];
    this.index = 0;
  }
  push(chunk, tMonoUs) {
    if (!chunk || chunk.length === 0) return [];
    const start = this.buf.length;
    this.chunks.push({ start, len: chunk.length, t: tMonoUs });
    this.buf = this.buf.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buf, chunk]);
    this.bytes += chunk.length;
    return this._drain();
  }
  flush() { return []; }
  _timeAt(pos) {
    for (const c of this.chunks) if (c.start <= pos && pos < c.start + c.len) return c.t;
    return this.chunks.length > 0 ? this.chunks[0].t : 0;
  }
  _consume(n) {
    if (n <= 0) return;
    this.buf = this.buf.subarray(n);
    for (const c of this.chunks) {
      c.start -= n;
    }
    this.chunks = this.chunks.filter((c) => c.start + c.len > 0);
    for (const c of this.chunks) if (c.start < 0) { c.len += c.start; c.start = 0; }
  }
  _drain() {
    const out = [];
    const sync = this.spec.sync;
    let guard = 0;
    while (this.buf.length > 0 && guard < 100000) {
      guard += 1;
      const syncAt = this.buf.indexOf(sync, 0);
      if (syncAt < 0) {
        const keep = Math.min(this.buf.length, sync.length - 1);
        this._consume(this.buf.length - keep);
        break;
      }
      if (syncAt > 0) { this._consume(syncAt); this.resyncs += 1; continue; }
      const total = this._totalLength();
      if (total === null) break; // need more bytes
      if (total === false) {
        this.lengthErrors += 1;
        this._consume(1);
        this.resyncs += 1;
        continue;
      }
      if (this.buf.length < total) break;
      const frame = this.buf.subarray(0, total);
      const t = this._timeAt(0);
      this._emit(frame, t, out);
      this._consume(total);
    }
    return out;
  }
  _totalLength() {
    const spec = this.spec;
    if (spec.fixedLength) return spec.fixedLength;
    if (this.buf.length < spec.length.offset + spec.length.size) return null;
    let raw = 0;
    for (let i = 0; i < spec.length.size; i += 1) {
      raw = spec.length.endian === 'be'
        ? (raw * 256) + this.buf[spec.length.offset + i]
        : raw + (this.buf[spec.length.offset + i] << (8 * i));
    }
    if (raw <= 0 || raw > spec.length.max) return false;
    const total = spec.length.includesHeader ? raw + spec.length.adjust : spec.headerSize + raw + spec.tailSize + spec.length.adjust;
    if (total < spec.headerSize || total > spec.maxFrameBytes) return false;
    return total;
  }
  _emit(frame, t, out) {
    this.frames += 1;
    if (this.firstT === null) this.firstT = t;
    this.lastT = t;
    const spec = this.spec;
    let crcOk = null;
    if (spec.checksum) {
      crcOk = verifyChecksum(spec.checksum, frame);
      if (crcOk === false) this.crcFail += 1;
    }
    const values = {};
    for (const ch of spec.channels) {
      const def = spec.fields[ch.field];
      try {
        if (def.offset + valueSize(def.type) > frame.length) continue;
        const raw = readValue(def.type, frame, def.offset);
        const scaled = raw * (def.scale ?? 1) * ch.scale + ch.offset;
        if (!Number.isFinite(scaled)) continue;
        values[ch.id] = scaled;
        out.push({ t, id: ch.id, v: scaled });
      } catch { /* field out of frame: skip */ }
    }
    this.matched += 1;
    if (this.preview.length < 10) {
      this.preview.push({ index: this.index, t: round(t / 1e6, 6), bytes: frame.length, crcOk, fields: values });
      this.index += 1;
    }
  }
}

function verifyChecksum(checksum, frame) {
  const len = frame.length;
  const from = checksum.from < 0 ? Math.max(0, len + checksum.from) : Math.min(len, checksum.from);
  const to = checksum.to < 0 ? Math.max(0, len + checksum.to) : Math.min(len - 1, checksum.to);
  const storedAt = checksum.storedAt < 0 ? Math.max(0, len + checksum.storedAt) : Math.min(len - 1, checksum.storedAt);
  if (to < from || storedAt >= len) return false;
  let sum = 0;
  let xor = 0;
  for (let i = from; i <= to; i += 1) { sum = (sum + frame[i]) & 0xff; xor ^= frame[i]; }
  if (checksum.algorithm === 'sum8') return (sum & 0xff) === frame[storedAt];
  if (checksum.algorithm === 'xor8') return (xor & 0xff) === frame[storedAt];
  // crc16modbus: two stored bytes, little-endian
  if (storedAt + 1 >= len) return false;
  let crc = 0xffff;
  for (let i = from; i <= to; i += 1) {
    crc ^= frame[i];
    for (let b = 0; b < 8; b += 1) crc = (crc & 1) ? ((crc >>> 1) ^ 0xa001) : (crc >>> 1);
  }
  return crc === (frame[storedAt] | (frame[storedAt + 1] << 8));
}

function createDecoder(spec) {
  return spec.type === 'line' ? new LineDecoder(spec) : new FrameDecoder(spec);
}

function ensureSpec(spec) {
  if (spec && spec.type === 'line' && spec.regex instanceof RegExp) return spec;
  if (spec && spec.type === 'frame' && Buffer.isBuffer(spec.sync)) return spec;
  return normalizeSpec(spec);
}

/**
 * Decode an iterable of {bytes,tMonoUs} batches into samples + stats.
 * @param {Iterable<{bytes:Uint8Array,tMonoUs:number,dir?:number}>} batches
 */
export function decodeBatches(batches, specInput, { maxSamples = 200000 } = {}) {
  const spec = ensureSpec(specInput);
  const decoder = createDecoder(spec);
  const series = new Map();
  for (const ch of spec.channels) series.set(ch.id, { id: ch.id, label: ch.label, unit: ch.unit, t: [], v: [], dropped: 0 });
  let emitted = 0;
  const pushSamples = (samples) => {
    for (const s of samples) {
      const row = series.get(s.id);
      if (!row) continue;
      if (row.t.length >= maxSamples) { row.dropped += 1; continue; }
      row.t.push(s.t);
      row.v.push(s.v);
      emitted += 1;
    }
  };
  for (const batch of batches) {
    if (!spec.includeTx && batch.dir === 1) continue;
    pushSamples(decoder.push(batch.bytes, batch.tMonoUs, batch.tWallMs));
  }
  pushSamples(decoder.flush(decoder.lastT ?? 0, Date.now()));
  const stats = {
    type: spec.type,
    bytes: decoder.bytes ?? 0,
    frames: decoder.frames ?? 0,
    matched: decoder.matched ?? 0,
    lines: decoder.lines ?? 0,
    resyncs: decoder.resyncs ?? 0,
    lengthErrors: decoder.lengthErrors ?? 0,
    crcFail: decoder.crcFail ?? 0,
    firstT: decoder.firstT,
    lastT: decoder.lastT,
    samples: emitted,
  };
  return {
    spec: { type: spec.type, name: spec.name, channels: spec.channels },
    stats,
    series: [...series.values()],
    preview: decoder.preview,
  };
}

/** Decode one .slog recording. */
export async function decodeFile(filePath, specInput, { maxSamples = 200000, includeTx } = {}) {
  const spec = ensureSpec(specInput);
  const effective = includeTx === undefined ? spec : { ...spec, includeTx };
  const reader = await SlogReader.open(filePath);
  const decoder = createDecoder(effective);
  const series = new Map();
  for (const ch of effective.channels) series.set(ch.id, { id: ch.id, label: ch.label, unit: ch.unit, t: [], v: [], dropped: 0 });
  let emitted = 0;
  const pushSamples = (samples) => {
    for (const s of samples) {
      const row = series.get(s.id);
      if (!row) continue;
      if (row.t.length >= maxSamples) { row.dropped += 1; continue; }
      row.t.push(s.t);
      row.v.push(s.v);
      emitted += 1;
    }
  };
  const summary = await reader.scan(async (rec) => {
    if (!effective.includeTx && rec.kind === 1) return;
    if (rec.kind !== 0 && rec.kind !== 1) return;
    pushSamples(decoder.push(rec.bytes, rec.tMonoUs, rec.tWallMs));
  });
  pushSamples(decoder.flush(decoder.lastT ?? summary.lastT, Date.now()));
  return {
    filePath,
    spec: { type: spec.type, name: spec.name, channels: spec.channels },
    stats: {
      type: spec.type,
      bytes: summary.rxBytes + summary.txBytes,
      frames: decoder.frames ?? 0,
      matched: decoder.matched ?? 0,
      lines: decoder.lines ?? 0,
      resyncs: decoder.resyncs ?? 0,
      lengthErrors: decoder.lengthErrors ?? 0,
      crcFail: decoder.crcFail ?? 0,
      firstT: decoder.firstT,
      lastT: decoder.lastT,
      samples: emitted,
      truncated: summary.truncated,
    },
    series: [...series.values()],
    preview: decoder.preview,
  };
}

function round(n, digits) {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

export { createDecoder, crc16modbus };
function crc16modbus(buf, from = 0, to = buf.length - 1) {
  let crc = 0xffff;
  for (let i = from; i <= to; i += 1) {
    crc ^= buf[i];
    for (let b = 0; b < 8; b += 1) crc = (crc & 1) ? ((crc >>> 1) ^ 0xa001) : (crc >>> 1);
  }
  return crc;
}
