# MCP/API surface — free vs paid, and the moat rule

Frame: what other social platforms expose (LinkedIn/Instagram/X APIs)
vs what an agent-first event network should expose. The hard rule from
AGENTS.md stands above every tier: NO bulk-read/export endpoints — the
social graph and event data are the moat; access stays scoped even for
paying users.

## What incumbents expose (and why it's the wrong shape)

- X API: read/write posts, but priced by volume; bulk firehose is the
  real product, sold to data brokers. We reject the firehose entirely.
- LinkedIn: profile-gated, partner-program read; write surface tiny.
- Instagram Graph API: business-only, insights-limited.
Pattern: read access is the monetization, write access is an
afterthought. For an agent-first network this inverts: WRITE
capability (act on my behalf) is the valuable surface, read stays
scoped to what the actor could already see.

## The shape that fits nostr reality

Everything the protocol serves is already relay-readable — the moat is
not protocol data, it's the AGGREGATED graph (who attends with whom,
cross-circle reach, behavioral exhaust). So the API surface monetizes
convenience + aggregation, never raw access.

### Free tier (any identity)

MCP server at the relay, scoped by NIP-98 auth to the caller's own
identity:
- act: post/edit own events, RSVP, join circles by invite, manage own
  profile/contacts, grant+revoke agent scopes
- read: own circles' events/members/RSVPs as the app itself sees them
  (same data the client syncs — nothing more)
- this is exactly today's agent scope surface, productized as MCP

### Personal pro (TBD pricing)

- broader automation: recurring event templates, cross-circle posting
  drafts, companion-driven actions with approval
- insights on OWN events: RSVP conversion, attendance patterns —
  aggregate stats of data the host already owns

### Business

- everything in pro, plus: multi-member org circles, verified-org
  attestation on their own relay/node, custom-page hosting (zip-upload
  SSG), connector webhooks (OUTBOUND only — events pushed to their
  systems, never pulled in bulk from ours)
- analytics: cross-event aggregates for THEIR events only

## Hard lines (never crossed at any price)

- no bulk export of the social graph, member lists across circles, or
  event attendance across the network
- no firehose, no "export all circles" endpoint, no follower-graph dump
- insights are always scoped to data the requester already legitimately
  sees (their own events/circles); aggregation never crosses ownership
- agent scopes stay capability-narrow; "full account access" tokens do
  not exist

## Implementation notes

- the relay already authenticates NIP-98 for /api/ai/*; the MCP server
  rides the same auth + the existing agent-scope verification
- a free tier MCP is mostly packaging: the scope machinery exists since
  v0, what remains is the MCP tool definitions + docs
