# Agent Companion integration — adversarial analysis

Question: how deeply can the companion integrate, and along which axis —
on-device foundation models (ACP-style, offloading LLM ops to the
platform) vs the relay-mediated in-app harness we already ship? Target
UX bar: Gemini/Perplexity/Comet/Dia-class — text/voice intent input,
proactive recommendations, setup assistance, calendar awareness.

## The three integration axes

### A. In-app harness (what shipped in v0/PR#25)

LLM calls ride the relay's managed proxy or user BYOK; the companion
acts through scoped nostr delegation (agent scopes, replace-not-merge,
one-click revoke).

Strengths: works today, cross-platform identical, model-agnostic, the
permission model is already the nostr delegation graph — the agent IS a
circle member with scoped rights, auditable like any member.
Adversarial read: every interaction is a network round-trip through
infrastructure we operate (cost center per user, scales linearly);
offline-first story breaks the moment the companion is the product —
a companion that dies when the relay dies contradicts the local-first
pitch; latency makes voice/conversational UX feel broken; privacy
posture of hosted circles leaks interaction content to the relay
operator (us) even though event content is sealed-capable.

### B. On-device foundation models (MLKit / Apple Foundation Models)

The platform provides the LLM; the app provides tools and context.

Strengths: zero marginal inference cost; offline-native — the companion
works in the exact conditions local-first matters; privacy is total
(nothing leaves the device); latency good enough for conversational UX.
Adversarial read: on-device models in 2026 are small — draft-quality for
event text is fine, but proactive recommendation quality (the Dia/Comet
bar) needs reasoning they can't do; capability fragmentation — Android
MLKit and Apple FM differ in features, languages, context windows, so
the companion's personality splits by platform; tool-use interfaces are
young and rigid; no model on device can read the user's social graph
unless we sync it locally (we do — cache-first — this is actually
fine); platform gatekeeping: Apple FM is iOS-only hardware-gated, so the
companion silently vanishes on older devices.

### C. Hybrid router (the honest answer)

Classify the task: drafting/formatting/extracting (fill-the-form,
summarize a thread, RSVP-text parsing) → on-device when available.
Proactive reasoning, multi-step planning, cross-circle synthesis →
relay-mediated frontier model. The router is a capability check, not a
user-facing choice.

Adversarial read of the hybrid itself: two integration surfaces to
maintain, and the classification boundary moves as on-device models
improve — but both costs are bounded and the fallback is always "relay
path", which exists.

## Agent-first UX constraints (regardless of axis)

- URL-driven state: DONE — agents drive the app by URL alone.
- Scoped permissions: DONE — agent scopes with revoke.
- Visible agent activity: OPEN — members must see what agents did
  (activity view is in the ledger).
- Proactivity surface: the companion needs somewhere to PUT unsolicited
  recommendations — a feed row or card rail, not a chat-only box. This
  is a design decision more than a model decision.
- Voice: platform speech-to-text is free and good; the companion's
  voice input is a transcription problem, not an LLM problem. Video
  input is out of scope v1.

## Recommendation

1. Keep the relay-mediated harness as the always-available baseline.
2. Spike on-device drafting behind the same transport interface
   (packages/ai already abstracts transport) — the seam exists, the
   spike is small.
3. Build the proactive surface (recommendation cards) before any
   model-quality investment — the UX container is the actual blocker.
4. Defer the business analytics/insights surface to the same
   relay-mediated path; it is by definition online.

## What we explicitly reject

- ACP as a protocol (editor-oriented, wrong fit — prior research stands).
- Companion-as-chat-only: chat is one input mode, not the product.
- Per-user LLM key requirements for core flows: managed path stays the
  default or the companion is dead on arrival for non-technical users.
