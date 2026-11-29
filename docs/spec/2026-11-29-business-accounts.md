# Business accounts — spec addendum draft

Status: draft for review, post-v1 scope. Builds on the accounts model in
`2026-11-27-v1-productization.md` (addendum 2026-11-29).

## What a business account is

A business account is a nostr identity (same keypair model) flagged in
its profile metadata (`kind 0` content: `"account_type": "business"`)
plus a relay-side subscription record. No separate auth system — the
flag changes what surfaces unlock, not how identity works.

Tiers:
- **Business free**: public circle(s), event analytics basics, custom
  page on a `pinya.club` subdomain.
- **Business paid** (TBD pricing): full analytics, own-node attestation,
  custom domain, broader MCP/API surface, insights.

## Analytics surface

Comparable to X/LinkedIn/Instagram business accounts, computed
relay-side over data the business legitimately owns (its circles and
events — the moat rule is untouched):

- **Reach**: RSVP counts per event over time, member count growth,
  invite-link joins per week.
- **Engagement**: RSVP rate per event (yes/invited), repeat attendance
  (members who RSVP to 2+ events per month — computed as a ratio, never
  exported per-person), suggestion activity.
- **Discovery**: how many joins came via the public directory vs invite
  links (join source is derivable: claims with empty invite = public).
- **Export**: none beyond per-circle ICS (already exists). No member
  lists, no per-person timelines — the moat.

Implementation: relay `/api/analytics/<coord>` endpoints, NIP-98-authed,
owner-or-delegated-scope only, returning aggregates not events.

## Own-node attestation

A business running its own relay must prove it speaks our protocol so
the app can treat it as a first-class server:

- Relay serves `/.well-known/klk-relay` JSON: `{version, kinds[],
  policy: {publicCircles: bool}, operator: <pubkey>}`.
- The app verifies by probe: connect, auth, exercise a scoped read/write
  round-trip in a throwaway test circle owned by the business key.
- Attestation is per-deployment and re-checked on a timer; a failed
  re-check downgrades the server to read-only in the client UI with a
  visible warning. This replaces anything like a central registry —
  verification is behavioral, not trusting.

Custom fields needed beyond stock nostr: the well-known document and
the directory endpoint. Everything else is already vanilla NIPs +
kinds we own.

## Bring-your-own app

Businesses can ship their own branded app:

- **Template path**: we publish an app template repo (thin shell over
  `@klk/core` + `@klk/ui`) they can fork, restyle, and ship. Limited to
  free features — the agentic setup (companion, managed assistant) is
  our differentiator and stays in the main app. The template reads the
  same relays; no data lock-in either direction.
- **API-surface path**: the MCP/API surface (see
  `docs/research/mcp-api-surface.md`) is the integration contract.
  Free: scoped act-tools (post event, manage RSVPs) at low rate caps.
  Paid: broader automation + insights aggregates.

## Custom pages in-app

Web-standards-first personalization, the anti-thesis of locked-in theme
pickers:

- User vibe-codes or hand-builds a static site (Astro/Hugo/plain HTML —
  anything that builds to static files), zips it, uploads in-app.
- We host it: `pages.pinya.club/<slug>` free, custom domain on paid.
  Managed SSG (we run the build for Astro/Hugo templates) is the paid
  convenience path — explore exact build sandboxing then (ebuilds are
  untrusted code: isolated runner, no secrets, strict timeouts).
- Constraints: static output only, size cap (~25MB), no server logic,
  no iframe embedding of the app itself. CSP-locked. The nostr data
  integration happens client-side via the public read surface —
  pages can embed their public event list by fetching the directory
  endpoint, no special privileges.
- Connector partnerships (Lovable-class) are a later business
  development item, not an architecture dependency.

## Personal accounts and personalization

Same principle at smaller scale: personal accounts get profile
customization (accent, banner, typography choices within the design
system) free; Pro adds a custom page slot and deeper personalization.
The line we never cross: personalization is never capped below what
plain web standards allow — monetization is on surface, insights, and
convenience, not on locking creativity.

## Open questions

1. Billing rail — Stripe vs app-store IAP vs crypto. Defer until the
   first paying customer exists.
2. Does a business circle have extra kinds (ticketing, coupons)? Defer —
   public circles + suggestions cover v1 interactions.
3. Multi-user business management (roles) — nostr-native answer is
   delegated agent scopes, which already exist. Needs UX, not protocol.
