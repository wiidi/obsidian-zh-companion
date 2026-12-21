import { CacheEntry, SerializedCache } from "./types";

/**
 * Deterministic 64-bit-ish hex hash (two 32-bit FNV-1a passes) to avoid
 * async crypto overhead and keep cache keys compact.
 */
export function hashKey(namespace: string, text: string): string {
  const input = `${namespace}\u0000${text}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${input.length.toString(36)}`;
}

export class TranslationCache {
  private entries = new Map<string, CacheEntry>();
  private maxEntries: number;
  private dirty = false;

  constructor(maxEntries = 3000) {
    this.maxEntries = Math.max(100, maxEntries);
  }

  setMaxEntries(maxEntries: number): void {
    this.maxEntries = Math.max(100, maxEntries);
    this.prune();
  }

  hydrate(raw?: SerializedCache): void {
    this.entries.clear();
    if (!raw || typeof raw !== "object") {
      return;
    }
    const items = Object.entries(raw)
      .filter(([, val]) => val && typeof val.text === "string" && typeof val.ts === "number")
      .sort((a, b) => a[1].ts - b[1].ts);
    for (const [k, v] of items) {
      this.entries.set(k, v);
    }
    this.prune();
    this.dirty = false;
  }

  get(namespace: string, sourceText: string): string | undefined {
    const key = hashKey(namespace, sourceText);
    const hit = this.entries.get(key);
    if (!hit) {
      return undefined;
    }
    // Refresh recency for LRU ordering
    hit.ts = Date.now();
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.text;
  }

  set(namespace: string, sourceText: string, translatedText: string): void {
    const key = hashKey(namespace, sourceText);
    this.entries.delete(key);
    this.entries.set(key, { text: translatedText, ts: Date.now() });
    this.dirty = true;
    this.prune();
  }

  clear(): void {
    this.entries.clear();
    this.dirty = true;
  }

  size(): number {
    return this.entries.size;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  markClean(): void {
    this.dirty = false;
  }

  serialize(): SerializedCache {
    const out: SerializedCache = {};
    for (const [k, v] of this.entries.entries()) {
      out[k] = v;
    }
    return out;
  }

  private prune(): void {
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.entries.delete(oldestKey);
      this.dirty = true;
    }
  }
}
