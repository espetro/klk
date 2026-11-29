# Design references — Luma, Apple Invites

Distilled from: help.luma.com/p/event-themes-and-customization,
tickettailor.com/blog/luma-reviews-summary-pros-cons, luma.com (live event
pages), ixd.prattsi.org Luma design critique, pont.is/p/apple-invites,
pont.is/p/translating-luma, pont.is/p/how-luma-works, migrant620/luma-clone.

## What makes Luma feel like Luma

1. **The event page is a poster, not a form.** Animated/visual theme
   (40+ themes: ambient gradients, riso texture, confetti, ASCII weather,
   Game-of-Life) + big cover art + host avatar + going-count faces. The
   theme IS the product emotion — people share Luma links because they
   look good in a chat preview. Themes are per-event personalization:
   fonts + palette + animated background + cover frame.
2. **RSVP is one tap and the page is built around it.** The CTA is huge,
   sticky, always visible. Everything else (map, description, host) is
   supporting cast.
3. **Creation is constraint-driven.** Minimal required input (name +
   time), check button disabled until valid, everything else optional
   and progressive. Critique gap: Luma never marks what's mandatory —
   we already beat this with per-field valibot errors.
4. **Confirmation is a moment.** "Event created" green-check screen with
   two forward actions: invite guests / view page. Our current flow
   silently navigates back — this is a cheap, high-emotion win.
5. **Host manage surface**: labeled settings each with a one-line
   description; guest communication (blasts) and invites are the
   post-creation loop.
6. **Discovery is segmented**: "your events" vs nearby vs for-you are
   visually distinct sections; critique suggests filter nav. Hosts
   complain about discovery noise — relevance ranking matters (matches
   our recommendation research: contacts-first, anti-viral).
7. **Reviews praise**: beauty, ease, no-account guest RSVP, calendar
   subscriptions, check-in. Complaints: discovery irrelevance, limited
   customization for free tier, blast-email-centric guest comms,
   payment lock-in.

## Apple Invites lessons

- Cover image first, everything else beneath the fold — visual-first.
- Shared album / music integration: the event page is a living artifact
  AFTER the event too (photos). Long-tail engagement we don't have.
- RSVP without an Apple account via web link — same no-auth bar we hit.

## Translation/growth note

Luma's 40-language AI translation drove 4x non-English event growth.
Not v1, but the regional-relay fabric is the same bet: communities form
along language/geography lines. Keep strings extractable.

## What this means for Pinya (prioritized)

P0 (shareable-core polish):
- **Event confirmation screen** after posting: success moment + invite
  CTA front and center.
- **Event page hierarchy**: RSVP buttons sticky/prominent, cover image
  support first-class (the field exists — needs image-first layout),
  attendee faces row.
- **Per-event visual identity** (cheap version): theme color derived
  from cover image or picked from a small curated palette affecting the
  page accent — not 40 animated themes, but the same emotional hook.
  Circle color already exists (circleColor) — extend to events.

P1 (public circles phase):
- Discovery sections: yours / nearby / circle-influenced — visually
  distinct, anti-viral ranking per docs/research/recommendation.md.
- Host manage surface per circle/event: labeled rows with descriptions.

P2 (business tier):
- Full theme engine (animated backgrounds, custom fonts) is exactly the
  kind of personalization businesses pay for — and per the accounts
  model, web-standards-first custom pages (SSG zip upload) supersede it.

## Anti-goals

- No blast-email-style guest spam surface — guest comms ride the same
  nostr feed, scoped.
- No payment lock-in mechanics in v1.
- Don't clone the theme-picker UI wholesale; the emotional hook is the
  per-event identity, not the picker.
