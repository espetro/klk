// Device-local domain cache (local-first pass 1): parsed domain objects
// snapshotted into the shared sync kv storage — same device-local trust
// posture as the identity wrap key and sealed circle keys already living
// there. Cache-first reads mean circles/events render instantly on boot
// and stay readable when the relay is unreachable. The write-side outbox
// is the next slice; replaceable events make flush ordering trivial then.
import { storage } from "./storage.ts";

const PREFIX = "klk.cache.";
// whole-store snapshots serialize small for a personal social app; the
// write-through debounce in realm.ts keeps churn negligible.
// Note: sealed-circle plaintext lands here post-decryption — same exposure
// class as the keys themselves on this device, documented in the spike.

export function cacheWrite<T>(key: string, value: T): void {
  try {
    storage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // quota or serialization failure — cache is best-effort by design
  }
}

export function cacheRead<T>(key: string): T | undefined {
  try {
    const raw = storage.getItem(PREFIX + key);
    if (raw === null) return undefined;
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export function cacheClear(): void {
  // kv storage has no key enumeration — clear keys we own explicitly
  for (const k of ["circles", "events", "rsvps", "suggestions", "profiles", "contacts"]) {
    storage.removeItem(PREFIX + k);
  }
}
