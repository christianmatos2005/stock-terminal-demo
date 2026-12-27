import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Cache with per-entry expiry. Simultaneous requests for one key share a single
 * load. With `dir`, entries marked `disk` also survive a restart, which matters
 * when the API allows only five calls a minute.
 */
export function createCache({ dir = null, maxEntries = 500, now = Date.now } = {}) {
  const memory = new Map();
  const loading = new Map();
  const file = (key) => path.join(dir, `${createHash('sha256').update(key).digest('hex')}.json`);

  async function fromDisk(key) {
    try {
      return JSON.parse(await readFile(file(key), 'utf8'));
    } catch {
      return null; // missing or damaged: just load it again
    }
  }

  async function toDisk(key, entry) {
    try {
      await mkdir(dir, { recursive: true });
      const temp = `${file(key)}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(entry));
      await rename(temp, file(key));
    } catch (error) {
      console.warn(`Could not write cache: ${error.message}`);
    }
  }

  function remember(key, entry) {
    memory.delete(key);
    memory.set(key, entry);
    if (memory.size > maxEntries) memory.delete(memory.keys().next().value);
  }

  /** `ttl` is in ms, or a function of the loaded value. */
  return function cached(key, { ttl, disk = false }, load) {
    const hit = memory.get(key);
    if (hit && hit.expires > now()) return Promise.resolve(hit.value);
    if (loading.has(key)) return loading.get(key);

    const work = (async () => {
      const useDisk = disk && dir;
      if (useDisk) {
        const saved = await fromDisk(key);
        if (saved?.expires > now()) {
          remember(key, saved);
          return saved.value;
        }
      }
      const value = await load();
      const entry = { value, expires: now() + (typeof ttl === 'function' ? ttl(value) : ttl) };
      remember(key, entry);
      if (useDisk) await toDisk(key, entry);
      return value;
    })().finally(() => loading.delete(key));

    loading.set(key, work);
    return work;
  };
}
