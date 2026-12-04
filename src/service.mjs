/**
 * Minimal serial service: one human-open port, one streaming recording, a small
 * live window for the panel, and the data-plane operations the agent may use.
 * The agent never opens or closes the port; it reads, queries, decodes, sends
 * and renders.
 */
import { performance } from 'node:perf_hooks';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { createSerialBackend } from './serial-backend.mjs';
import { createRecording } from './record.mjs';
import { LineAssembler } from './lines.mjs';
import { SerialError } from './errors.mjs';
import { summarize, search } from './query.mjs';
import { loadSpec, decodeFile, decodeBatches } from './decode.mjs';
import { renderWavePng } from './wave.mjs';
import { ioPath } from './paths.mjs';

const LIVE_CAP_BYTES = 4 << 20;
const LINE_CAP = 4000;
const MAX_SERIES_POINTS = 200000;

export class SerialService {
  constructor(opts = {}) {
    this.backend = opts.backend || createSerialBackend();
    this.port = null;
    this.lastFile = null;
    this.lines = [];
    this.lineSeq = 0;
    this.byteSeq = 0;
    this.assemblers = { rx: new LineAssembler({ lineEnding: 'any' }), tx: new LineAssembler({ lineEnding: 'any' }) };
    this.liveChunks = [];
    this.liveBytes = 0;
    this.adapter = null;
    this.waveDir = opts.waveDir || join(tmpdir(), 'dsh-serial-trigger');
    this.writeTimeoutMs = Number.isFinite(opts.writeTimeoutMs) ? opts.writeTimeoutMs : 2500;
    this._opening = false;
  }

  /** Real ports from the driver, merged with the one this service holds open. */
  async listPorts() {
    let ports = [];
    try { ports = await this.backend.list(); } catch { ports = []; }
    const open = this.port && this.port.state === 'open' ? this.port : null;
    const rows = ports.map((p) => ({
      path: p.path,
      friendlyName: p.friendlyName || '',
      manufacturer: p.manufacturer || '',
      open: !!open && String(open.path).toLowerCase() === String(p.path).toLowerCase(),
    }));
    if (open && !rows.some((p) => String(p.path).toLowerCase() === String(open.path).toLowerCase())) {
      rows.unshift({ path: open.path, friendlyName: '', manufacturer: '', open: true });
    }
    return rows;
  }

  async state() {
    const ports = await this.listPorts();
    return {
      ports,
      open: this.port && this.port.state === 'open' ? publicPort(this.port) : null,
      lastFile: this.lastFile ? { path: this.lastFile.path, dir: this.lastFile.dir, bytes: this.lastFile.bytes, records: this.lastFile.records, closedAt: this.lastFile.closedAt } : null,
      adapter: this.adapterMeta(),
    };
  }

  adapterMeta() {
    if (!this.adapter) return null;
    return {
      name: this.adapter.spec.name,
      type: this.adapter.spec.type,
      channels: this.adapter.spec.channels.map((c) => ({ id: c.id, label: c.label, unit: c.unit })),
      source: this.adapter.source,
      specPath: this.adapter.specPath || null,
      updatedAt: this.adapter.updatedAt,
    };
  }

  async open({ path, baudRate = 115200, dir } = {}) {
    if (this._opening) throw new SerialError('E_PORT_BUSY', 'an open request is already running', { hint: '等上一次打开结束。' });
    if (this.port && this.port.state === 'open') {
      throw new SerialError('E_PORT_BUSY', 'already recording ' + this.port.path, {
        hint: '先关闭当前端口，再打开另一个。首版只支持单串口。',
        fix: ['先点击关闭', '再打开目标端口'],
      });
    }
    if (!path || typeof path !== 'string') throw new SerialError('E_INVALID_ARGS', 'port path is required', { hint: '从面板端口列表里选一个。' });
    this._opening = true;
    let recording = null;
    try {
      recording = await createRecording({ dir, port: path, baud: baudRate });
      const device = await this.backend.open({
        path,
        baudRate,
        onData: (chunk) => this._record('rx', chunk),
        onError: (err) => { if (this.port) { this.port.error = err && err.message ? err.message : String(err); } },
      });
      this.lines = [];
      this.lineSeq = 0;
      this.byteSeq = 0;
      this.assemblers = { rx: new LineAssembler({ lineEnding: 'any' }), tx: new LineAssembler({ lineEnding: 'any' }) };
      this.liveChunks = [];
      this.liveBytes = 0;
      this.port = {
        path,
        baud: baudRate,
        dir: recording.dir,
        filePath: recording.path,
        writer: recording.writer,
        device,
        state: 'open',
        openedAt: Date.now(),
        openedMono: performance.now(),
        bytesRx: 0,
        bytesTx: 0,
        records: 0,
        error: '',
      };
      return publicPort(this.port);
    } catch (err) {
      if (recording && recording.writer) await recording.writer.close().catch(() => {});
      this._opening = false;
      throw err instanceof SerialError ? err : new SerialError('E_OPEN_FAILED', err && err.message ? err.message : String(err), {
        hint: '端口打不开；检查设备是否被别的程序占用。',
        fix: ['检查串口是否被占用', '重试'],
      });
    } finally {
      this._opening = false;
    }
  }

  _record(dir, bytes) {
    if (!this.port || this.port.state !== 'open') return;
    const chunk = Buffer.from(bytes); // detach from the driver's buffer
    const tMonoUs = Math.round(performance.now() * 1000);
    const tWallMs = Date.now();
    const kind = dir === 'tx' ? 1 : 0;
    try {
      this.port.writer.append({ bytes: chunk, tMonoUs, tWallMs, kind });
    } catch (err) {
      this.port.error = 'recording write failed: ' + (err && err.message ? err.message : String(err));
      return;
    }
    this.port.records += 1;
    if (dir === 'tx') this.port.bytesTx += chunk.length; else this.port.bytesRx += chunk.length;
    this.byteSeq += chunk.length;
    this._pushLive(dir, chunk, tMonoUs, tWallMs);
    this._pushLines(dir, chunk, tMonoUs, tWallMs);
  }

  _pushLive(dir, bytes, tMonoUs, tWallMs) {
    this.liveChunks.push({ dir: dir === 'tx' ? 1 : 0, bytes, tMonoUs, tWallMs });
    this.liveBytes += bytes.length;
    while (this.liveBytes > LIVE_CAP_BYTES && this.liveChunks.length > 1) {
      const dropped = this.liveChunks.shift();
      this.liveBytes -= dropped.bytes.length;
    }
  }

  _pushLines(dir, bytes, tMonoUs, tWallMs) {
    const assembler = this.assemblers[dir];
    const out = assembler.feed({ bytes, seq: this.byteSeq - bytes.length, tWallMs });
    for (const line of out) this._addLine(dir, line, tMonoUs, tWallMs);
  }

  _addLine(dir, line, tMonoUs, tWallMs) {
    this.lineSeq += 1;
    this.lines.push({
      seq: this.lineSeq,
      dir,
      text: line.text,
      partial: !!line.partial,
      tWallMs: line.tWallMs ?? tWallMs,
      tMonoUs,
    });
    if (this.lines.length > LINE_CAP) this.lines.splice(0, this.lines.length - LINE_CAP);
  }

  async send({ text, hex, append } = {}) {
    if (!this.port || this.port.state !== 'open') {
      throw new SerialError('E_PORT_NOT_OPEN', 'no open port', { hint: '先在面板里打开一个串口。' });
    }
    let payload;
    if (hex !== undefined && hex !== '') {
      const clean = String(hex).replace(/\s+/g, '');
      if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) {
        throw new SerialError('E_INVALID_ARGS', 'hex must be even hex digits', { hint: '例如 "AA 55 01 02"。' });
      }
      payload = Buffer.from(clean, 'hex');
    } else {
      payload = Buffer.from(String(text ?? ''), 'utf8');
    }
    const eol = { cr: '\r', lf: '\n', crlf: '\r\n' }[append];
    if (eol) payload = Buffer.concat([payload, Buffer.from(eol, 'utf8')]);
    if (payload.length === 0) throw new SerialError('E_INVALID_ARGS', 'nothing to send', { hint: 'text 或 hex 不能都为空。' });
    // A Windows serial driver can accept the bytes and never call back (or
    // wait on a peer that is not draining). Never hang the panel/tool on it.
    const write = Promise.resolve(this.port.device.write(payload));
    write.catch(() => {});
    let failure = null;
    let timer = null;
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new SerialError('E_SEND_TIMEOUT', 'serial write did not complete in ' + this.writeTimeoutMs + ' ms', {
        hint: '字节可能已进入驱动缓冲，但写回调没有返回；先检查设备是否在收数、是否需要流控。',
        fix: ['检查接收端/流控', '重试 send'],
        retryable: true,
      })), this.writeTimeoutMs);
    });
    try {
      await Promise.race([write, timeout]);
    } catch (err) {
      failure = err;
    } finally {
      clearTimeout(timer);
    }
    // Record the attempt even on timeout: the bytes may have left the host.
    this._record('tx', payload);
    if (failure) throw failure instanceof SerialError ? failure : new SerialError('E_SEND_FAILED', failure && failure.message ? failure.message : String(failure), {
      hint: '串口写入失败；检查端口状态。',
      fix: ['查看串口是否仍打开', '重试'],
      retryable: true,
    });
    return { bytes: payload.length, hex: payload.toString('hex').toUpperCase() };
  }

  tail({ cursor, maxLines = 300 } = {}) {
    const list = this.lines;
    const first = list.length > 0 ? list[0].seq : 0;
    let start = 0;
    if (typeof cursor === 'number' && Number.isFinite(cursor)) {
      if (cursor < first - 1) start = 0; // the caller lost the window
      else start = list.findIndex((line) => line.seq > cursor);
      if (start < 0) start = list.length;
    } else {
      start = Math.max(0, list.length - Math.max(1, Math.min(maxLines, LINE_CAP)));
    }
    const lines = list.slice(start, start + Math.max(1, Math.min(maxLines, LINE_CAP)));
    return {
      lines,
      cursor: lines.length > 0 ? lines[lines.length - 1].seq : (typeof cursor === 'number' ? cursor : this.lineSeq),
      latest: this.lineSeq,
      gap: typeof cursor === 'number' && cursor < first - 1,
    };
  }

  async flushFile() {
    if (this.port && this.port.state === 'open') await this.port.writer.flush();
  }

  currentFile() {
    if (this.port && this.port.state === 'open') return this.port.filePath;
    if (this.lastFile) return this.lastFile.path;
    return null;
  }

  async close() {
    if (!this.port || this.port.state !== 'open') {
      throw new SerialError('E_PORT_NOT_OPEN', 'no open port to close', { hint: '当前没有打开的串口。' });
    }
    const port = this.port;
    port.state = 'closing';
    for (const dir of ['rx', 'tx']) {
      try {
        for (const line of this.assemblers[dir].flush(Date.now())) this._addLine(dir, line, Math.round(performance.now() * 1000), Date.now());
      } catch { /* ignore */ }
    }
    let stats = null;
    try { await port.device.close(); } catch { /* device may already be gone */ }
    try { stats = await port.writer.close(); } catch (err) { port.error = port.error || (err && err.message ? err.message : String(err)); }
    this.lastFile = {
      path: port.filePath,
      dir: port.dir,
      bytes: stats ? stats.bytes : port.bytesRx + port.bytesTx,
      records: stats ? stats.records : port.records,
      closedAt: Date.now(),
    };
    this.port = null;
    return { ...this.lastFile, bytesRx: port.bytesRx, bytesTx: port.bytesTx };
  }

  async query({ mode = 'summary', pattern, maxLines, top, samples, maxHits } = {}) {
    const filePath = this.currentFile();
    if (!filePath) throw new SerialError('E_NO_FILE', 'no recording to query', { hint: '先打开端口并产生一些数据，或等录制结束后查询。' });
    await this.flushFile();
    if (mode === 'search') return search({ filePath, pattern, maxHits: maxHits ?? 20, maxLines: maxLines ?? 200000 });
    return summarize({ filePath, pattern, maxLines: maxLines ?? 200000, top: top ?? 15, samples: samples ?? 8 });
  }

  async resolveSpec({ spec, specPath } = {}) {
    const input = spec ?? specPath;
    if (!input) throw new SerialError('E_NO_SPEC', 'adapter spec is required', { hint: '传 spec 对象或 specPath 文件路径。' });
    return loadSpec(input);
  }

  async decode({ spec, specPath, source = 'file', maxSamples = MAX_SERIES_POINTS, activate = true } = {}) {
    const normalized = await this.resolveSpec({ spec, specPath });
    let result;
    if (source === 'live') {
      if (!this.port || this.port.state !== 'open') throw new SerialError('E_PORT_NOT_OPEN', 'live decode needs an open port', { hint: '打开端口后用 source:"live"。' });
      result = decodeBatches(this.liveChunks, normalized, { maxSamples });
      result = { ...result, source: 'live' };
    } else {
      const filePath = this.currentFile();
      if (!filePath) throw new SerialError('E_NO_FILE', 'no recording to decode', { hint: '先录一段数据。' });
      await this.flushFile();
      result = await decodeFile(filePath, normalized, { maxSamples });
      result = { ...result, source: 'file' };
    }
    if (activate) {
      this.adapter = {
        spec: normalized,
        specPath: typeof specPath === 'string' ? resolve(specPath) : null,
        source,
        updatedAt: Date.now(),
      };
    }
    return result;
  }

  /** Series for the panel and for the PNG renderer, times in seconds relative to the first sample. */
  async waveSeries({ spec, specPath, source = 'file', maxSamples = MAX_SERIES_POINTS } = {}) {
    let normalized;
    if (spec || specPath) normalized = await this.resolveSpec({ spec, specPath });
    else if (this.adapter) normalized = this.adapter.spec;
    else throw new SerialError('E_NO_ADAPTER', 'no adapter selected yet', { hint: '先让 agent 调用 serial_decode，或用面板/工具传 spec。' });
    let decoded;
    if (source === 'live' || (this.adapter && this.adapter.source === 'live' && !spec && !specPath)) {
      if (!this.port || this.port.state !== 'open') throw new SerialError('E_PORT_NOT_OPEN', 'live decode needs an open port', { hint: '打开端口后再看实时波形。' });
      decoded = decodeBatches(this.liveChunks, normalized, { maxSamples });
      decoded = { ...decoded, source: 'live' };
    } else {
      const filePath = this.currentFile();
      if (!filePath) throw new SerialError('E_NO_FILE', 'no recording to decode', { hint: '先录一段数据。' });
      await this.flushFile();
      decoded = await decodeFile(filePath, normalized, { maxSamples });
      decoded = { ...decoded, source: 'file' };
    }
    let base = Infinity;
    for (const s of decoded.series) if (s.t.length > 0 && s.t[0] < base) base = s.t[0];
    if (!Number.isFinite(base)) base = 0;
    return {
      adapter: { name: normalized.name, type: normalized.type, channels: normalized.channels },
      source: decoded.source,
      series: decoded.series.map((s) => ({
        id: s.id,
        label: s.label,
        unit: s.unit,
        t: s.t.map((t) => Math.round((t - base) * 1000) / 1e9), // seconds, 6 decimals
        v: s.v,
        points: s.v.length,
        dropped: s.dropped,
      })),
      stats: decoded.stats,
      preview: decoded.preview,
    };
  }

  async renderWavePng({ spec, specPath, source, width, height, tMinSec, tMaxSec, yMin, yMax, channels, out, maxSamples } = {}) {
    const data = await this.waveSeries({ spec, specPath, source, maxSamples });
    let series = data.series;
    if (Array.isArray(channels) && channels.length > 0) {
      const wanted = new Set(channels.map(String));
      series = series.filter((s) => wanted.has(s.id));
      if (series.length === 0) throw new SerialError('E_INVALID_ARGS', 'none of the requested channels decoded', { hint: '检查 channels 与 adapter 的 id。' });
    }
    const baseUs = 0; // series t is already seconds from the first sample
    const png = renderWavePng({
      series: series.map((s) => ({ ...s, t: s.t.map((t) => t * 1e6) })),
      width, height,
      tMinUs: Number.isFinite(tMinSec) ? tMinSec * 1e6 : undefined,
      tMaxUs: Number.isFinite(tMaxSec) ? tMaxSec * 1e6 : undefined,
      yMin, yMax,
      title: data.adapter.name + ' ' + data.source,
    });
    const dir = this.waveDir;
    await mkdir(ioPath(dir), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const path = out ? resolve(out) : join(dir, 'wave-' + stamp + '.png');
    await writeFile(ioPath(path), png.png);
    return {
      path,
      width: png.width,
      height: png.height,
      adapter: data.adapter,
      source: data.source,
      stats: data.stats,
      range: { tMinSec: png.tMinUs / 1e6, tMaxSec: png.tMaxUs / 1e6, yMin: png.yMin, yMax: png.yMax },
      channels: png.series,
    };
  }

  async dispose() {
    if (this.port && this.port.state === 'open') {
      await this.close().catch(() => {});
    }
    if (this.port && this.port.writer) {
      await this.port.writer.close().catch(() => {});
      this.port = null;
    }
  }
}

function publicPort(port) {
  const mono = performance.now() * 1000 - port.openedMono * 1000;
  return {
    path: port.path,
    baud: port.baud,
    dir: port.dir,
    filePath: port.filePath,
    state: port.state,
    openedAt: port.openedAt,
    bytesRx: port.bytesRx,
    bytesTx: port.bytesTx,
    records: port.records,
    durationSec: Math.round(mono / 1e5) / 10,
    error: port.error || '',
  };
}
