/**
 * Offline write queue — signed events waiting for the relay to come back.
 * Lives in the same device-local kv namespace as the read cache: events
 * are signed at write time (created_at frozen), so a flush replays the
 * exact bytes the user authored. Replaceable kinds dedupe at the relay
 * by (pubkey, kind, d), so a stale queued revision loses cleanly to any
 * newer one that made it through.
 */
import { atom } from "nanostores";
import type { NostrEvent } from "@klk/proto";
import { cacheRead, cacheWrite } from "./cache.ts";

/** Reactive pending-write count — drives the shell sync badge. */
export const $outboxCount = atom<number>(outboxList0().length);

function outboxList0(): NostrEvent[] {
  return cacheRead<NostrEvent[]>("outbox") ?? [];
}

export function outboxList(): NostrEvent[] {
  return cacheRead<NostrEvent[]>("outbox") ?? [];
}

export function outboxAdd(ev: NostrEvent): void {
  cacheWrite("outbox", [...outboxList(), ev]);
  $outboxCount.set(outboxList().length);
}

export function outboxRemove(ids: ReadonlySet<string>): void {
  cacheWrite(
    "outbox",
    outboxList().filter((e) => !ids.has(e.id)),
  );
  $outboxCount.set(outboxList().length);
}

/** Count of writes waiting for the relay — UI badge + agent introspection. */
export function outboxCount(): number {
  return outboxList().length;
}
