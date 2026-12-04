/**
 * Context-cheap text queries over one recording.
 *
 * The agent should not pull raw lines into its context: it asks for templates,
 * counts, rates and a few samples instead. Everything here streams the .slog
 * and returns a bounded summary, never the whole file.
 */
import { SlogReader } from './codec.mjs';
import { LineAssembler } from './lines.mjs';
import { SerialError } from './errors.mjs';

/** Stream every assembled line of a recording, in order. */
export async function scanLines(filePath, onLine, { lineEnding = 'any', includeTx = true } = {}) {
  const reader = await SlogReader.open(filePath);
  const assembler = new LineAssembler({ lineEnding });
  let lineNo = 0;
  const summary = await reader.scan(async (rec) => {
    const dir = rec.kind === 1 ? 'tx' : 'rx';
    if (dir === 'tx' && !includeTx) return;
    const lines = assembler.feed({ bytes: rec.bytes, seq: rec.offset, tWallMs: rec.tWallMs });
    for (const line of lines) {
      const item = {
        line: lineNo += 1,
        seq: line.seq,
        dir,
        text: line.text,
        partial: line.partial,
        tMonoUs: rec.tMonoUs,
        tWallMs: rec.tWallMs,
      };
      const stop = await onLine(item);
      if (stop === false) return false;
    }
  });
  for (const line of assembler.flush(summary.lastWall)) {
    const item = {
      line: lineNo += 1,
      seq: line.seq,
      dir: 'rx',
      text: line.text,
      partial: true,
      tMonoUs: summary.lastT,
      tWallMs: line.tWallMs,
    };
    const stop = await onLine(item);
    if (stop === false) break;
  }
  return summary;
}

/** Normalize a log line into a template: numbers, hex, UUIDs and timestamps become placeholders. */
export function normalizeTemplate(text) {
  let s = String(text ?? '');
  // ANSI escape sequences and carriage returns are presentation, not content.
  s = s.replace(/\u001b\[[0-9;]*m/g, '').replace(/\r/g, '');
  s = s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
  s = s.replace(/\b0x[0-9a-f]+\b/gi, '0x<hex>');
  s = s.replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?\b/g, '<time>');
  s = s.replace(/-?\b\d+(?:\.\d+)?\b/g, '<n>');
  s = s.replace(/\s+/g, ' ').trim();
  return s.slice(0, 160);
}

function compilePattern(pattern) {
  if (pattern === undefined || pattern === null || pattern === '') return null;
  try {
    return new RegExp(String(pattern));
  } catch (err) {
    throw new SerialError('E_BAD_PATTERN', 'invalid pattern: ' + (err && err.message ? err.message : String(err)), {
      hint: 'Pattern 是 JavaScript 正则；先 serial_query({mode:"search", pattern:"timeout"}) 试一下。',
      fix: ['修正正则', '重试'],
    });
  }
}

/**
 * Summarize a recording: template clustering plus a few samples.
 * @param {{filePath:string, pattern?:string, lineEnding?:string, maxLines?:number, top?:number, samples?:number}} opts
 */
export async function summarize({
  filePath,
  pattern,
  lineEnding = 'any',
  maxLines = 200000,
  top = 15,
  samples = 8,
} = {}) {
  const re = compilePattern(pattern);
  const templates = new Map();
  const sampleLines = [];
  let total = 0;
  let matched = 0;
  let truncated = false;
  let firstT = null;
  let lastT = null;

  await scanLines(filePath, (line) => {
    if (total >= maxLines) { truncated = true; return false; }
    total += 1;
    if (firstT === null) firstT = line.tMonoUs;
    lastT = line.tMonoUs;
    if (re && !re.test(line.text)) return;
    matched += 1;
    const key = normalizeTemplate(line.text);
    let row = templates.get(key);
    if (!row) {
      row = { template: key, count: 0, firstMs: line.tWallMs, lastMs: line.tWallMs, sample: line.text.slice(0, 240), dirs: { rx: 0, tx: 0 } };
      templates.set(key, row);
    }
    row.count += 1;
    row.lastMs = line.tWallMs;
    row.dirs[line.dir] = (row.dirs[line.dir] || 0) + 1;
    if (sampleLines.length < samples) sampleLines.push({ line: line.line, dir: line.dir, tWallMs: line.tWallMs, text: line.text.slice(0, 240) });
  }, { lineEnding });

  const durationSec = firstT === null ? 0 : Math.max(0, (lastT - firstT) / 1e6);
  const topTemplates = [...templates.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, top)
    .map((row) => ({ ...row, rateHz: durationSec > 0 ? round(row.count / durationSec) : null }));
  return {
    filePath,
    lines: total,
    matched,
    matchRate: total > 0 ? round(matched / total) : 0,
    durationSec: round(durationSec),
    uniqueTemplates: templates.size,
    truncated,
    templates: topTemplates,
    samples: sampleLines,
  };
}

/** Search one recording for a pattern and return bounded hits plus neighbours. */
export async function search({ filePath, pattern, maxHits = 20, context = 0, lineEnding = 'any', maxLines = 200000 } = {}) {
  const re = compilePattern(pattern);
  if (!re) throw new SerialError('E_INVALID_ARGS', 'pattern is required for search', { hint: 'seral_query({mode:"search", pattern:"..."})' });
  const hits = [];
  let total = 0;
  let matched = 0;
  let truncated = false;
  let ring = [];
  await scanLines(filePath, (line) => {
    if (total >= maxLines) { truncated = true; return false; }
    total += 1;
    const hit = re.test(line.text);
    if (hit) matched += 1;
    if (context > 0) {
      ring.push({ line: line.line, dir: line.dir, tWallMs: line.tWallMs, text: line.text.slice(0, 240) });
      if (ring.length > context * 2 + 1) ring.shift();
      if (hit) {
        const idx = ring.findIndex((r) => r.line === line.line);
        hits.push({ line: line.line, tWallMs: line.tWallMs, text: line.text.slice(0, 240), before: ring.slice(0, idx), after: [] });
        if (hits.length >= maxHits) return false;
      } else if (hits.length > 0 && hits[hits.length - 1].after.length < context && line.line > hits[hits.length - 1].line) {
        hits[hits.length - 1].after.push({ line: line.line, dir: line.dir, tWallMs: line.tWallMs, text: line.text.slice(0, 240) });
      }
    } else if (hit) {
      hits.push({ line: line.line, dir: line.dir, tWallMs: line.tWallMs, text: line.text.slice(0, 240) });
      if (hits.length >= maxHits) return false;
    }
  }, { lineEnding });
  return { filePath, lines: total, matched, hits: context > 0 ? hits : hits, truncated, returned: hits.length };
}

function round(n) {
  return Math.round(n * 1000) / 1000;
}
