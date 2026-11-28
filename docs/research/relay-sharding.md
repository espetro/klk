# Regional relay sharding — design notes

Status: evaluation, 2026-11-28. Feeds phase 2/3 multi-relay work.

## The model (per the v1 spec)

Users connect to one or more nostr servers, defaulting to their region's
— like picking a mastodon instance or a WoW realm. Servers shard
regionally for load; further splits possible by metadata keys.

## What "regional" means for a nostr app

Nostr identity is portable (keys, not accounts) — there is no lock-in,
so "region" is a _default and a latency choice_, never a boundary. The
design consequences:

1. **Circle pins its home relay**: the circle def event already lives at
   a coordinate; extend circle metadata with the relay set the circle
   replicates to. Members read/write those relays. A circle is
   "hosted on" its relay set the way a matrix room is hosted on its
   homeserver — with mirrors.
2. **Regional default is just onboarding UX**: first-run picks the
   nearest relay by latency/bandwidth measurement (or geo-IP on the
   landing page), exactly like a game realm list. Users can add mirrors
   or migrate — a migration is: republish circle defs + member claims to
   the new relay, update the circle's relay list.
3. **Sharding key**: region first (latency dominates). Within a region,
   further split by circle-count or activity if a single relay outgrows
   the <1GB VPS envelope — but BoltDB+khatru on 1GB handles tens of
   thousands of small-community circles; don't build second-level
   sharding until numbers demand it. When they do: consistent-hash on
   circle coord is the obvious split because every query in the app is
   circle-scoped already (no cross-circle queries exist by design — the
   moat rule again).

## What this means for implementation order

1. Client multi-relay: connect to N relays, write fan-out, read union
   merge (replaceable-event merge is free — see the P2P spike).
2. Circle metadata gains a relay list; invite links encode it so joiners
   connect to the right place without configuration.
3. Regional default picker at onboarding.
4. Ops: the deploy docs already cover single-relay; replication between
   relays is client-side for v1 — server-to-server sync is a later,
   optional optimization (nostr has no server federation protocol;
   several relays already implement ad-hoc sync, and reusing one of
   those beats inventing ours).

## Explicitly out of scope for v1

Server-to-server federation protocol, cross-region aggregation feeds,
relay-discovery directories beyond a hardcoded bootstrap list.
