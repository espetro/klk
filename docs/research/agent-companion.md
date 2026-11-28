# Agent companion — ACP-style external vs in-app harness

Status: evaluation, 2026-11-28. Feeds phase 4.

## What the companion is for

A user-configured agent that acts inside their circles on their behalf:
drafting events, answering "what's happening this week", nudging about
unanswered RSVPs. The trust model already exists: kind-34134 agent
scopes delegate narrow capabilities (read / postEvent / setRsvp) from
user to agent key, replace-not-merge, one-click revoke.

## Option A: in-app harness (RECOMMENDED for v1)

The assistant that already ships (managed relay proxy + BYOK custom
endpoint) runs _inside_ the app, as the user, with no independent
identity. It is not an actor — it drafts, the user approves, the user
signs. That was a deliberate v0 spec decision and it holds:

- **Why it wins for v1**: zero new security surface. There is no agent
  key to protect, no scope to misconfigure, no background process
  holding authority while the user sleeps. The shareable-with-colleagues
  product is a social app, not an agent platform; the assistant features
  (draft, recap, suggest) cover what colleagues will actually use.
- **What it can't do**: act autonomously while the app is closed
  (auto-RSVP "yes to climbing if it's Saturday", monitoring, reminders).

## Option B: ACP-style external agent

An external process (Claude Code-style, or any ACP-compatible client)
holding an agent key with user-delegated scopes, talking to the relay
like any other nostr client. The infrastructure for this is _already
shipped_: the relay enforces scope capabilities, the grant UI exists,
revocation is one click. Nothing in the protocol needs building.

- **What ACP buys over raw nostr access**: a standard for how the agent
  exposes its own tools/UI back to the user — irrelevant to what the
  agent does _in the circle_, which is plain nostr either way. ACP is
  an editor↔agent protocol; klk is not an editor. **The fit is poor.**
- The real work for external agents is not ACP — it's: (1) the
  member-facing agent activity view (already in the ledger), so users
  can audit what their agent did; (2) scope discovery/handoff — how the
  agent learns its scope id (today: out-of-band copy from the grant UI);
  (3) relay re-validation of revoked scopes at broadcast time (escalated
  security item — **this one is required before external agents are
  safe to recommend**).

## Recommendation

1. v1 ships the in-app harness as "the assistant" — done already, polish
   in the UI passes.
2. External companions are supported _by the protocol_ but not productized
   yet: document "bring your own agent" as a power-user path (grant UI +
   scope id copy) rather than building ACP anything.
3. Before promoting external agents in the product: fix relay-side
   scope re-validation on broadcast, ship the agent activity view, and
   design scope handoff (a `klk-agent:` deep link carrying the signed
   scope coordinate is the natural answer).
4. Revisit only if user demand for autonomous agents materializes after
   the colleague beta.

## Never

`act_as_user` stays permanently rejected (v0 AI spec): no agent — in-app
or external — ever signs with the user's key. Delegation is always
visible (`agent · via @user` badges) and revocable.
