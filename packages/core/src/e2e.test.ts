// Client e2e against a live relay — run with KLK_E2E=1 and a klk-relay
// listening on KLK_RELAY_URL (default ws://localhost:3334).
import { describe, expect, it } from "vitest";
import {
  CAP_POST_EVENT,
  KIND_CALENDAR_EVENT,
  CAP_READ,
  KlkRelay,
  buildCalendarEvent,
  generateKeypair,
  withDelegation,
} from "@klk/proto";
import {
  $circles,
  $contacts,
  $events,
  $profiles,
  $rsvps,
  $suggestions,
  addContact,
  applySuggestion,
  connect,
  createCircle,
  disconnect,
  discoverCircles,
  displayName,
  fetchProfiles,
  grantAgentScope,
  inviteLinkFor,
  joinCircle,
  postEvent,
  publishProfile,
  setRsvp,
  suggestChange,
} from "./client.ts";

const RUN = process.env.KLK_E2E === "1";
const RELAY_URL = process.env.KLK_RELAY_URL ?? "ws://localhost:3334";

const wait = async (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (fn: () => boolean, ms = 5000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for condition");
    await wait(50);
  }
};

describe.skipIf(!RUN)("v0 loop over a live relay", () => {
  it("circle → invite → join → event → rsvp", async () => {
    const owner = generateKeypair();
    const member = generateKeypair();

    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("e2e crew", "hosted");
    expect($circles.get()[circle.coord]?.name).toBe("e2e crew");
    const inviteFragment = inviteLinkFor(circle, "http://localhost").split("/join")[1]!;

    // second identity joins via the invite payload
    await disconnect();
    await connect(member, { relayUrl: RELAY_URL });
    const joined = await joinCircle(inviteFragment);
    expect(joined.coord).toBe(circle.coord);
    await until(() => ($circles.get()[circle.coord]?.members.length ?? 0) >= 2);

    const ev = await postEvent({
      coord: circle.coord,
      title: "e2e hang",
      starts: Math.floor(Date.now() / 1000) + 3600,
      location: "Somewhere",
    });
    await until(() => ($events.get()[circle.coord] ?? []).some((e) => e.id === ev.id));

    await setRsvp(circle.coord, ev.id, "yes");
    await until(() =>
      ($rsvps.get()[`${circle.coord}:${ev.id}`] ?? []).some(
        (r) => r.pubkey === member.pubkey && r.status === "yes",
      ),
    );

    await disconnect();
  }, 20000);

  it("member grants an agent a scoped write + read", async () => {
    const owner = generateKeypair();
    const agent = generateKeypair();

    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("agent e2e", "hosted");
    const scope = await grantAgentScope({
      scopeId: "my-agent",
      agent: agent.pubkey,
      circles: [circle.coord],
      caps: [CAP_READ, CAP_POST_EVENT],
    });
    expect(scope.startsWith("34134:")).toBe(true);
    await wait(150); // scope event lands in the store

    // agent connects with its OWN key and writes under delegation
    const ar = await KlkRelay.connect(RELAY_URL, agent.secretKey);
    const res = await ar.publish(
      withDelegation(
        buildCalendarEvent({
          id: "agent-e1",
          coord: circle.coord,
          title: "posted by the agent",
          starts: Math.floor(Date.now() / 1000) + 7200,
        }),
        scope,
      ),
    );
    expect(res.ok).toBe(true);

    // owner sees the delegated event land
    await until(() => ($events.get()[circle.coord] ?? []).some((e) => e.id === "agent-e1"));

    // out-of-scope write rejected: RSVP isn't a granted cap
    const bad = await ar.publish(
      withDelegation(
        {
          kind: 31925,
          created_at: Math.floor(Date.now() / 1000),
          content: "",
          tags: [
            ["e", "x"],
            ["a", circle.coord],
          ],
        },
        scope,
      ),
    );
    expect(bad.ok).toBe(false);

    ar.close();
    await disconnect();
  }, 20000);

  it("fresh realm re-discovers owned + joined circles", async () => {
    const owner = generateKeypair();
    const member = generateKeypair();

    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("restore me", "hosted");
    const inviteFragment = inviteLinkFor(circle, "http://localhost").split("/join")[1]!;

    await disconnect();
    await connect(member, { relayUrl: RELAY_URL });
    await joinCircle(inviteFragment);

    // simulate a document reload: all realm state drops
    await disconnect();
    expect(Object.keys($circles.get())).toHaveLength(0);

    await connect(member, { relayUrl: RELAY_URL });
    await discoverCircles();
    expect($circles.get()[circle.coord]?.coord).toBe(circle.coord);
    await until(() => ($circles.get()[circle.coord]?.members.length ?? 0) >= 2);

    await disconnect();
  }, 20000);

  it("member suggests a change; creator applies it on the same event", async () => {
    const owner = generateKeypair();
    const member = generateKeypair();

    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("suggest e2e", "hosted");
    const ev = await postEvent({
      coord: circle.coord,
      title: "original plan",
      starts: Math.floor(Date.now() / 1000) + 3600,
      suggestable: true,
    });
    const inviteFragment = inviteLinkFor(circle, "http://localhost").split("/join")[1]!;

    await disconnect();
    await connect(member, { relayUrl: RELAY_URL });
    await joinCircle(inviteFragment);

    // member RSVPs first — apply must not orphan it (e-tags carry `d`)
    await setRsvp(circle.coord, ev.id, "yes");

    const later = Math.floor(Date.now() / 1000) + 7200;
    await suggestChange({
      coord: circle.coord,
      eventId: ev.id,
      title: "moved to the park",
      starts: later,
      note: "weather looks better",
    });

    // creator's view: the suggestion lands on the event
    await disconnect();
    await connect(owner, { relayUrl: RELAY_URL });
    await discoverCircles();
    const skey = `${circle.coord}:${ev.id}`;
    await until(() => ($suggestions.get()[skey] ?? []).length >= 1);
    const suggestion = $suggestions.get()[skey]![0]!;
    expect(suggestion.pubkey).toBe(member.pubkey);
    expect(suggestion.title).toBe("moved to the park");

    await applySuggestion(ev, suggestion);
    await until(
      () =>
        ($events.get()[circle.coord] ?? []).find((e) => e.id === ev.id)?.title ===
        "moved to the park",
    );

    // the republished event has a new hash; the member's RSVP is keyed by `d`
    expect($events.get()[circle.coord]?.find((e) => e.id === ev.id)?.eventId).not.toBe(ev.eventId);
    expect($rsvps.get()[`${circle.coord}:${ev.id}`]?.[0]?.status).toBe("yes");

    await disconnect();
  }, 20000);

  it("ICS feed serves hosted circles by invite secret, 403s sealed ones", async () => {
    const owner = generateKeypair();
    const httpBase = RELAY_URL.replace(/^ws/, "http");

    await connect(owner, { relayUrl: RELAY_URL });
    const hosted = await createCircle("feed hosted", "hosted");
    const sealed = await createCircle("feed sealed", "sealed");
    await postEvent({
      coord: hosted.coord,
      title: "feed hang",
      starts: Math.floor(Date.now() / 1000) + 3600,
      location: "the spot",
    });
    await wait(300); // events land in the store

    const url = `${httpBase}/ics/${hosted.owner}/${hosted.slug}?invite=${hosted.inviteSecret}`;
    const res = await fetch(url);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("SUMMARY:feed hang");
    expect(body).toContain("LOCATION:the spot");

    const bad = await fetch(`${httpBase}/ics/${hosted.owner}/${hosted.slug}?invite=wrong`);
    expect(bad.status).toBe(403);
    const sealedRes = await fetch(
      `${httpBase}/ics/${sealed.owner}/${sealed.slug}?invite=${sealed.inviteSecret}`,
    );
    expect(sealedRes.status).toBe(403);

    await disconnect();
  }, 20000);

  it("profile publish → open read; contacts add → visible to another user", async () => {
    const a = generateKeypair();
    const b = generateKeypair();

    await connect(a, { relayUrl: RELAY_URL });
    await publishProfile({ name: "Ada", username: "ada-otter-001", city: "Lisbon" });
    await disconnect();

    // a second user sees the card through the open profile read lane
    await connect(b, { relayUrl: RELAY_URL });
    await fetchProfiles([a.pubkey]);
    const card = $profiles.get()[a.pubkey];
    expect(card?.name).toBe("Ada");
    expect(card?.username).toBe("ada-otter-001");
    expect(card?.city).toBe("Lisbon");

    await addContact(a.pubkey);
    expect($contacts.get()).toContain(a.pubkey);
    // contact graph survives a realm reset (kind-3 restore at connect)
    await disconnect();
    await connect(b, { relayUrl: RELAY_URL });
    await until(() => $contacts.get().includes(a.pubkey));
    expect(displayName(a.pubkey)).toBe("Ada");

    await disconnect();
  }, 20000);

  it("public circle — stranger joins without invite, posts, RSVPs", async () => {
    const owner = generateKeypair();
    const stranger = generateKeypair();

    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("open meetup", "hosted", "public");
    expect(circle.visibility).toBe("public");
    await postEvent({
      coord: circle.coord,
      title: "open mic night",
      starts: Math.floor(Date.now() / 1000) + 3600,
    });
    await disconnect();

    // stranger on a fresh realm — the shared singleton carries the
    // owner's memberships, which would wrongly filter the circle out
    const { createRealm } = await import("./realm.ts");
    const strangerRealm = createRealm();
    await strangerRealm.connect(stranger, { relayUrl: RELAY_URL });
    await strangerRealm.refreshPublicCircles();
    expect(strangerRealm.$publicCircles.get()[circle.coord]).toBeDefined();
    expect(
      (strangerRealm.$publicEvents.get()[circle.coord] ?? []).length,
    ).toBeGreaterThan(0);

    // join without any invite secret
    const joined = await strangerRealm.joinPublicCircle(circle.coord);
    expect(joined.coord).toBe(circle.coord);
    expect(strangerRealm.$circles.get()[circle.coord]).toBeDefined();

    // stranger can post + rsvp in the public circle
    await strangerRealm.postEvent({
      coord: circle.coord,
      title: "stranger's event",
      starts: Math.floor(Date.now() / 1000) + 7200,
    });
    await wait(250);
    const posted = (strangerRealm.$events.get()[circle.coord] ?? []).some(
      (e) => e.title === "stranger's event",
    );
    expect(posted).toBe(true);

    // discovery no longer lists a circle we've joined
    await strangerRealm.refreshPublicCircles();
    expect(strangerRealm.$publicCircles.get()[circle.coord]).toBeUndefined();
    await strangerRealm.disconnect();
  });


  it("guests-open event — stranger RSVPs without joining the circle", async () => {
    const owner = generateKeypair();
    const stranger = generateKeypair();

    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("private dinner club", "hosted"); // private!
    await postEvent({
      coord: circle.coord,
      id: "open-e1",
      title: "spring dinner",
      starts: Math.floor(Date.now() / 1000) + 3600,
      guests: true,
    });
    await postEvent({
      coord: circle.coord,
      id: "closed-e1",
      title: "members only",
      starts: Math.floor(Date.now() / 1000) + 7200,
    });
    await wait(200);
    await disconnect();

    // stranger RSVPs to the open event WITHOUT joining — relay accepts
    const { createRealm } = await import("./realm.ts");
    const strangerRealm = createRealm();
    await strangerRealm.connect(stranger, { relayUrl: RELAY_URL });
    await strangerRealm.setRsvp(circle.coord, "open-e1", "yes");
    await wait(250);

    // the permalink endpoint serves the open event to anyone
    const base = RELAY_URL.replace(/^ws/, "http");
    const ownerHex = circle.coord.split(":")[1];
    const slug = circle.coord.split(":")[2];
    const res = await fetch(`${base}/api/event/${ownerHex}/${slug}/open-e1`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tags: string[][] };
    expect(body.tags.some((t) => t[0] === "title" && t[1] === "spring dinner")).toBe(true);

    // the closed event stays hidden from the permalink endpoint
    const res2 = await fetch(`${base}/api/event/${ownerHex}/${slug}/closed-e1`);
    expect(res2.status).toBe(403);

    // and a stranger RSVP to the closed event is rejected relay-side
    const { buildRSVP, sign, KlkRelay } = await import("@klk/proto");
    const raw = await KlkRelay.connect(RELAY_URL, stranger.secretKey);
    const rejected = await raw.publish(
      sign(buildRSVP({ eventId: "closed-e1", coord: circle.coord, status: "yes" }), stranger.secretKey),
    );
    expect(rejected.ok).toBe(false);
    await strangerRealm.disconnect();
  });


  it("revoked agent stops receiving events on its open subscription", async () => {
    const owner = generateKeypair();
    const agent = generateKeypair();

    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("revocation e2e", "hosted");
    await grantAgentScope({
      scopeId: "rev-test",
      agent: agent.pubkey,
      circles: [circle.coord],
      caps: [CAP_READ, CAP_POST_EVENT],
    });
    await wait(200);

    // agent opens a live read subscription on the circle
    const ar = await KlkRelay.connect(RELAY_URL, agent.secretKey);
    const received: string[] = [];
    const sub = ar.subscribe(
      [{ kinds: [KIND_CALENDAR_EVENT], "#a": [circle.coord] }],
      { onevent: (ev) => received.push(ev.tags.find((t) => t[0] === "d")?.[1] ?? "") },
    );
    await wait(200);

    // first event flows to the agent
    await postEvent({ coord: circle.coord, id: "before-revoke", title: "before", starts: Math.floor(Date.now() / 1000) + 3600 });
    await until(() => received.includes("before-revoke"));

    // owner revokes: same `d` republished with a past expiration —
    // the addressable replace supersedes the grant relay-side. The wait
    // guarantees a strictly newer created_at — a same-second tie lets
    // the store keep the stale grant
    await wait(1100)
    await grantAgentScope({
      scopeId: "rev-test",
      agent: agent.pubkey,
      circles: [circle.coord],
      caps: [CAP_READ, CAP_POST_EVENT],
      expiration: Math.floor(Date.now() / 1000) - 60,
    });
    await wait(300);

    // second event must NOT reach the agent's still-open subscription
    await postEvent({ coord: circle.coord, id: "after-revoke", title: "after", starts: Math.floor(Date.now() / 1000) + 7200 });
    await wait(700);
    expect(received.includes("after-revoke")).toBe(false);
    sub();
    await disconnect();
  });


  it("cross-relay routing — guest on another server joins and posts", async () => {
    const RELAY_B = process.env.KLK_RELAY_URL_B ?? "ws://localhost:3399";
    const owner = generateKeypair();
    const guest = generateKeypair();

    // owner lives on relay A
    await connect(owner, { relayUrl: RELAY_URL });
    const circle = await createCircle("relay-a circle", "hosted");
    await postEvent({
      coord: circle.coord,
      title: "owner event on A",
      starts: Math.floor(Date.now() / 1000) + 3600,
    });
    const inviteFragment = inviteLinkFor(circle, "http://localhost").split("/join")[1]!;
    expect(inviteFragment.length).toBeGreaterThan(10);
    await disconnect();

    // guest's PRIMARY is relay B — the circle lives on A. Joining must
    // publish the member claim to A through the pool, not to B.
    const { createRealm } = await import("./realm.ts");
    const guestRealm = createRealm();
    await guestRealm.connect(guest, { relayUrl: RELAY_B });
    const joined = await guestRealm.joinCircle(inviteFragment);
    expect(joined.coord).toBe(circle.coord);
    expect(joined.homeRelay).toBe("ws://localhost:3334");

    // guest posts — routed to relay A where the circle lives
    await guestRealm.postEvent({
      coord: circle.coord,
      title: "guest cross-relay event",
      starts: Math.floor(Date.now() / 1000) + 7200,
    });
    await wait(400);

    // owner's server (A) is the source of truth: reconnect the singleton
    // to A and confirm both the membership and the event are visible there
    await connect(owner, { relayUrl: RELAY_URL });
    await until(() => {
      const c = $circles.get()[circle.coord];
      return c !== undefined && c.members.includes(guest.pubkey);
    });
    await until(() =>
      ($events.get()[circle.coord] ?? []).some((e) => e.title === "guest cross-relay event"),
    );
    // and the guest's own watch (pooled connection to A) sees the owner's event
    await until(() =>
      (guestRealm.$events.get()[circle.coord] ?? []).some((e) => e.title === "owner event on A"),
    );
    await guestRealm.disconnect();
    await disconnect();
  });
});
