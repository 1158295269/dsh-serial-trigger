/**
 * Server-side waveform renderer for the agent.
 *
 * The interactive panel draws on canvas in the browser; this renderer exists so
 * the model can see the same decoded samples as an image through read_image.
 * Pure JavaScript (zlib + hand-written PNG chunks), no native dependency.
 */
import zlib from 'node:zlib';

const COLORS = [
  [37, 99, 235], [220, 38, 38], [22, 163, 74], [217, 119, 6],
  [124, 58, 237], [8, 145, 178], [190, 24, 93], [101, 163, 13],
];

/** 3x5 bitmap font for the labels this renderer draws (digits and a few glyphs). */
const GLYPHS = {
  '0': [0b111, 0b101, 0b101, 0b101, 0b111], '1': [0b010, 0b110, 0b010, 0b010, 0b111],
  '2': [0b111, 0b001, 0b111, 0b100, 0b111], '3': [0b111, 0b001, 0b111, 0b001, 0b111],
  '4': [0b101, 0b101, 0b111, 0b001, 0b001], '5': [0b111, 0b100, 0b111, 0b001, 0b111],
  '6': [0b111, 0b100, 0b111, 0b101, 0b111], '7': [0b111, 0b001, 0b010, 0b010, 0b010],
  '8': [0b111, 0b101, 0b111, 0b101, 0b111], '9': [0b111, 0b101, 0b111, 0b001, 0b111],
  '-': [0b000, 0b000, 0b111, 0b000, 0b000], '.': [0b000, 0b000, 0b000, 0b000, 0b010],
  ' ': [0b000, 0b000, 0b000, 0b000, 0b000], '#': [0b101, 0b111, 0b101, 0b111, 0b101],
  's': [0b011, 0b100, 0b010, 0b001, 0b110], 't': [0b010, 0b111, 0b010, 0b010, 0b011],
  'x': [0b000, 0b101, 0b010, 0b101, 0b000],
};

function makeCanvas(w, h) {
  const data = Buffer.alloc(w * h * 3, 0xfc);
  return {
    w, h, data,
    put(x, y, r, g, b) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const o = (y * w + x) * 3;
      data[o] = r; data[o + 1] = g; data[o + 2] = b;
    },
  };
}
function line(c, x0, y0, x1, y1, col) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = (dx > dy ? dx : -dy) / 2;
  let x = x0, y = y0;
  for (;;) {
    c.put(x, y, col[0], col[1], col[2]);
    if (x === x1 && y === y1) break;
    const e2 = err;
    if (e2 > -dx) { err -= dy; x += sx; }
    if (e2 < dy) { err += dx; y += sy; }
  }
}
function text(c, x, y, str, col, scale = 1) {
  let cx = x;
  for (const ch of String(str)) {
    const glyph = GLYPHS[ch] || GLYPHS[' '];
    for (let row = 0; row < 5; row += 1) {
      for (let q = 0; q < 3; q += 1) {
        if (glyph[row] & (4 >> q)) {
          for (let a = 0; a < scale; a += 1) for (let b = 0; b < scale; b += 1) c.put(cx + q * scale + a, y + row * scale + b, col[0], col[1], col[2]);
        }
      }
    }
    cx += 4 * scale;
  }
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(w, h, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function niceTicks(min, max, count) {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [min];
  const step0 = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(step0));
  const norm = step0 / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}
function fmt(v) {
  const a = Math.abs(v);
  if (a >= 1000) return String(Math.round(v));
  if (a >= 10) return v.toFixed(0);
  if (a >= 1) return v.toFixed(1);
  return v.toFixed(2);
}

/**
 * Render decoded series to a PNG buffer.
 * @param {{series:Array<{id,label,unit,t:number[],v:number[]}>, width?:number, height?:number,
 *   tMinUs?:number, tMaxUs?:number, yMin?:number, yMax?:number, title?:string}} opts
 */
export function renderWavePng(opts) {
  const width = Math.max(320, Math.min(2400, Number(opts.width) || 1100));
  const height = Math.max(220, Math.min(1200, Number(opts.height) || 460));
  const series = (opts.series || []).filter((s) => s && Array.isArray(s.t) && Array.isArray(s.v) && s.v.length > 0);
  if (series.length === 0) {
    throw new Error('E_NO_SAMPLES: no decoded samples to render');
  }
  let dataTMin = Infinity;
  let dataTMax = -Infinity;
  for (const s of series) {
    for (const t of s.t) {
      if (t < dataTMin) dataTMin = t;
      if (t > dataTMax) dataTMax = t;
    }
  }
  let tMin = Number.isFinite(opts.tMinUs) ? opts.tMinUs : dataTMin;
  let tMax = Number.isFinite(opts.tMaxUs) ? opts.tMaxUs : dataTMax;
  if (!(tMax > tMin)) { tMax = tMin + 1; }
  const explicitY = Number.isFinite(opts.yMin) && Number.isFinite(opts.yMax);
  let yMin = explicitY ? opts.yMin : Infinity;
  let yMax = explicitY ? opts.yMax : -Infinity;
  if (!explicitY) {
    for (const s of series) {
      for (let i = 0; i < s.t.length; i += 1) {
        if (s.t[i] < tMin || s.t[i] > tMax) continue;
        const v = s.v[i];
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      }
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) {
    const mid = Number.isFinite(yMin) ? yMin : 0;
    yMin = mid - 1; yMax = mid + 1;
  } else if (!explicitY) {
    const pad = (yMax - yMin) * 0.06;
    yMin -= pad; yMax += pad;
  }

  const PAD = { l: 58, r: 16, t: 34, b: 38 };
  const PW = width - PAD.l - PAD.r;
  const PH = height - PAD.t - PAD.b;
  const c = makeCanvas(width, height);
  const axis = [205, 210, 218];
  for (let x = PAD.l; x <= PAD.l + PW; x += 1) { c.put(x, PAD.t, ...axis); c.put(x, PAD.t + PH, ...axis); }
  for (let y = PAD.t; y <= PAD.t + PH; y += 1) { c.put(PAD.l, y, ...axis); c.put(PAD.l + PW, y, ...axis); }

  const yTicks = niceTicks(yMin, yMax, 5);
  for (const v of yTicks) {
    const y = Math.round(PAD.t + PH - ((v - yMin) / (yMax - yMin)) * PH);
    if (y < PAD.t || y > PAD.t + PH) continue;
    for (let x = PAD.l + 1; x < PAD.l + PW; x += 1) c.put(x, y, 233, 236, 241);
    text(c, 4, y - 2, fmt(v), [120, 127, 138], 1);
  }
  const tTicks = niceTicks(tMin, tMax, 6);
  for (const v of tTicks) {
    const x = Math.round(PAD.l + ((v - tMin) / (tMax - tMin)) * PW);
    if (x < PAD.l || x > PAD.l + PW) continue;
    for (let y = PAD.t + 1; y < PAD.t + PH; y += 1) c.put(x, y, 233, 236, 241);
    const label = fmt(v / 1e6);
    text(c, x - label.length * 2, PAD.t + PH + 8, label, [120, 127, 138], 1);
  }
  text(c, PAD.l + PW - 4, PAD.t + PH + 20, 's', [120, 127, 138], 1);

  for (const s of series) {
    const color = COLORS[series.indexOf(s) % COLORS.length];
    let prev = null;
    for (let bucket = 0; bucket < PW; bucket += 1) {
      const t0 = tMin + ((tMax - tMin) * bucket) / PW;
      const t1 = tMin + ((tMax - tMin) * (bucket + 1)) / PW;
      let mn = Infinity, mx = -Infinity;
      const n = s.t.length;
      // binary search start, linear scan within the column (samples are sorted)
      let lo = 0, hi = n;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (s.t[mid] < t0) lo = mid + 1; else hi = mid; }
      for (let i = lo; i < n && s.t[i] <= t1; i += 1) {
        const v = s.v[i];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      if (mn === Infinity) continue;
      const x = PAD.l + bucket;
      const yTop = PAD.t + PH - ((mx - yMin) / (yMax - yMin)) * PH;
      const yBot = PAD.t + PH - ((mn - yMin) / (yMax - yMin)) * PH;
      if (prev) line(c, prev[0], prev[1], x, yTop, color);
      line(c, x, yTop, x, yBot, color);
      prev = [x, yBot];
    }
  }

  let lx = PAD.l;
  const ly = height - 14;
  series.forEach((s, i) => {
    const color = COLORS[i % COLORS.length];
    for (let a = 0; a < 7; a += 1) for (let b = 0; b < 7; b += 1) c.put(lx + a, ly + b, color[0], color[1], color[2]);
    lx += 12;
    text(c, lx, ly + 1, '#' + (i + 1), [70, 78, 90], 1);
    lx += 22;
    const range = fmt(s.v.reduce((a, b) => Math.min(a, b), Infinity)) + '..' + fmt(s.v.reduce((a, b) => Math.max(a, b), -Infinity));
    text(c, lx, ly + 1, range, [70, 78, 90], 1);
    lx += range.length * 4 + 14;
  });
  if (opts.title) text(c, PAD.l, 10, String(opts.title).slice(0, 80), [90, 98, 110], 1);
  const png = encodePng(width, height, c.data);
  return { png, width, height, tMinUs: tMin, tMaxUs: tMax, yMin, yMax, series: series.map((s) => ({ id: s.id, points: s.v.length })) };
}
