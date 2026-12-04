/**
 * Recording files for the minimal plugin.
 *
 * One port, one file, one lifetime: the panel opens a port into a user-chosen
 * directory, the file streams from byte zero to close, and nothing indexes or
 * archives it afterwards. The filename is derived from the port and the local
 * open time; the directory picker is the only naming decision the user makes.
 */
import { mkdir, access } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, isAbsolute } from 'node:path';
import { SlogWriter } from './codec.mjs';
import { ioPath } from './paths.mjs';
import { SerialError } from './errors.mjs';

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/** Make a port name safe as one filename component. */
export function sanitizeFileComponent(raw, maxWidth = 48, options = {}) {
  let s = String(raw ?? '').trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  s = s.replace(/\s+/g, '_').replace(/[. ]+$/g, '');
  if (!s) s = 'serial';
  if (RESERVED.test(s) && options.allowReserved !== true) s = '_' + s;
  return s.length > maxWidth ? s.slice(0, maxWidth) : s;
}

/** Local-time stamp used in recording filenames. */
export function localStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate())
    + '-' + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds());
}

/**
 * Create the recording file for one open port.
 * @param {{dir:string, port:string, baud:number, now?:Date}} opts
 * @returns {Promise<{path:string, dir:string, createdAt:number, writer:SlogWriter}>}
 */
export async function createRecording({ dir, port, baud = 115200, now = new Date() } = {}) {
  if (typeof dir !== 'string' || dir.trim() === '') {
    throw new SerialError('E_INVALID_ARGS', '保存目录不能为空', {
      hint: '在面板里选择一个保存目录后再打开端口。',
      fix: ['先选择保存目录', '重试打开端口'],
    });
  }
  const absDir = isAbsolute(dir) ? dir : resolve(dir);
  try {
    await mkdir(ioPath(absDir), { recursive: true });
    await access(ioPath(absDir));
  } catch (err) {
    throw new SerialError('E_BAD_DIR', 'cannot use save directory ' + absDir + ': ' + (err && err.message ? err.message : String(err)), {
      hint: '选一个存在且可写的目录。',
      fix: ['换一个目录', '检查权限'],
    });
  }
  // The timestamp suffix makes a "reserved" port component (COM1/CON) a valid
  // full filename, so keep the readable port name in the recording.
  const base = sanitizeFileComponent(port, 48, { allowReserved: true }) + '-' + localStamp(now);
  for (let i = 0; i < 100; i += 1) {
    const path = join(absDir, base + (i === 0 ? '' : '-' + String(i)) + '.slog');
    if (existsSync(ioPath(path))) continue;
    const writer = await SlogWriter.create(path, { port, baud, createdAt: now.getTime() });
    return { path, dir: absDir, createdAt: writer.meta.createdAt, writer };
  }
  throw new SerialError('E_FILE_COLLISION', 'cannot find a free recording filename in ' + absDir, {
    hint: '同一秒内重复打开同一个端口太多了，换一个目录或稍后再试。',
    fix: ['换一个目录', '稍后重试'],
  });
}
