/**
 * Offline write queue — signed events waiting for the relay to come back.
 * Lives in the same device-local kv namespace as the read cache: events
 * are signed at write time (created_at frozen), so a flush replays the
 * exact bytes the user authored. Replaceable kinds dedupe at the relay
 * by (pubkey, kind, d), so a stale queued revision loses cleanly to any
 * newer one that made it through.
 */
import type { NostrEvent } from "@klk/proto";
import { cacheRead, cacheWrite } from "./cache.ts";

export function outboxList(): NostrEvent[] {
  return cacheRead<NostrEvent[]>("outbox") ?? [];
}

export function outboxAdd(ev: NostrEvent): void {
  cacheWrite("outbox", [...outboxList(), ev]);
}

export function outboxRemove(ids: ReadonlySet<string>): void {
  cacheWrite(
    "outbox",
    outboxList().filter((e) => !ids.has(e.id)),
  );
}

/** Count of writes waiting for the relay — UI badge + agent introspection. */
export function outboxCount(): number {
  return outboxList().length;
}
