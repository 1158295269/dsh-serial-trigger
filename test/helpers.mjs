import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SerialService } from '../src/service.mjs';

export const b = (s) => Buffer.from(s, 'utf8');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function tmpRoot(prefix = 'sst-v1-') {
  return await mkdtemp(join(tmpdir(), prefix));
}

export async function cleanup(dir) {
  await rm(dir, { recursive: true, force: true }).catch(() => {});
}

/** A serial backend whose device is driven by the test, never by a real driver. */
export class FakeBackend {
  constructor({ ports = [{ path: 'MOCK:1', friendlyName: 'Mock port' }], openError = null, writeHangs = false } = {}) {
    this.ports = ports;
    this.openError = openError;
    this.opts = null;
    this.writes = [];
    this.isOpen = false;
    this.writeHangs = writeHangs;
  }
  async list() { return this.ports; }
  async open(opts) {
    this.opts = opts;
    if (this.openError) throw this.openError;
    this.isOpen = true;
    return {
      info: { path: opts.path },
      write: (bytes) => {
        this.writes.push(Buffer.from(bytes));
        if (this.writeHangs) return new Promise(() => {});
        return Promise.resolve();
      },
      close: async () => { this.isOpen = false; },
    };
  }
  feed(data) {
    if (!this.opts || !this.opts.onData) throw new Error('backend not open');
    this.opts.onData(Buffer.from(data));
  }
}

export async function makeService({ backend, dir, waveDir, serviceOptions } = {}) {
  const root = dir || await tmpRoot();
  const service = new SerialService({ backend: backend || new FakeBackend(), waveDir: waveDir || join(root, 'waves'), ...(serviceOptions || {}) });
  return { service, root };
}

export async function openService(service, root, { path = 'MOCK:1', baudRate = 115200, dir = root } = {}) {
  const port = await service.open({ path, baudRate, dir });
  return port;
}
