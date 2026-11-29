# v1 progress ledger

The handoff mechanism across hourly passes. Rules for the pass session:

- Pick the NEXT unchecked item that fits in one pass. Small merged
  increments beat big unmerged ones.
- Research items produce docs in `docs/research/`; implementation items
  produce working code. Both get checked off here in the PR that ships
  them.
- Add newly discovered work at the bottom of the right phase.
- Spec of record for decisions: `docs/spec/2026-11-27-v1-productization.md`.

## Phase 1 — visual polish + forms foundation

- [ ] Tamagui theme polish: typography scale, spacing rhythm, dark-ready
      palette tokens
- [x] EventForm migrated to formisch + valibot (the canonical form —
      everything else copies it)
- [x] Remaining forms migrated (circle create, profile, suggestion,
      AI settings)
- [x] URL-state for UI state: active tab, toggles, filters, expanded
      sections — agents must be able to drive the app by URL alone
- [ ] Fix known visual residuals: Tamagui font-size warnings (RN dev
      banner covering tab bar = the `+ New` dead-tap cause on iOS sim)

## Phase 2 — shareable-core

- [x] P2P/local-first spike → `docs/research/p2p-spike.md`
- [x] Local-first cache hardening per spike outcome (outbox, offline
      reads, reconnect sync)
- [-] tanstack-query over relay reads — DESCOPED: the realm is push-based
      (live websocket subscriptions hydrating nanostores), not
      request/response. tanstack-query fits polling/REST; forcing it here
      would rearchitect the sync layer for zero behavioral gain. Where
      request/response does exist (profile fetch, discovery, ICS, AI
      calls) the surface is small and already promise-based. Revisit only
      if a genuinely pull-based surface appears.
- [x] No-auth join flow polish: guest joins event via link, zero friction
- [x] Multi-relay config — slice 1 DONE (invite links encode the circle's
  relay, join adopts it into a device override, reload-guarded); still
  DONE: simultaneous multi-relay — pool infrastructure, homeRelay
  tracking, read/write routing to circle home servers, cross-relay e2e
  (guest on server B joins circle on server A, posts route correctly).
  Profile relay settings row DONE
- [x] Relay sharding research → `docs/research/relay-sharding.md`

## Phase 3 — public circles + discovery

- [x] Recommendation research → `docs/research/recommendation.md`
- [x] Public circles: anyone-can-post events (passes 13-14)
- [x] Visibility/recommendation surface (anti-viral activity ranking, pass 24)
- [x] Friends management (contacts UI + profile resolution, pass 17)

## Phase 4 — agent companion

- [x] ACP vs in-app harness evaluation → `docs/research/agent-companion.md`
- [x] In-app harness — companion bar: plan/ask/act + voice (passes 16-23)
- [x] Member-facing agent activity view — per-circle section listing
  what agents did (posted/RSVPed/suggested) attributed to their
  delegator, URL-flag driven (?agentlog=1)

## Phase 5 — OTP email auth (only if crypto identity insufficient)

- [ ] OTP architecture spike
- [ ] Loopback dev endpoint for agent automation

## Wave-E residuals from v0 (fold into phases as convenient)

- [ ] Native locate button inert (no navigator.geolocation)
- [ ] Map pin-picking on native (search-and-pin only today)
- [ ] React Compiler verification on native babel path
- [ ] Real-device passkey check (never testable on sims)
- [x] Revoked agents keep open subscriptions — relay re-validates read
      access at delivery (pass: PR #54, broadcast-time policy check)
- [x] EventForm controlled-inputs refactor — drafts apply field-by-field
      via formisch setInput, no remount, user edits survive (PR #55)

## New scope 2026-11-29 (user-directed)

- [x] Design references distilled → `docs/research/luma-design-references.md`
- [x] E2E videos recorded (golden/guest-join/offline-writes, playwright
      recordVideo, concatenated per flow)
- [x] P0 event confirmation moment (success screen + invite CTA) —
      merged, E2E green (note: swept into the research-docs commit,
      sloppy hygiene, not a pattern to repeat)
- [x] P0 event page hierarchy — RSVP card prominent above the fold,
  image-first cover, attendee facepile (sticky positioning deferred:
  fragile cross-platform, prominent placement achieves the CTA goal)
- [x] P0 per-event visual identity — curated 6-accent picker in
  EventForm, color tag on the event, accents the detail page
  (date + RSVP card) and wins over circle color on cards
- [x] Anonymous radius-bound discovery surface + per-event anonymous-attendance flag
      (radius filter 25/50/200km distance-sorted on discovery, pass 15;
      guests-open flag + permalink fallback, pass 21)
- [x] Agent Companion adversarial research →
      `docs/research/agent-companion-integration.md` (hybrid router:
      on-device drafting, relay frontier reasoning, proactive surface first)
- [x] MCP/API surface spec → `docs/research/mcp-api-surface.md`
      (act-not-read monetization, insights scoped to ownership, hard
      no-bulk lines enumerated)
- [x] Business accounts exploration — spec at
      `docs/spec/2026-11-29-business-accounts.md` (tiers, analytics-with-moat,
      own-node attestation, zip-upload pages); implementation post-v1

## Log

- 2026-11-29 — pass 31: hosting nudge in the For-you strip — events you
  created with thin RSVPs surface with an "invite?" prompt linking to
  the share surface. Anti-viral rules govern discovery, not the host
  remembering to actually invite their people.

- 2026-11-29 — pass 30: companion invite management — "invite people to
  the crew" produces the circle invite link, copyable in place. The
  router now carries circle context; invite intent joins draft/answer/
  rsvp. ai tests 15/15.

- 2026-11-29 — pass 29: guests-open events share the event deep link
  (zero-friction RSVP path) beside the circle invite. Testing note: the
  e2e harness static server must serve a CURRENT dist — a stale build
  produces failures that look like app regressions; rebuild before
  trusting a red.

- 2026-11-29 — pass 28: multi-relay slice B — routing live. Member claims,
  posts, outbox flushes and circle watches all route to the circle home
  server through the pool (lazy secondary connections). The PWA join
  adoption flow stays (primary follows your regional server); the pool
  covers foreign circles. Cross-relay e2e proves the loop: guest whose
  primary is server B joins a circle on server A — claim, event and
  watch all land on A. Core e2e 10/10.

- 2026-11-29 — pass 27: multi-relay slice A. Connection-pool infrastructure
  (lazy secondary connections keyed by url, shared in-flight promises,
  closed on disconnect), Circle.homeRelay persisted through the cache,
  invites record the circle home server on join. Zero behavior change —
  routing lands in slice B. Core e2e 9/9.

- 2026-11-29 — pass 26: AI drafts no longer wipe form edits (second escalated
  PR #25 review finding). Drafts apply field-by-field via formisch
  setInput instead of remounting the form — anything the user typed in
  fields the draft does not touch survives. Both escalated findings now
  closed. Golden AI path green end-to-end.

- 2026-11-29 — pass 25: relay re-validates read access at delivery time, not
  just subscription setup (khatru PreventBroadcast hook) — a revoked
  agent stops receiving events on its already-open subscription
  immediately. This closes the security finding escalated from the PR #25
  review. CanRead policy helper unifies member/public/read-scope logic.
  Gotcha: replaceable-event ties on same-second created_at keep the
  stale version — revocations must be strictly newer. Core e2e 10/10.

- 2026-11-29 — ledger sync: public circles, friends, in-app harness all
  shipped in passes 13-24; checkmarks caught up. Remaining open items
  need no user decision: simultaneous multi-relay (big), theme polish
  (diffuse), native Wave-E residuals. Blocked on user: backend deploy,
  billing rail for paid tiers.

- 2026-11-29 — pass 24: anti-viral discovery ranking — public circles sort
  by soonest real activity and nothing else. No popularity loops, no
  engagement bait, per the recommendation research.

- 2026-11-29 — pass 23: companion acts now — the RSVP intent closes the
  triangle (plan/ask/act). "I'm in for the dinner" parses to a
  positional match against the upcoming-events context, renders a
  confirm card, writes on confirm — never silently. Parser unit tests
  14/14; regression green.

- 2026-11-29 — pass 22: voice input on the companion bar via the Web Speech
  API where the platform ships it; the button hides where unsupported
  rather than promising what is not there. Regression green.

- 2026-11-29 — pass 21: companion understands questions now, not just plans.
  One router prompt classifies the turn: plan → structured draft
  (unchanged flow), ask → answer composed from the upcoming-events
  context the device already holds — never a server-side scan, the
  moat rule applied to our own agent. Unit tests for the parser;
  regression green.

- 2026-11-29 — pass 20: guest attendance. Hosts can mark events guests=open —
  anyone with the link RSVPs without joining the circle, even in
  private circles. Read path is a permalink endpoint (GET
  /api/event/owner/slug/d) that serves exactly the events hosts opened
  or public circles carry — private members-only events stay invisible
  (403 proven). Event page falls back to the permalink for non-member
  viewers; suggestions stay member-only. Core e2e 8/8 including the
  stranger-RSVP + rejection controls; regression green.

- 2026-11-29 — pass 19: MCP/API act surface first slice. POST
  /api/act/publish accepts signed calendar events + RSVPs through the
  same policy pipeline as the websocket path — the event signature IS
  the auth, no credentials to leak. Circle creation/claims/scopes stay
  websocket-only so the narrow surface cannot bootstrap authority.
  Reads never appear here — the moat rule. Plus a machine-readable
  discovery doc at GET /api/act. Gotcha found: khatru AddEvent stores
  but does not broadcast — HTTP-published events must notify listeners
  explicitly. 8/8 core tests green.

- 2026-11-29 — pass 18: business accounts spec draft
  (docs/spec/2026-11-29-business-accounts.md): tiers, analytics surface
  (aggregates only, moat intact), behavioral own-node attestation via
  well-known doc + probe, BYO-app template path, zip-upload custom pages
  with build-sandbox open question, billing/roles deferred with reasons.

- 2026-11-29 — pass 17: conversational companion input. The companion bar on
  discovery home takes natural language, drafts a structured event via
  the managed assistant, and hands off to the form through URL deep-link
  prefill (/event/new?coord&title&starts — the draft is carried in the
  URL itself, so agents can drive it too). Plus: contact names now
  resolve in the address book. Regression green.

- 2026-11-29 — pass 16: proactive For-you strip on discovery home (agent-
  companion research: UX container first, LLM later). Unanswered events
  this week in your circles + nearest public events, as horizontal cards.
  Regression green.

- 2026-11-29 — pass 15: radius-bound discovery. Public events filter to a
  radius around the device (?radius=25/50/200, URL-driven per the
  agent-drivability rule) and sort nearest-first when geo is known.
  Regression green.

- 2026-11-29 — pass 14: public circles slice 2. The moat rule correctly blocks
  unscoped nostr scans, so discovery is a relay directory endpoint
  (/api/discover) exposing only what owners marked public — plus a read
  policy amendment: public circles are world-readable. Discovery UI on
  the home surface lists open circles with join buttons. Core e2e grew
  the stranger-loop test: discover → join without invite → post → RSVP.
  7/7 green; guest-join browser regression green.

- 2026-11-29 — pass 13: public circles slice 1. `visibility` tag on circle
  defs; relay policy opens join/event/RSVP writes for public circles
  (suggestions stay member-only — attendance is open, governance is not);
  circle-create form gets an Invite-only/Public picker, forced private
  for sealed circles. Policy unit tests + core e2e 6/6 green.

- 2026-11-29 — pass 12: agent activity view. Data path was already proven
  by core e2e (delegation ingest, 6/6 green); UI renders only when
  agent actions exist. Guest-join browser regression green.

- 2026-11-29 — pass 11: event page hierarchy (RSVP card above the fold,
  facepile, cover-first) + per-event accent identity end to end.

- 2026-11-29 — pass 10: luma/apple-invites design research + spec
  addendum (accounts model, agentic surface, MCP/API tiers).

- 2026-11-28 — pass 9: profile relay settings — the override is now
  user-visible and reversible (view effective relay + override tag,
  change to another server, clear back to default; reloads to reconnect
  all stores). E2E tools/e2e/relay-settings.mjs green.

- 2026-11-28 — pass 8: multi-relay slice 1 — invite payload carries `r`
  (the circle's relay), join adopts it into localStorage override +
  reloads once (sessionStorage guard), config resolution order is
  override → build env → same-origin. E2E: foreign relay adopted, no
  reload loop, landing renders even when the adopted relay is dead
  (offline boot path); guest-join regression green. Open follow-up:
  profile needs relay settings to clear/change a bad override.

- 2026-11-28 — pass 7: sync badge — shell strip shows offline/pending-sync
  state ($outboxCount reactive store); renamed the hosted-tier pill from
  "Connected" to "Hosted" (read as a connectivity lie when offline).

- 2026-11-28 — pass 6: no-auth join — invite recipients bypass the cohort
  gate (the inviter IS the admission), "Join instantly" creates a
  device-mode identity with zero passkey ceremony, passkey becomes the
  opt-in upgrade. Fixed two real bugs the E2E exposed: join raced the
  relay connection (identity publishes before the socket is up), and
  RSVP/event-form were gated on connectivity despite the outbox. E2E
  harnesses now live in tools/e2e.

- 2026-11-28 — pass 5: outbox — offline writes sign+queue in the same
  device-local kv, apply optimistically through the live ingest path, and
  flush on reconnect. event/new renders offline now (found via E2E: the
  form was gated on connectivity). Proof: post event with relay killed →
  visible instantly → relay restart → outbox empties → event persists.

- 2026-11-28 — pass 4: local-first cache slice 1 — domain stores hydrate
  from device-local kv snapshot (debounced write-through), relay-connect
  failure no longer kills boot (background retry 5/15/45s + discovery),
  offline proof E2E: circle created online, relay killed, cached circles
  render. URL-state + all four research docs merged in #30.

- 2026-11-28 — pass 2: circle-create + profile identity + AI settings
  forms migrated (extracted to src/profile-forms.tsx); diff-only publish
  semantics preserved; golden E2E green.

- 2026-11-28 — pass 1 (this session): EventForm on formisch+valibot,
  per-field errors, cross-field ends>starts check, golden E2E green.

- 2026-11-27 — v1 spec + ledger committed. Automation set to ping the
  working session hourly at :20.
