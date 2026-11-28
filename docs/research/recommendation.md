# Recommendation/visibility for public circles — what is computable where

Status: evaluation, 2026-11-28. Feeds phase 3.

## Constraint review

The moat rule (AGENTS.md, hard): no bulk-read/export endpoints anywhere.
A recommendation algorithm is by nature a bulk-read computation — so the
first design question is not _what_ the algorithm is, but _where it may
legally run_.

## Where ranking can live

1. **Relay-side, per-request scoring**: the relay already serves filtered
   event queries. Ranking within a single user's request window (e.g.
   "events in circles I can see, next 30 days") is scoped to what that
   user may already read — no moat violation. The relay can compute
   signals it already stores: RSVP counts, recency, circle size. What it
   must NOT do: global popularity tables across unrelated users, or
   cross-circle behavioral tracking.
2. **Client-side re-ranking**: the client receives the same scoped events
   and re-ranks with signals only the user has: own attendance history,
   contacts' RSVPs (visible to them as a circle member), distance from
   their city. Zero server trust, zero moat cost, genuinely personal.
3. **NOT viable**: a global engagement-trained model. There is no ethical
   or architectural way to build it on this stack, and nothing in the
   product needs it.

## The actual algorithm (proposal)

Rank = w1·(going count in-circle) + w2·(contacts attending) + w3·recency

- w4·(distance if geo present), all computed client-side over the events
  the user can already see. "Earned visibility" in the spec means exactly
  this: events surface because people the viewer knows are gathering
  around them, not because of engagement farming. No like buttons, no
  view counts, no global leaderboard.

Relay contribution: nothing beyond correct filtering — keep it that way
for v1. If client-side ranking over large public circles gets
expensive, the relay may pre-sort within the requesting user's visible
window only.

## Cold-start honesty

Empty public circles will surface nothing; that is correct for this
product. Discovery grows through contacts and invites, not algorithmic
amplification. This is a deliberate anti-viral stance consistent with
"private, additive" positioning — flagging it so it's a decision, not
an accident.
