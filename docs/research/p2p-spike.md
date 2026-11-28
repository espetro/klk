# P2P / local-first spike — what carries events when the relay is unreachable

Status: spike conclusion, 2026-11-28. Feeds phase-2 implementation items.

## The actual requirement

"Local-first" in the v1 spec means two distinct things, and they split cleanly:

1. **Offline reads** — the app shows circles, events, RSVPs when the relay
   is down or the device is offline. This is a *cache* problem, not a P2P
   problem.
2. **Offline writes + sync** — RSVP'ing or drafting while offline, and
   having it converge later. This is an *outbox + merge* problem. True
   device-to-device P2P is only needed when "later" never comes because
   the relay is gone for good — a much rarer case.

Conclusion up front: implement cache+outbox now (days, not weeks);
defer mesh P2P until the relay-federation design settles, because nostr
already IS the replication layer — multi-relay is the realistic
"relay is down" answer, not device mesh.

## Why nostr's data model is already merge-friendly

Everything in klk is addressable-replaceable (kind 319xx/34xxx): circle
defs, events, RSVPs, scopes. Replaceable events are last-write-wins by
`(pubkey, kind, d)` with `created_at` ordering. That is exactly a CRDT
map entry — merge of two divergent replicas is trivial and deterministic,
no vector clocks needed. The hard problems in P2P sync (conflict
resolution, causality) are already solved by the protocol's data model.
What remains is pure transport: how events move when the home relay is
unreachable.

## Options considered

### A. Cache-and-forward outbox (RECOMMENDED, implement now)

- Persist every event the client sees or publishes into IndexedDB
  (web) / SQLite (native) — we already have the kv-storage seam in
  `packages/core/src/storage*.ts`; events need a bigger store but the
  same platform split.
- Reads: query local cache first, merge with relay results when online;
  UI renders from the merged view. Cache hit = instant load even online.
- Writes offline: stage signed events in an outbox table; flush in order
  when the relay reconnects. Addressable replaceability makes outbox
  flush-order mostly harmless — a stale overwrite loses to a newer one
  by `created_at`, not arrival order.
- Cost: days. No new protocol surface. Zero trust implications: events
  are signed; the relay validates them whenever they arrive.
- Limit: two devices offline simultaneously can't see each other's
  writes. That is the mesh problem — see C.

### B. Multi-relay redundancy (RECOMMENDED, spec-aligned)

The v1 spec already says users connect to one or more servers, regional
by default. If the client mirrors writes to 2+ relays and reads from
the union, "the server is down" stops existing for most users most of
the time — no P2P needed at all. Sealed-circle content is ciphertext,
so backup relays learn nothing beyond what the home relay does; hosted
circles replicate plaintext only to relays the circle owner configures.
This is the mastodon/realm model the user already asked for, and it
subsumes most of the availability case.

### C. Device mesh P2P (DEFER)

True offline device-to-device sync. Options ranked by fit:

1. **WebRTC data channels with nostr-as-signaling**: when both peers
   were online recently, they exchange SDP through the relay itself
   (ephemeral kind-2xxxx events); the data channel then syncs directly
   even if the relay later dies. Works across NAT with public STUN.
   ~80% of the value, and the only option that works on web without new
   infrastructure.
2. **LAN gossip (mDNS/Bonjour)**: native only, no web story at all —
   browsers can't mDNS. Useful at physical gatherings (the actual
   pinya use case!) but can't be the primary mechanism on a PWA.
3. **libp2p full mesh**: heavyweight, another universe of deps (and
   bundle size), unjustifiable against <1GB VPS + PWA constraints.

Key security insight that makes mesh *safe* here: sealed events are
end-to-end ciphertext, so gossiping them through untrusted peers leaks
nothing (metadata aside — same as relays today). Hosted events should
NOT mesh-replicate by default: plaintext through untrusted peers breaks
the circle's confidentiality posture. Mesh would be a sealed-circles
feature with explicit opt-in.

### D. CRDT library (automerge/yjs) on top of nostr — REJECTED

Would re-solve merge semantics the protocol already defines, add a
second document model to keep consistent, and buy nothing: the unit of
collaboration here is small discrete events, not shared documents.

## Recommended path (feeds the ledger)

1. **Now**: cache+outbox in `packages/core` — IndexedDB/SQLite-backed
   event store, cache-first reads, outbox flush on reconnect. Items in
   phase 2 of the ledger.
2. **Then**: multi-relay mirroring client-side (write fan-out, read
   union) — folds into the regional-relays implementation.
3. **Later, only if gatherings demand it**: WebRTC data-channel sync for
   sealed circles, relay-as-signaling. Write a proper spec when we get
   there; do not build it on this spike alone.

## Open questions parked for implementation time

- Cache eviction policy (per-circle LRU vs everything-forever — events
  are small; start with everything-forever + manual clear).
- Outbox UX: does the user see "pending" states on their own writes?
  (Yes — a subtle dot, no blocking UI. Decide in the implementation PR.)
- Whether replaceable-event delete semantics (kind-5 deletion requests)
  need outbox ordering guarantees (they do — flush FIFO per author).
